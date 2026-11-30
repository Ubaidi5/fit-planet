import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { CROWDED_SHARE } from "@/server/modules/insights";
import { dayLabel, hourLabel } from "./format";

interface Props {
  /** Estimated people per weekday (Monday first) and hour */
  people: number[][];
  open: boolean[][];
  capacity: number;
  locale: string;
}

/** The hours worth drawing: from the first open or busy hour to the last one */
function hourRange(people: number[][], open: boolean[][]) {
  let first = 23;
  let last = 0;
  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      if (open[day][hour] || people[day][hour] > 0) {
        first = Math.min(first, hour);
        last = Math.max(last, hour);
      }
    }
  }
  return first > last ? { first: 0, last: 23 } : { first, last };
}

/**
 * Weekday x hour heatmap of the estimated crowd. Time runs left to right in
 * every language, so the grid stays LTR; only the labels are translated.
 */
export function CrowdHeatmap({ people, open, capacity, locale }: Props) {
  const t = useTranslations("studio.insights.heatmap");
  const { first, last } = hourRange(people, open);
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const max = Math.max(1, ...people.flat());
  const crowdedAt = capacity * CROWDED_SHARE;
  // Label every third hour, or every other one when the day is short
  const step = hours.length > 16 ? 3 : 2;
  const columns = { gridTemplateColumns: `2.25rem repeat(${hours.length}, minmax(0, 1fr))` };

  return (
    <div dir="ltr">
      <div role="img" aria-label={t("aria")} className="grid gap-[3px]" style={columns}>
        {people.map((row, day) => (
          <div key={day} className="contents">
            <span className="flex items-center font-mono text-[10px] tracking-[0.08em] text-gray-400 uppercase">{dayLabel(day, locale, "short")}</span>
            {hours.map((hour) => {
              const value = row[hour];
              const isOpen = open[day][hour];
              const crowded = value >= crowdedAt && value > 0;
              const level = value / max;
              return (
                <span
                  key={hour}
                  title={isOpen || value > 0 ? t("cell", { day: dayLabel(day, locale, "long"), hour: hourLabel(hour, locale), people: value }) : `${dayLabel(day, locale, "long")} ${hourLabel(hour, locale)} · ${t("closed")}`}
                  className={cn(
                    "h-6 rounded-[4px] sm:h-8 sm:rounded-[5px] lg:h-11",
                    !isOpen && value === 0 && "bg-[repeating-linear-gradient(135deg,var(--color-gray-900)_0_1px,transparent_1px_5px)] opacity-[0.08]",
                    isOpen && value === 0 && "bg-gray-100",
                    crowded && "bg-stamp-magenta",
                  )}
                  style={
                    value > 0 && !crowded
                      ? { backgroundColor: `color-mix(in oklch, var(--color-emerald-600) ${Math.round(18 + level * 82)}%, var(--color-surface))` }
                      : undefined
                  }
                />
              );
            })}
          </div>
        ))}
        <span />
        {hours.map((hour) => (
          <span key={hour} className="relative h-4">
            {(hour - first) % step === 0 && (
              <span className="absolute start-0 top-1 font-mono text-[10px] whitespace-nowrap text-gray-400">{hourLabel(hour, locale)}</span>
            )}
          </span>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-gray-500">
        <span className="flex items-center gap-2">
          {t("quiet")}
          <span className="h-2.5 w-20 rounded-full bg-linear-to-r from-[color-mix(in_oklch,var(--color-emerald-600)_18%,var(--color-surface))] to-emerald-600" />
          {t("busy")}
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-[3px] bg-stamp-magenta" />
          {t("crowded")}
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-[3px] bg-[repeating-linear-gradient(135deg,var(--color-gray-900)_0_1px,transparent_1px_4px)] opacity-25" />
          {t("closed")}
        </span>
      </div>
    </div>
  );
}
