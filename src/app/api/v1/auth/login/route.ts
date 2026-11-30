import { loginSchema, loginWithPassword } from "@/server/api/auth";
import { apiRoute, errors, preflight, readJson } from "@/server/api/http";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** Email + password sign-in. Returns an access token and sets the refresh cookie */
export const POST = apiRoute(async ({ request, headers }) => {
  const parsed = loginSchema.safeParse(await readJson(request));
  if (!parsed.success) throw errors.badRequest("Enter a valid email and password.");
  const { access, cookie } = await loginWithPassword(parsed.data, request);
  headers.append("Set-Cookie", cookie);
  return access;
});
