import "server-only";
import type { UserDoc } from "@/server/db/models";

/** What the members app may see about the signed-in account. Never return a raw document */
export function serializeMe(user: UserDoc) {
  return {
    id: user._id.toHexString(),
    name: user.name ?? null,
    email: user.email ?? null,
    emailVerified: Boolean(user.emailVerified) && !user.passwordUnverified,
    image: user.image ?? null,
    phone: user.phone ?? null,
    handle: user.handle ?? null,
    homeCity: user.homeCity ?? null,
    regionCode: user.regionCode ?? null,
    roles: user.roles ?? ["member"],
    createdAt: user.createdAt?.toISOString() ?? null,
  };
}
