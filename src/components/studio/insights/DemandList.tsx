import { useTranslations } from "next-intl";
import type { CategoryDemand, DemandSignal } from "@/server/modules/insights";
import { cn } from "@/lib/utils";
import { percent } from "./format";

const badge: Record<DemandSignal, string> = {
  high: "bg-stamp-magenta/10 text-stamp-magenta",
  balanced: "bg-emerald-50 text-emerald-700",
  low: "bg-stamp-ochre/10 text-stamp-ochre",
  unused: "bg-gray-900/[0.05] text-gray-500",
  missing: "bg-stamp-violet/10 text-stamp-violet",
};

/** Logged use next to the owner's share of equipment, one row per kind of equipment */
export function DemandList({ categories, locale }: { categories: CategoryDemand[]; locale: string }) {
  const t = useTranslations("studio.insights.equipment");
  const tc = useTranslations("studio.floor.categories");
  const scale = Math.max(0.01, ...categories.flatMap((c) => [c.demandShare, c.supplyShare]));

  return (
    <div>
      <div className="mb-3 flex items-center gap-5 text-xs text-gray-500">
        <span className="flex items-center gap-2">
          <span className="h-2 w-4 rounded-full bg-emerald-600" />
          {t("demand")}
        </span>
        <span className="flex items-center gap-2">
          <span className="h-2 w-4 rounded-full bg-gray-300" />
          {t("supply")}
        </span>
      </div>
      <ul className="divide-y divide-gray-900/[0.06]">
        {categories.map((row) => (
          <li key={row.category} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3.5 sm:grid-cols-[11rem_minmax(0,1fr)_7rem]">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{tc(row.category)}</p>
              <p className="truncate text-xs text-gray-500">
                {t("sets", { count: row.sets })} · {t("items", { count: row.supply })}
              </p>
            </div>
            <span className={cn("justify-self-end rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap sm:order-last", badge[row.signal])}>{t(`signal.${row.signal}`)}</span>
            <div className="col-span-2 space-y-1.5 sm:col-span-1">
              {[
                { share: row.demandShare, bar: "bg-emerald-600", label: t("demand") },
                { share: row.supplyShare, bar: "bg-gray-300", label: t("supply") },
              ].map(({ share, bar, label }) => (
                <div key={label} className="flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-900/[0.04]">
                    <div className={cn("h-full rounded-full", bar)} style={{ width: `${Math.max(share > 0 ? 2 : 0, (share / scale) * 100)}%` }} />
                  </div>
                  <span className="w-10 shrink-0 text-end font-mono text-[11px] text-gray-500 tabular-nums" aria-label={label}>
                    {percent(share, locale)}
                  </span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
