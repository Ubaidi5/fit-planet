import "server-only";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { collections } from "@/server/db/collections";
import { registerWithPassword, UserError } from "@/server/modules/users";
import { allow, allowAll } from "@/server/rate-limit";
import { ApiError, errors } from "./http";
import { startSession } from "./sessions";

export const loginSchema = z.object({
  email: z.email().max(254).transform((value) => value.trim().toLowerCase()),
  password: z.string().min(1).max(128),
});

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().max(254).transform((value) => value.trim().toLowerCase()),
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(24).optional(),
});

function ipOf(request: Request) {
  return request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

// Compared against when the email has no password, so a wrong email takes as long as a wrong password
let dummyHash: Promise<string> | null = null;
const timingDummy = () => (dummyHash ??= bcrypt.hash("fitplanet-timing-equaliser", 12));

/** Same limits and rules as the website's password sign-in (src/lib/auth.ts) */
export async function loginWithPassword(input: z.infer<typeof loginSchema>, request: Request) {
  const allowed = await allowAll(["login-ip", ipOf(request), 30, 600], ["login-email", input.email, 10, 600]);
  if (!allowed) throw errors.tooMany();

  const user = await (await collections.users()).findOne({ email: input.email });
  const ok = await bcrypt.compare(input.password, user?.passwordHash ?? (await timingDummy()));
  if (!user?.passwordHash || !ok) throw errors.unauthorized("bad_credentials", "That email and password don't match.");
  // Only said after the right password, so it doesn't reveal which emails have accounts
  if (user.suspendedAt) throw errors.forbidden("account_suspended", "This account has been suspended. Contact support if you think this is a mistake.");

  return startSession(user._id, request);
}

const registerMessages: Record<string, string> = {
  emailTaken: "An account with this email already exists. Try signing in.",
  emailUsesOtherSignIn: "This email already signs in with Google or an email link. Use that on the website, then add a password in Security.",
};

export async function registerAccount(input: z.infer<typeof registerSchema>, request: Request) {
  if (!(await allow("register", ipOf(request), 10, 3600))) throw errors.tooMany();
  try {
    const user = await registerWithPassword(input);
    return await startSession(user._id, request);
  } catch (error) {
    if (error instanceof UserError) {
      throw new ApiError(409, error.key === "emailTaken" ? "email_taken" : "email_uses_other_sign_in", registerMessages[error.key] ?? "Could not create the account.");
    }
    throw error;
  }
}
