import "server-only";
import { jwtVerify, SignJWT } from "jose";
import { env } from "@/server/env";

/**
 * Short-lived access tokens for the members app (HS256 JWT).
 * They live only in the app's memory and expire after 15 minutes; the refresh token
 * (httpOnly cookie, see sessions.ts) gets a new one.
 */

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ISSUER = "fitplanet";
const AUDIENCE = "fitplanet-members";

let keyPromise: Promise<Uint8Array> | null = null;

/** Own secret if set; otherwise a key derived from AUTH_SECRET that can't be used as a NextAuth key */
function signingKey(): Promise<Uint8Array> {
  keyPromise ??= (async () => {
    if (env.membersApi.jwtSecret) return new TextEncoder().encode(env.membersApi.jwtSecret);
    if (!env.auth.secret) throw new Error("AUTH_SECRET is not set");
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.auth.secret), "HKDF", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("fitplanet-members-api"), info: new TextEncoder().encode("access-token-v1") },
      base,
      256,
    );
    return new Uint8Array(bits);
  })();
  return keyPromise;
}

export interface AccessClaims {
  /** User id */
  sub: string;
  /** api_sessions id this token came from */
  sid: string;
  /** When the session signed in (ms); checked against the account's sessionsValidFrom */
  authAt: number;
}

export async function issueAccessToken(claims: AccessClaims) {
  const token = await new SignJWT({ sid: claims.sid, authAt: claims.authAt })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(await signingKey());
  return { accessToken: token, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
}

/** Returns the claims, or null for anything invalid or expired */
export async function verifyAccessToken(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, await signingKey(), {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["HS256"],
      clockTolerance: 5,
    });
    if (typeof payload.sub !== "string" || typeof payload.sid !== "string" || typeof payload.authAt !== "number") return null;
    return { sub: payload.sub, sid: payload.sid, authAt: payload.authAt };
  } catch {
    return null;
  }
}
