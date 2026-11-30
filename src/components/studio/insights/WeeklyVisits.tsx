import { useTranslations } from "next-intl";
import type { WeekPoint } from "@/server/modules/insights";
import { formatDate } from "@/lib/dates";

/** Weekly visits as bars, with the members behind them as a darker bar inside. Pure SVG. */
export function WeeklyVisits({ weeks, locale }: { weeks: WeekPoint[]; locale: string }) {
  const t = useTranslations("studio.insights.attendance");
  const max = Math.max(1, ...weeks.map((w) => w.visits));
  const width = 600;
  const height = 160;
  const gap = 10;
  const barWidth = (width - gap * (weeks.length - 1)) / weeks.length;
  const inner = barWidth * 0.42;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" preserveAspectRatio="none" role="img" aria-label={t("aria")}>
        {[0, 0.5, 1].map((tick) => (
          <line
            key={tick}
            x1="0"
            x2={width}
            y1={height - tick * (height - 4)}
            y2={height - tick * (height - 4)}
            stroke="currentColor"
            className="text-gray-900/[0.06]"
            strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {weeks.map((week, i) => {
          const x = i * (barWidth + gap);
          const h = week.visits > 0 ? Math.max(4, (week.visits / max) * (height - 4)) : 2;
          const m = week.members > 0 ? Math.max(3, (week.members / max) * (height - 4)) : 0;
          const isLast = i === weeks.length - 1;
          return (
            <g key={week.week}>
              <title>{t("bar", { date: formatDate(week.week, locale), visits: week.visits, members: week.members })}</title>
              <rect x={x} y={height - h} width={barWidth} height={h} rx={5} className={week.visits > 0 ? (isLast ? "fill-emerald-200" : "fill-emerald-100") : "fill-gray-900/[0.06]"} />
              {m > 0 && <rect x={x + (barWidth - inner) / 2} y={height - m} width={inner} height={m} rx={3} className={isLast ? "fill-emerald-700" : "fill-emerald-500"} />}
            </g>
          );
        })}
      </svg>
      <div dir="ltr" className="mt-2 flex justify-between font-mono text-[10px] tracking-[0.08em] text-gray-400 uppercase">
        <span>{formatDate(weeks[0].week, locale)}</span>
        <span>{formatDate(weeks[Math.floor(weeks.length / 2)].week, locale)}</span>
        <span>{t("thisWeek")}</span>
      </div>
      <div className="mt-4 flex items-center gap-5 text-xs text-gray-500">
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-[3px] bg-emerald-100 ring-1 ring-emerald-200" />
          {t("visits")}
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-[3px] bg-emerald-500" />
          {t("members")}
        </span>
      </div>
    </div>
  );
}
