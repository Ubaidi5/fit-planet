import "server-only";
import type { ObjectId } from "mongodb";
import { collections } from "@/server/db/collections";
import type { GymDoc } from "@/server/db/models";
import { exerciseById, exercises } from "@/lib/data/exercises";
import { isTrackedCategory, type TrackedCategory, type ZoneKind } from "@/lib/floor";
import { addDays, todayIn } from "@/lib/dates";
import { VISIT_MINUTES } from "./gyms";

/**
 * Gym Insights: how a gym is used, worked out from data Fit Planet already has.
 * Check-ins stand in for attendance and crowding (a camera product would count
 * people on the floor), and workouts logged while checked in stand in for
 * equipment use. Every number here is an estimate and the studio says so.
 */

/** Weeks of check-ins behind the crowd heatmap */
export const HEATMAP_WEEKS = 8;
/** Weeks shown in the attendance trend */
export const TREND_WEEKS = 12;
/** A slot is crowded when the estimated head count reaches this share of capacity */
export const CROWDED_SHARE = 0.8;
/** Fewer logged sets than this and equipment signals are only an early read */
export const MIN_SETS_FOR_SIGNAL = 60;

/** Monday = 0 … Sunday = 6 */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface Slot {
  day: Weekday;
  hour: number;
  /** Estimated people on the floor */
  people: number;
  /** Share of capacity, 0..1+ */
  load: number;
}

export interface WeekPoint {
  /** Monday of the week, YYYY-MM-DD in the gym's timezone */
  week: string;
  visits: number;
  members: number;
}

export type DemandSignal = "high" | "balanced" | "low" | "unused" | "missing";

export interface CategoryDemand {
  category: TrackedCategory;
  /** Completed sets logged on this kind of equipment, last 30 days */
  sets: number;
  demandShare: number;
  /** Working items of this kind the owner listed */
  supply: number;
  supplyShare: number;
  signal: DemandSignal;
}

export interface ZoneUse {
  id: string;
  name: string;
  kind: ZoneKind;
  items: number;
  faulty: number;
  /** Share of all logged sets that happened on this zone's equipment */
  demandShare: number;
}

export interface GymInsights {
  capacity: number;
  timezone: string;
  /** Average arrivals per weekday and hour, [day][hour] */
  arrivals: number[][];
  /** Estimated people on the floor per weekday and hour, [day][hour] */
  people: number[][];
  /** Slots when the gym is normally open, [day][hour] */
  open: boolean[][];
  busiest: Slot | null;
  quietest: Slot | null;
  crowdedSlots: number;
  /** Average check-ins per weekday, Monday first */
  byWeekday: number[];
  attendance: {
    visits30: number;
    visitsPrev30: number;
    members30: number;
    membersPrev30: number;
    newMembers30: number;
    /** Members with two or more visits in the last 30 days, as a share of members30 */
    returningShare: number;
    visitsPerMember: number;
    weekly: WeekPoint[];
  };
  equipment: {
    hasFloor: boolean;
    workouts30: number;
    loggers30: number;
    totalSets: number;
    earlySignal: boolean;
    categories: CategoryDemand[];
    zones: ZoneUse[];
    faulty: { id: string; name: string; zone: string | null; quantity: number }[];
  };
}

export interface GymComparison {
  id: string;
  name: string;
  area: string;
  city: string;
  currency: string;
  visits30: number;
  visitsPrev30: number;
  members30: number;
  revenue30: number;
  busiest: { day: Weekday; hour: number } | null;
  rating: number;
}

const DAY_MS = 86_400_000;

/** Mongo's $dayOfWeek is 1 = Sunday … 7 = Saturday; ours is Monday first */
const mondayFirst = (mongoDay: number) => ((mongoDay + 5) % 7) as Weekday;

const grid = <T>(fill: () => T) => Array.from({ length: 7 }, () => Array.from({ length: 24 }, fill));

