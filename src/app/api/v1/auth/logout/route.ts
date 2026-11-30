import { apiRoute, preflight } from "@/server/api/http";
import { clearRefreshCookie, endSession } from "@/server/api/sessions";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** Signs out this device: revokes its refresh token and clears the cookie */
export const POST = apiRoute(async ({ request, headers }) => {
  await endSession(request);
  headers.append("Set-Cookie", clearRefreshCookie());
  return undefined;
});
