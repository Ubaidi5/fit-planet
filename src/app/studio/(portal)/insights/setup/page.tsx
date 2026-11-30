import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import Link from "next/link";
import { HiArrowLeft } from "react-icons/hi2";
import { requireOwner } from "@/server/session";
import { toObjectId } from "@/server/db/collections";
import { PageHeader } from "@/components/studio/PageHeader";
import { FloorEditor } from "@/components/studio/insights/FloorEditor";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("studio.floor"))("title") };
}

export default async function StudioFloorSetupPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, gyms } = await requireOwner("/studio/insights/setup", { ownerOnly: true });
  const owned = gyms.filter((g) => g.ownerId.equals(user._id));
  const wanted = toObjectId((await searchParams).gym);
  const gym = owned.find((g) => wanted && g._id.equals(wanted)) ?? owned[0];
  const t = await getTranslations("studio.floor");
  const back = `/studio/insights${owned.length > 1 ? `?gym=${gym._id.toHexString()}` : ""}`;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <Link href={back} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-500 hover:text-ink">
        <HiArrowLeft className="size-4 rtl:rotate-180" />
        {t("back")}
      </Link>
      <PageHeader eyebrow={gym.name} title={t("title")} description={t("description", { gym: gym.name })} />
      <FloorEditor
        key={gym._id.toHexString()}
        gymId={gym._id.toHexString()}
        initial={{
          zones: (gym.floor?.zones ?? []).map(({ id, name, kind }) => ({ id, name, kind })),
          assets: (gym.floor?.assets ?? []).map(({ id, name, category, zoneId, quantity, status }) => ({ id, name, category, zoneId, quantity, status })),
        }}
      />
    </div>
  );
}
