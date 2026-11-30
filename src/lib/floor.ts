// Gym floor vocabulary for Gym Insights, shared by the studio editor and the server.

/** Kinds of area an owner can mark on the floor */
export const ZONE_KINDS = ["cardio", "free_weights", "machines", "functional", "studio", "other"] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

/**
 * Equipment categories. All but "other" match an equipment type in the
 * exercise catalog, so logged workouts can be counted against them.
 */
export const ASSET_CATEGORIES = [
  "treadmill",
  "bike",
  "rowing_machine",
  "barbell",
  "dumbbell",
  "kettlebell",
  "bench",
  "cable",
  "machine",
  "pull_up_bar",
  "resistance_band",
  "other",
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

/** Categories logged workouts can tell us about */
export type TrackedCategory = Exclude<AssetCategory, "other">;
export const TRACKED_CATEGORIES = ASSET_CATEGORIES.filter((c): c is TrackedCategory => c !== "other");

export function isTrackedCategory(value: string): value is TrackedCategory {
  return (TRACKED_CATEGORIES as readonly string[]).includes(value);
}

/** The zone an item of this category usually stands in, used to suggest a zone */
export const DEFAULT_ZONE_KIND: Record<AssetCategory, ZoneKind> = {
  treadmill: "cardio",
  bike: "cardio",
  rowing_machine: "cardio",
  barbell: "free_weights",
  dumbbell: "free_weights",
  kettlebell: "functional",
  bench: "free_weights",
  cable: "machines",
  machine: "machines",
  pull_up_bar: "functional",
  resistance_band: "functional",
  other: "other",
};

export const FLOOR_LIMITS = { zones: 24, assets: 200, name: 60, quantity: 500 } as const;

/** Short id for a new zone or item, unique enough within one gym */
export function floorId() {
  return Math.random().toString(36).slice(2, 10);
}
