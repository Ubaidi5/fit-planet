import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import Link from "next/link";
import {
  HiArrowTrendingDown,
  HiArrowTrendingUp,
  HiOutlineArrowPath,
  HiOutlineBolt,
  HiOutlineMoon,
  HiOutlineSquares2X2,
  HiOutlineUserGroup,
  HiOutlineUsers,
  HiOutlineWrenchScrewdriver,
  HiOutlineFire,
} from "react-icons/hi2";
import { requireOwner } from "@/server/session";
import { toObjectId } from "@/server/db/collections";
import { compareGyms, CROWDED_SHARE, gymInsights, HEATMAP_WEEKS, MIN_SETS_FOR_SIGNAL, TREND_WEEKS } from "@/server/modules/insights";
import { VISIT_MINUTES } from "@/server/modules/gyms";
import { formatMoney } from "@/server/modules/bookings";
import { PageHeader } from "@/components/studio/PageHeader";
import { CrowdHeatmap } from "@/components/studio/insights/CrowdHeatmap";
import { WeeklyVisits } from "@/components/studio/insights/WeeklyVisits";
import { DemandList } from "@/components/studio/insights/DemandList";
import { dayLabel, percent, slotLabel } from "@/components/studio/insights/format";
import { getRegion } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("studio.nav"))("insights") };
}

const card = "rounded-[1.75rem] border border-gray-900/[0.06] bg-surface shadow-soft";

function trendOf(now: number, before: number) {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null;
}

function Trend({ value, label }: { value: number | null; label: (trend: string) => string }) {
  if (value === null) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        value >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700",
      )}
      title={label(`${value >= 0 ? "+" : ""}${value}`)}
    >
      {value >= 0 ? <HiArrowTrendingUp className="size-3.5" /> : <HiArrowTrendingDown className="size-3.5" />}
      {`${value >= 0 ? "+" : ""}${value}%`}
    </span>
  );
}

