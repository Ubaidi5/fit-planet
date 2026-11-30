/** "6 AM" or "06" for an hour of the day, in the viewer's clock */
export function hourLabel(hour: number, locale: string) {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1, hour)));
}

/** Weekday name with Monday = 0, in the viewer's language */
export function dayLabel(day: number, locale: string, style: "long" | "short" | "narrow" = "short") {
  // 2024-01-01 was a Monday
  return new Intl.DateTimeFormat(locale, { weekday: style, timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + day)));
}

/** "Tue 6 PM" */
export function slotLabel(slot: { day: number; hour: number }, locale: string) {
  return `${dayLabel(slot.day, locale)} ${hourLabel(slot.hour, locale)}`;
}

export function percent(share: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(share);
}
