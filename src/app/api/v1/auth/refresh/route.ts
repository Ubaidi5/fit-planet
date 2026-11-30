import { apiRoute, errors, preflight } from "@/server/api/http";
import { clearRefreshCookie, refreshSession } from "@/server/api/sessions";
import { allow } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** Rotates the refresh cookie and returns a fresh access token */
export const POST = apiRoute(async ({ request, headers }) => {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!(await allow("api-refresh", ip, 120, 600))) throw errors.tooMany();
  try {
    const { access, cookie } = await refreshSession(request);
    if (cookie) headers.append("Set-Cookie", cookie);
    return access;
  } catch (error) {
    // A dead session shouldn't keep sending its cookie
    headers.append("Set-Cookie", clearRefreshCookie());
    throw error;
  }
});
