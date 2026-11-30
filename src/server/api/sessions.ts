import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { ObjectId } from "mongodb";
import { collections, ensureIndexes, toObjectId } from "@/server/db/collections";
import type { ApiSessionDoc, UserDoc } from "@/server/db/models";
import { env } from "@/server/env";
import { errors } from "./http";
import { issueAccessToken, verifyAccessToken } from "./tokens";

/**
 * Members-app sessions with rotating refresh tokens.
 *
 * Refresh token = `<sessionId>.<secret>`, sent only as an httpOnly, SameSite=Strict cookie scoped
 * to /api/v1/auth, so page scripts can never read it and other paths never receive it.
 * Each refresh swaps the secret. If an old secret comes back after the grace window, someone
 * copied it: the session is revoked and the user signs in again.
 */

const SLIDING_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ABSOLUTE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** Two tabs or a retry refreshing with the same cookie at once shouldn't count as theft */
const ROTATION_GRACE_MS = 30 * 1000;

export const REFRESH_COOKIE = env.isProd ? "__Secure-fp_members_refresh" : "fp_members_refresh";
const COOKIE_PATH = "/api/v1/auth";

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const newSecret = () => randomBytes(32).toString("base64url");

function refreshCookie(value: string, maxAgeSeconds: number) {
  return [
    `${REFRESH_COOKIE}=${value}`,
    `Path=${COOKIE_PATH}`,
    `Max-Age=${maxAgeSeconds}`,
    "HttpOnly",
    "SameSite=Strict",
    ...(env.isProd ? ["Secure"] : []),
  ].join("; ");
}

export const clearRefreshCookie = () => refreshCookie("", 0);

export function readRefreshToken(request: Request): { id: string; secret: string } | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== REFRESH_COOKIE) continue;
    const [id, secret] = rest.join("=").split(".");
    if (id && secret && /^[\w-]{20,64}$/.test(id) && /^[\w-]{20,128}$/.test(secret)) return { id, secret };
  }
  return null;
}

function clientInfo(request: Request) {
  return {
    userAgent: request.headers.get("user-agent")?.slice(0, 256) ?? undefined,
    ip: request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? undefined,
  };
}

/** The account may have been suspended or "signed out everywhere" since the session began */
function assertUserMayUseSession(user: UserDoc | null, sessionStartedAt: number): asserts user is UserDoc {
  if (!user) throw errors.unauthorized("session_invalid", "Please sign in again.");
  if (user.suspendedAt) throw errors.forbidden("account_suspended", "This account has been suspended. Contact support if you think this is a mistake.");
  if (user.sessionsValidFrom && sessionStartedAt < user.sessionsValidFrom.getTime()) {
    throw errors.unauthorized("session_invalid", "Please sign in again.");
  }
}

/** Starts a session after a successful sign-in: returns the access token and the Set-Cookie value */
export async function startSession(userId: ObjectId, request: Request) {
  await ensureIndexes();
  const id = randomBytes(18).toString("base64url");
  const secret = newSecret();
  const now = new Date();
  const doc: ApiSessionDoc = {
    _id: id,
    userId,
    tokenHash: hash(secret),
    rotatedAt: now,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: new Date(now.getTime() + SLIDING_TTL_MS),
    absoluteExpiresAt: new Date(now.getTime() + ABSOLUTE_TTL_MS),
    ...clientInfo(request),
  };
  await (await collections.apiSessions()).insertOne(doc);
  const access = await issueAccessToken({ sub: userId.toHexString(), sid: id, authAt: now.getTime() });
  return { access, cookie: refreshCookie(`${id}.${secret}`, SLIDING_TTL_MS / 1000) };
}

/** Swaps a refresh token for a new access token (and, normally, a new refresh token) */
export async function refreshSession(request: Request) {
  const token = readRefreshToken(request);
  if (!token) throw errors.unauthorized("session_missing", "Please sign in.");

  const sessions = await collections.apiSessions();
  const presented = hash(token.secret);
  const now = new Date();

  const current = await sessions.findOne({ _id: token.id });
  if (!current || current.revokedAt || current.expiresAt <= now || current.absoluteExpiresAt <= now) {
    throw errors.unauthorized("session_invalid", "Please sign in again.");
  }

  const user = await (await collections.users()).findOne({ _id: current.userId });
  assertUserMayUseSession(user, current.createdAt.getTime());

  const accessFor = () => issueAccessToken({ sub: current.userId.toHexString(), sid: current._id, authAt: current.createdAt.getTime() });

  if (current.tokenHash !== presented) {
    // A refresh that lost a race: the browser already holds the newer cookie
    if (current.previousHash === presented && now.getTime() - current.rotatedAt.getTime() < ROTATION_GRACE_MS) {
      return { access: await accessFor(), cookie: null };
    }
    // An old token was replayed: treat as stolen
    await sessions.updateOne({ _id: current._id }, { $set: { revokedAt: now, revokedReason: "reuse" } });
    throw errors.unauthorized("session_revoked", "For your security, please sign in again.");
  }

  const secret = newSecret();
  const expiresAt = new Date(Math.min(now.getTime() + SLIDING_TTL_MS, current.absoluteExpiresAt.getTime()));
  // Conditional on the old hash, so two simultaneous refreshes can't both rotate
  const rotated = await sessions.findOneAndUpdate(
    { _id: current._id, tokenHash: presented, revokedAt: { $exists: false } },
    { $set: { tokenHash: hash(secret), previousHash: presented, rotatedAt: now, lastUsedAt: now, expiresAt, ...clientInfo(request) } },
  );
  if (!rotated) return { access: await accessFor(), cookie: null };

  const maxAge = Math.floor((expiresAt.getTime() - now.getTime()) / 1000);
  return { access: await accessFor(), cookie: refreshCookie(`${current._id}.${secret}`, maxAge) };
}

/** Sign out this device. Always succeeds, so a stale cookie can't trap anyone */
export async function endSession(request: Request) {
  const token = readRefreshToken(request);
  if (!token) return;
  await (await collections.apiSessions()).updateOne(
    { _id: token.id, tokenHash: hash(token.secret), revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date(), revokedReason: "logout" } },
  );
}

/**
 * For protected endpoints: the user behind the `Authorization: Bearer` token.
 * The token itself is checked without a database call; the account is loaded to apply
 * suspensions and "sign out other devices" right away rather than after 15 minutes.
 */
export async function requireApiUser(request: Request): Promise<UserDoc> {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) throw errors.unauthorized();
  const claims = await verifyAccessToken(token);
  const id = toObjectId(claims?.sub);
  if (!claims || !id) throw errors.unauthorized("token_invalid", "Your session expired.");
  const user = await (await collections.users()).findOne({ _id: id });
  assertUserMayUseSession(user, claims.authAt);
  return user;
}
