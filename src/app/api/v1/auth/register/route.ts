import { registerAccount, registerSchema } from "@/server/api/auth";
import { ApiError, apiRoute, preflight, readJson } from "@/server/api/http";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** Creates an email + password member account and signs it in */
export const POST = apiRoute(async ({ request, headers }) => {
  const parsed = registerSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    throw new ApiError(400, "invalid_input", `Check the ${typeof field === "string" ? field : "form"} field.`);
  }
  const { access, cookie } = await registerAccount(parsed.data, request);
  headers.append("Set-Cookie", cookie);
  return access;
});

