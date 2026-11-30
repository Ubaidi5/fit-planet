import { apiRoute, preflight } from "@/server/api/http";
import { serializeMe } from "@/server/api/serializers";
import { requireApiUser } from "@/server/api/sessions";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** The signed-in member's profile */
export const GET = apiRoute(async ({ request }) => {
  const user = await requireApiUser(request);
  return { user: serializeMe(user) };
});