function minutesOf(time: string) {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

const DAY_NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/** Which hours the gym is open on each weekday, from its weekly or daily hours */
export function openSlots(gym: Pick<GymDoc, "hours" | "operatingHours">): boolean[][] {
  return grid(() => false).map((row, day) => {
    const own = gym.operatingHours?.find((h) => h.day.toLowerCase() === DAY_NAMES[day]);
    if (own?.isClosed) return row;
    if (!own && gym.hours.is24Hours) return row.map(() => true);
    const open = minutesOf(own?.open ?? gym.hours.open);
    const close = minutesOf(own?.close ?? gym.hours.close);
    return row.map((_, hour) => {
      const start = hour * 60;
      const end = start + 60;
      // An hour counts when the gym is open for any part of it; closing after midnight wraps
      if (close > open) return start < close && end > open;
      if (close === open) return true;
      return end > open || start < close;
    });
  });
}

/**
 * People on the floor in each hour, from arrivals. A visit lasts VISIT_MINUTES,
 * so the people in a slot are this hour's arrivals plus the share of earlier
 * arrivals who are still training.
 */
export function estimatePeople(arrivals: number[][]): number[][] {
  const flat = arrivals.flat();
  return arrivals.map((row, day) =>
    row.map((_, hour) => {
      let total = 0;
      STAY_WEIGHTS.forEach((weight, back) => {
        total += flat[(day * 24 + hour - back + flat.length) % flat.length] * weight;
      });
      return Math.round(total * 10) / 10;
    }),
  );
}

/**
 * Average share of an hour that someone who arrived `back` hours earlier
 * spends on the floor, with arrival times spread evenly over their hour.
 * For a 90 minute visit: [0.5, 0.875, 0.125], adding up to 1.5 hours.
 */
const STAY_WEIGHTS = (() => {
  const weights: number[] = [];
  for (let back = 0; back * 60 < VISIT_MINUTES + 60; back++) {
    let sum = 0;
    const steps = 60;
    for (let i = 0; i < steps; i++) {
      const arrive = -60 * back + (i + 0.5);
      const overlap = Math.max(0, Math.min(60, arrive + VISIT_MINUTES) - Math.max(0, arrive));
      sum += overlap / 60;
    }
    if (sum > 0) weights.push(sum / steps);
  }
  return weights;
})();

function pickSlots(people: number[][], open: boolean[][], capacity: number) {
  let busiest: Slot | null = null;
  let quietest: Slot | null = null;
  let crowdedSlots = 0;
  const cap = Math.max(1, capacity);
  people.forEach((row, d) =>
    row.forEach((value, hour) => {
      const day = d as Weekday;
      const slot = { day, hour, people: value, load: value / cap };
      if (value / cap >= CROWDED_SHARE) crowdedSlots++;
      if (value > 0 && (!busiest || value > busiest.people)) busiest = slot;
      // Quiet hours worth promoting: open, and in the usual training day rather than at dawn
      if (open[d][hour] && hour >= 7 && hour <= 21 && (!quietest || value < quietest.people)) quietest = slot;
    }),
  );
  return { busiest: busiest as Slot | null, quietest: busiest ? (quietest as Slot | null) : null, crowdedSlots };
}

function signalFor(demandShare: number, supplyShare: number, sets: number, supply: number): DemandSignal {
  if (supply === 0) return "missing";
  if (sets === 0) return "unused";
  const ratio = demandShare / supplyShare;
  if (ratio >= 1.5) return "high";
  if (ratio <= 0.5) return "low";
  return "balanced";
}

/** Equipment kinds at least one catalog exercise uses */
const LOGGABLE = new Set<string>(exercises.flatMap((e) => e.equipment));
const isLoggable = (category: string): category is TrackedCategory => isTrackedCategory(category) && LOGGABLE.has(category);

/** Splits logged sets across the equipment each exercise needs and compares with what the gym has */
export function equipmentDemand(setsByExercise: Map<string, number>, floor: GymDoc["floor"]) {
  const demand = new Map<TrackedCategory, number>();
  for (const [exerciseId, sets] of setsByExercise) {
    const kinds = (exerciseById.get(exerciseId)?.equipment ?? []).filter(isTrackedCategory);
    for (const kind of kinds) demand.set(kind, (demand.get(kind) ?? 0) + sets / kinds.length);
  }

  // Only equipment the exercise catalog can log is compared; a bike with no bike exercise would always look unused
  const supply = new Map<TrackedCategory, number>();
  for (const asset of floor?.assets ?? []) {
    if (asset.status === "ok" && isLoggable(asset.category)) supply.set(asset.category, (supply.get(asset.category) ?? 0) + asset.quantity);
  }

  const totalSets = [...demand.values()].reduce((a, b) => a + b, 0);
  const totalSupply = [...supply.values()].reduce((a, b) => a + b, 0);
  const kinds = new Set<TrackedCategory>([...demand.keys(), ...supply.keys()]);
  const categories: CategoryDemand[] = [...kinds]
    .map((category) => {
      const sets = Math.round(demand.get(category) ?? 0);
      const items = supply.get(category) ?? 0;
      const demandShare = totalSets > 0 ? (demand.get(category) ?? 0) / totalSets : 0;
      const supplyShare = totalSupply > 0 ? items / totalSupply : 0;
      return { category, sets, demandShare, supply: items, supplyShare, signal: signalFor(demandShare, supplyShare, sets, items) };
    })
    .sort((a, b) => b.demandShare - a.demandShare || b.supplyShare - a.supplyShare);

  // A zone's share of use: each category's sets split over its items by quantity
  const zones: ZoneUse[] = (floor?.zones ?? []).map((zone) => {
    const assets = floor!.assets.filter((a) => a.zoneId === zone.id);
    let share = 0;
    for (const asset of assets) {
      if (asset.status !== "ok" || !isLoggable(asset.category)) continue;
      const total = supply.get(asset.category) ?? 0;
      const sets = demand.get(asset.category) ?? 0;
      if (total > 0 && totalSets > 0) share += (sets * (asset.quantity / total)) / totalSets;
    }
    return {
      id: zone.id,
      name: zone.name,
      kind: zone.kind,
      items: assets.reduce((n, a) => n + a.quantity, 0),
      faulty: assets.filter((a) => a.status === "faulty").reduce((n, a) => n + a.quantity, 0),
      demandShare: share,
    };
  });

  const zoneName = new Map((floor?.zones ?? []).map((z) => [z.id, z.name]));
  const faulty = (floor?.assets ?? [])
    .filter((a) => a.status === "faulty")
    .map((a) => ({ id: a.id, name: a.name, zone: a.zoneId ? (zoneName.get(a.zoneId) ?? null) : null, quantity: a.quantity }));

  return { totalSets: Math.round(totalSets), categories, zones, faulty };
}

export async function gymInsights(gym: GymDoc, now = new Date()): Promise<GymInsights> {
  const tz = gym.timezone;
  const today = todayIn(tz, now);
  // Whole weeks ending yesterday, so every weekday appears the same number of times
  const heatFrom = new Date(now.getTime() - HEATMAP_WEEKS * 7 * DAY_MS);
  const from30 = new Date(now.getTime() - 30 * DAY_MS);
  const from60 = new Date(now.getTime() - 60 * DAY_MS);
  const trendFrom = new Date(`${addDays(today, -TREND_WEEKS * 7 - 6)}T00:00:00Z`);

  const checkins = await collections.checkins();
  const workouts = await collections.workouts();
  const gymId = gym._id;

  const [slots, periods, members, weekly, sets, workoutTotals] = await Promise.all([
    checkins
      .aggregate<{ _id: { d: number; h: number }; n: number }>([
        { $match: { gymId, at: { $gte: heatFrom, $lt: now } } },
        { $group: { _id: { d: { $dayOfWeek: { date: "$at", timezone: tz } }, h: { $hour: { date: "$at", timezone: tz } } }, n: { $sum: 1 } } },
      ])
      .toArray(),
    checkins
      .aggregate<{ _id: "now" | "prev"; visits: number; members: string[] }>([
        { $match: { gymId, at: { $gte: from60, $lt: now } } },
        { $group: { _id: { $cond: [{ $gte: ["$at", from30] }, "now", "prev"] }, visits: { $sum: 1 }, members: { $addToSet: "$userId" } } },
        { $project: { visits: 1, members: { $size: "$members" } } },
      ])
      .toArray() as unknown as Promise<{ _id: "now" | "prev"; visits: number; members: number }[]>,
    // Per member who came in the last 30 days: visits in that window and their first visit ever
    checkins
      .aggregate<{ _id: ObjectId; recent: number; first: Date }>([
        { $match: { gymId, at: { $lt: now } } },
        { $group: { _id: "$userId", recent: { $sum: { $cond: [{ $gte: ["$at", from30] }, 1, 0] } }, first: { $min: "$at" } } },
        { $match: { recent: { $gt: 0 } } },
      ])
      .toArray(),
    checkins
      .aggregate<{ _id: Date; visits: number; members: number }>([
        { $match: { gymId, at: { $gte: trendFrom, $lt: now } } },
        {
          $group: {
            _id: { $dateTrunc: { date: "$at", unit: "week", startOfWeek: "monday", timezone: tz } },
            visits: { $sum: 1 },
            members: { $addToSet: "$userId" },
          },
        },
        { $project: { visits: 1, members: { $size: "$members" } } },
      ])
      .toArray(),
    workouts
      .aggregate<{ _id: string; sets: number }>([
        { $match: { gymId, completedAt: { $gte: from30 } } },
        { $unwind: "$exercises" },
        {
          $group: {
            _id: "$exercises.exerciseId",
            sets: { $sum: { $size: { $filter: { input: "$exercises.sets", as: "s", cond: "$$s.done" } } } },
          },
        },
      ])
      .toArray(),
    workouts
      .aggregate<{ workouts: number; loggers: ObjectId[] }>([
        { $match: { gymId, completedAt: { $gte: from30 } } },
        { $group: { _id: null, workouts: { $sum: 1 }, loggers: { $addToSet: "$userId" } } },
      ])
      .toArray(),
  ]);

  const counts = grid(() => 0);
  for (const s of slots) counts[mondayFirst(s._id.d)][s._id.h] += s.n;
  const arrivals = counts.map((row) => row.map((n) => Math.round((n / HEATMAP_WEEKS) * 10) / 10));
  const people = estimatePeople(arrivals);
  const open = openSlots(gym);
  const picked = pickSlots(people, open, gym.capacity.max);
  const byWeekday = counts.map((row) => Math.round((row.reduce((a, b) => a + b, 0) / HEATMAP_WEEKS) * 10) / 10);

  const cur = periods.find((p) => p._id === "now");
  const prev = periods.find((p) => p._id === "prev");
  const members30 = members.length;
  const visits30 = cur?.visits ?? 0;

  // Fill empty weeks so the trend never skips one
  const byWeek = new Map(weekly.map((w) => [todayIn(tz, w._id), w]));
  const thisMonday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const trend: WeekPoint[] = Array.from({ length: TREND_WEEKS }, (_, i) => {
    const week = addDays(thisMonday, -(TREND_WEEKS - 1 - i) * 7);
    const row = byWeek.get(week);
    return { week, visits: row?.visits ?? 0, members: row?.members ?? 0 };
  });

  const demand = equipmentDemand(new Map(sets.map((s) => [s._id, s.sets])), gym.floor);

  return {
    capacity: gym.capacity.max,
    timezone: tz,
    arrivals,
    people,
    open,
    ...picked,
    byWeekday,
    attendance: {
      visits30,
      visitsPrev30: prev?.visits ?? 0,
      members30,
      membersPrev30: prev?.members ?? 0,
      newMembers30: members.filter((m) => m.first >= from30).length,
      returningShare: members30 ? members.filter((m) => m.recent >= 2).length / members30 : 0,
      visitsPerMember: members30 ? Math.round((visits30 / members30) * 10) / 10 : 0,
      weekly: trend,
    },
    equipment: {
      hasFloor: (gym.floor?.assets.length ?? 0) > 0,
      workouts30: workoutTotals[0]?.workouts ?? 0,
      loggers30: workoutTotals[0]?.loggers.length ?? 0,
      earlySignal: demand.totalSets < MIN_SETS_FOR_SIGNAL,
      ...demand,
    },
  };
}

/** Side-by-side numbers for owners who run more than one gym */
export async function compareGyms(gyms: GymDoc[], now = new Date()): Promise<GymComparison[]> {
  const from30 = new Date(now.getTime() - 30 * DAY_MS);
  const from60 = new Date(now.getTime() - 60 * DAY_MS);
  const heatFrom = new Date(now.getTime() - HEATMAP_WEEKS * 7 * DAY_MS);
  const checkins = await collections.checkins();
  const bookings = await collections.bookings();

  return Promise.all(
    gyms.map(async (gym) => {
      const tz = gym.timezone;
      const [periods, slots, revenue] = await Promise.all([
        checkins
          .aggregate<{ _id: "now" | "prev"; visits: number; members: number }>([
            { $match: { gymId: gym._id, at: { $gte: from60, $lt: now } } },
            { $group: { _id: { $cond: [{ $gte: ["$at", from30] }, "now", "prev"] }, visits: { $sum: 1 }, members: { $addToSet: "$userId" } } },
            { $project: { visits: 1, members: { $size: "$members" } } },
          ])
          .toArray(),
        checkins
          .aggregate<{ _id: { d: number; h: number }; n: number }>([
            { $match: { gymId: gym._id, at: { $gte: heatFrom, $lt: now } } },
            { $group: { _id: { d: { $dayOfWeek: { date: "$at", timezone: tz } }, h: { $hour: { date: "$at", timezone: tz } } }, n: { $sum: 1 } } },
            { $sort: { n: -1 } },
            { $limit: 1 },
          ])
          .toArray(),
        bookings
          .aggregate<{ total: number }>([
            { $match: { gymId: gym._id, status: "confirmed", currency: gym.currency, createdAt: { $gte: from30, $lt: now } } },
            { $group: { _id: null, total: { $sum: "$amount" } } },
          ])
          .toArray(),
      ]);
      const cur = periods.find((p) => p._id === "now");
      const prev = periods.find((p) => p._id === "prev");
      return {
        id: gym._id.toHexString(),
        name: gym.name,
        area: gym.address.area,
        city: gym.address.city,
        currency: gym.currency,
        visits30: cur?.visits ?? 0,
        visitsPrev30: prev?.visits ?? 0,
        members30: cur?.members ?? 0,
        revenue30: revenue[0]?.total ?? 0,
        busiest: slots[0] ? { day: mondayFirst(slots[0]._id.d), hour: slots[0]._id.h } : null,
        rating: gym.rating,
      };
    }),
  );
}