export default async function StudioInsightsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, gyms } = await requireOwner("/studio/insights", { ownerOnly: true });
  const owned = gyms.filter((g) => g.ownerId.equals(user._id));
  const wanted = toObjectId((await searchParams).gym);
  const gym = owned.find((g) => wanted && g._id.equals(wanted)) ?? owned[0];

  const [data, comparison, t, tf, region] = await Promise.all([
    gymInsights(gym),
    owned.length > 1 ? compareGyms(owned) : Promise.resolve([]),
    getTranslations("studio.insights"),
    getTranslations("studio.floor"),
    getRegion(),
  ]);
  const locale = region.locale;
  const num = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  const { attendance, equipment } = data;
  const trendLabel = (trend: string) => t("kpi.trend", { trend });
  const weekdayMax = Math.max(1, ...data.byWeekday);
  const setupHref = `/studio/insights/setup${owned.length > 1 ? `?gym=${gym._id.toHexString()}` : ""}`;

  const kpis = [
    {
      label: t("kpi.visits"),
      value: num(attendance.visits30),
      sub: t("kpi.perMember", { count: num(attendance.visitsPerMember) }),
      trend: trendOf(attendance.visits30, attendance.visitsPrev30),
      icon: HiOutlineArrowPath,
    },
    {
      label: t("kpi.members"),
      value: num(attendance.members30),
      sub: t("kpi.newMembers", { count: attendance.newMembers30 }),
      trend: trendOf(attendance.members30, attendance.membersPrev30),
      icon: HiOutlineUsers,
    },
    {
      label: t("kpi.returning"),
      value: attendance.members30 ? percent(attendance.returningShare, locale) : "–",
      sub: t("kpi.returningSub"),
      trend: null,
      icon: HiOutlineUserGroup,
    },
    {
      label: t("kpi.peak"),
      value: data.busiest ? percent(data.busiest.load, locale) : "–",
      sub: data.busiest
        ? t("kpi.peakSub", { people: num(data.busiest.people), capacity: data.capacity, slot: slotLabel(data.busiest, locale) })
        : t("kpi.noPeak"),
      trend: null,
      icon: HiOutlineFire,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <PageHeader
        eyebrow={`${gym.name} · ${gym.address.area}`}
        title={t("title")}
        description={t("description", { gym: gym.name })}
        actions={
          <Link
            href={setupHref}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white transition-colors hover:bg-gray-800"
          >
            <HiOutlineSquares2X2 className="size-4.5 text-volt" />
            {t("setup")}
          </Link>
        }
      />

      {owned.length > 1 && (
        <nav aria-label={t("gymPicker")} className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          {owned.map((g) => {
            const active = g._id.equals(gym._id);
            return (
              <Link
                key={g._id.toHexString()}
                href={`/studio/insights?gym=${g._id.toHexString()}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors",
                  active ? "bg-ink text-white" : "bg-surface text-gray-600 ring-1 ring-gray-900/[0.08] hover:text-ink",
                )}
              >
                {g.name}
              </Link>
            );
          })}
        </nav>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {kpis.map(({ label, value, sub, trend, icon: Icon }) => (
          <section key={label} className={cn(card, "p-4 sm:p-5")}>
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[13px] font-medium text-gray-500">{label}</p>
              <span className="hidden size-8 shrink-0 items-center justify-center rounded-xl bg-canvas text-gray-600 sm:flex">
                <Icon className="size-4.5" />
              </span>
            </div>
            <div className="mt-2 flex flex-col items-start gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
              <p className="text-2xl leading-tight font-semibold tracking-tight text-ink tabular-nums sm:text-[1.75rem]">{value}</p>
              <Trend value={trend} label={trendLabel} />
            </div>
            <p className="mt-1 line-clamp-2 text-xs text-gray-500">{sub}</p>
          </section>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:mt-6 lg:grid-cols-12">
        {/* Heatmap */}
        <section className={cn(card, "p-4 sm:p-6 lg:col-span-8")}>
          <h2 className="text-base font-semibold text-ink">{t("heatmap.title")}</h2>
          <p className="mt-0.5 mb-5 text-sm text-gray-500">{t("heatmap.hint", { weeks: HEATMAP_WEEKS })}</p>
          {data.busiest ? (
            <CrowdHeatmap people={data.people} open={data.open} capacity={data.capacity} locale={locale} />
          ) : (
            <p className="rounded-2xl bg-canvas/60 px-4 py-6 text-center text-sm text-gray-500">{t("heatmap.empty", { weeks: HEATMAP_WEEKS })}</p>
          )}
        </section>

        {/* Moments */}
        <section className={cn(card, "p-5 sm:p-6 lg:col-span-4")}>
          <h2 className="text-base font-semibold text-ink">{t("moments.title")}</h2>
          <ul className="mt-4 space-y-4">
            {[
              { icon: HiOutlineBolt, tone: "bg-stamp-magenta/10 text-stamp-magenta", label: t("moments.busiest"), slot: data.busiest, hint: t("moments.busiestHint") },
              { icon: HiOutlineMoon, tone: "bg-emerald-50 text-emerald-700", label: t("moments.quietest"), slot: data.quietest, hint: t("moments.quietestHint") },
            ].map(({ icon: Icon, tone, label, slot, hint }) => (
              <li key={label} className="flex gap-3">
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", tone)}>
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] text-gray-500">{label}</p>
                  <p className="font-semibold text-ink">
                    {slot ? (
                      <>
                        {slotLabel(slot, locale)}
                        <span className="ms-2 text-sm font-medium text-gray-500">{t("moments.people", { people: num(slot.people) })}</span>
                      </>
                    ) : (
                      "–"
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-500">{hint}</p>
                </div>
              </li>
            ))}
            <li className="flex gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-stamp-ochre/10 text-stamp-ochre">
                <HiOutlineFire className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] text-gray-500">{t("moments.crowded")}</p>
                <p className="font-semibold text-ink tabular-nums">{data.crowdedSlots}</p>
                <p className="mt-0.5 text-xs text-gray-500">{t("moments.crowdedHint", { share: Math.round(CROWDED_SHARE * 100), capacity: data.capacity })}</p>
              </div>
            </li>
          </ul>

          <div className="mt-6 border-t border-gray-900/[0.06] pt-5">
            <p className="text-[13px] text-gray-500">{t("moments.byDay")}</p>
            <div dir="ltr" className="mt-3 grid h-24 grid-cols-7 items-end gap-2">
              {data.byWeekday.map((value, day) => (
                <div key={day} className="flex h-full flex-col items-center justify-end gap-1.5" title={`${dayLabel(day, locale, "long")}: ${num(value)}`}>
                  <div
                    className={cn("w-full rounded-md", value === Math.max(...data.byWeekday) && value > 0 ? "bg-emerald-600" : value > 0 ? "bg-emerald-200" : "bg-gray-900/[0.06]")}
                    style={{ height: `${Math.max(4, (value / weekdayMax) * 100)}%` }}
                  />
                  <span className="font-mono text-[10px] text-gray-400 uppercase">{dayLabel(day, locale, "narrow")}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Attendance */}
        <section className={cn(card, "p-5 sm:p-6 lg:col-span-12")}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-ink">{t("attendance.title")}</h2>
              <p className="mt-0.5 text-sm text-gray-500">{t("attendance.hint", { weeks: TREND_WEEKS })}</p>
            </div>
          </div>
          <div className="mt-5">
            <WeeklyVisits weeks={attendance.weekly} locale={locale} />
          </div>
        </section>

        {/* Equipment demand */}
        <section className={cn(card, "p-5 sm:p-6 lg:col-span-8")}>
          <h2 className="text-base font-semibold text-ink">{t("equipment.title")}</h2>
          <p className="mt-0.5 text-sm text-gray-500">{t("equipment.hint")}</p>
          {equipment.workouts30 > 0 && (
            <p className="mt-2 font-mono text-[11px] tracking-[0.04em] text-gray-400">
              {t("equipment.summary", { workouts: equipment.workouts30, members: equipment.loggers30, sets: equipment.totalSets })}
            </p>
          )}

          <div className="mt-5">
            {!equipment.hasFloor ? (
              <div className="rounded-3xl bg-canvas/60 p-5 sm:p-6">
                <p className="font-semibold text-ink">{t("equipment.noFloorTitle")}</p>
                <p className="mt-1 max-w-prose text-sm text-gray-500">{t("equipment.noFloorBody")}</p>
                <Link href={setupHref} className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-gray-800">
                  <HiOutlineSquares2X2 className="size-4 text-volt" />
                  {t("equipment.noFloorCta")}
                </Link>
              </div>
            ) : equipment.categories.length === 0 || equipment.totalSets === 0 ? (
              <>
                <div className="mb-4 rounded-3xl bg-canvas/60 p-5">
                  <p className="font-semibold text-ink">{t("equipment.noWorkoutsTitle")}</p>
                  <p className="mt-1 max-w-prose text-sm text-gray-500">{t("equipment.noWorkoutsBody")}</p>
                </div>
                {equipment.categories.length > 0 && <DemandList categories={equipment.categories} locale={locale} />}
              </>
            ) : (
              <>
                {equipment.earlySignal && (
                  <p className="mb-4 rounded-2xl bg-stamp-ochre/10 px-4 py-2.5 text-sm text-stamp-ochre">{t("equipment.early", { min: MIN_SETS_FOR_SIGNAL })}</p>
                )}
                <DemandList categories={equipment.categories} locale={locale} />
              </>
            )}
          </div>
        </section>

        <div className="space-y-4 lg:col-span-4">
          {/* Zones */}
          <section className={cn(card, "p-5 sm:p-6")}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-ink">{t("zones.title")}</h2>
              <Link href={setupHref} className="text-sm font-semibold text-emerald-700">
                {t("zones.edit")}
              </Link>
            </div>
            {equipment.zones.length === 0 ? (
              <p className="mt-3 text-sm text-gray-500">{t("zones.empty")}</p>
            ) : (
              <>
                <p className="mt-0.5 text-sm text-gray-500">{t("zones.hint")}</p>
                <ul className="mt-4 space-y-3.5">
                  {equipment.zones.map((zone) => (
                    <li key={zone.id}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="min-w-0 truncate text-sm font-semibold text-ink">{zone.name}</p>
                        <span className="shrink-0 font-mono text-[11px] text-gray-500 tabular-nums">{percent(zone.demandShare, locale)}</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-gray-900/[0.04]">
                        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${zone.demandShare * 100}%` }} />
                      </div>
                      <p className="mt-1 text-xs text-gray-500">
                        {tf(`kinds.${zone.kind}`)} · {t("zones.items", { count: zone.items })}
                        {zone.faulty > 0 && <span className="text-stamp-magenta"> · {t("zones.faulty", { count: zone.faulty })}</span>}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {/* Faulty */}
          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <HiOutlineWrenchScrewdriver className="size-4.5 text-gray-400" />
              {t("faulty.title")}
            </h2>
            {equipment.faulty.length === 0 ? (
              <p className="mt-3 text-sm text-gray-500">{t("faulty.empty")}</p>
            ) : (
              <ul className="mt-3 divide-y divide-gray-900/[0.06]">
                {equipment.faulty.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{item.name}</p>
                      <p className="truncate text-xs text-gray-500">{item.zone ?? t("faulty.noZone")}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-stamp-magenta/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-stamp-magenta tabular-nums">×{item.quantity}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Compare gyms */}
        {comparison.length > 1 && (
          <section className={cn(card, "overflow-hidden lg:col-span-12")}>
            <div className="px-5 pt-5 pb-3 sm:px-6">
              <h2 className="text-base font-semibold text-ink">{t("compare.title")}</h2>
              <p className="mt-0.5 text-sm text-gray-500">{t("compare.hint")}</p>
            </div>
            {/* Mobile: cards */}
            <ul className="divide-y divide-gray-900/[0.06] md:hidden">
              {comparison.map((row) => (
                <li key={row.id}>
                  <Link href={`/studio/insights?gym=${row.id}`} aria-label={t("compare.open", { gym: row.name })} className="block px-5 py-4 hover:bg-canvas/40">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 truncate font-semibold text-ink">{row.name}</p>
                      <span className="shrink-0 text-sm font-semibold whitespace-nowrap text-ink tabular-nums">{formatMoney(row.revenue30, row.currency, locale)}</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-gray-500">
                      {row.area}, {row.city}
                    </p>
                    <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                      {[
                        { k: t("compare.visits"), v: num(row.visits30) },
                        { k: t("compare.members"), v: num(row.members30) },
                        { k: t("compare.busiest"), v: row.busiest ? slotLabel(row.busiest, locale) : "–" },
                      ].map(({ k, v }) => (
                        <div key={k} className="min-w-0 rounded-xl bg-canvas/60 px-2.5 py-2">
                          <dt className="truncate text-gray-500">{k}</dt>
                          <dd className="truncate font-semibold text-ink tabular-nums">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </Link>
                </li>
              ))}
            </ul>
            {/* Tablet and up: table */}
            <table className="hidden w-full text-sm md:table">
              <thead>
                <tr className="border-y border-gray-900/[0.06] bg-canvas/50 font-mono text-[10px] tracking-[0.12em] text-gray-400 uppercase">
                  <th className="px-6 py-2.5 text-start font-medium">{t("compare.gym")}</th>
                  <th className="px-3 py-2.5 text-end font-medium">{t("compare.visits")}</th>
                  <th className="px-3 py-2.5 text-end font-medium">{t("compare.members")}</th>
                  <th className="px-3 py-2.5 text-start font-medium">{t("compare.busiest")}</th>
                  <th className="px-3 py-2.5 text-end font-medium">{t("compare.rating")}</th>
                  <th className="px-6 py-2.5 text-end font-medium">{t("compare.revenue")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-900/[0.05]">
                {comparison.map((row) => (
                  <tr key={row.id} className={cn("hover:bg-canvas/40", row.id === gym._id.toHexString() && "bg-volt-soft/40")}>
                    <td className="px-6 py-3">
                      <Link href={`/studio/insights?gym=${row.id}`} className="font-medium text-ink hover:text-emerald-700">
                        {row.name}
                      </Link>
                      <p className="text-xs text-gray-500">
                        {row.area}, {row.city}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-end text-gray-700 tabular-nums">
                      <span className="inline-flex items-center gap-2">
                        {num(row.visits30)}
                        <Trend value={trendOf(row.visits30, row.visitsPrev30)} label={trendLabel} />
                      </span>
                    </td>
                    <td className="px-3 py-3 text-end text-gray-700 tabular-nums">{num(row.members30)}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-700">{row.busiest ? slotLabel(row.busiest, locale) : "–"}</td>
                    <td className="px-3 py-3 text-end text-gray-700 tabular-nums">{row.rating ? num(row.rating) : "–"}</td>
                    <td className="px-6 py-3 text-end font-semibold whitespace-nowrap text-ink tabular-nums">{formatMoney(row.revenue30, row.currency, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>

      <section className="mt-6 rounded-3xl border border-dashed border-gray-900/[0.12] px-5 py-4 sm:px-6">
        <h2 className="text-sm font-semibold text-ink">{t("method.title")}</h2>
        <p className="mt-1 max-w-3xl text-sm text-gray-500">{t("method.body", { minutes: VISIT_MINUTES })}</p>
      </section>
    </div>
  );
}
