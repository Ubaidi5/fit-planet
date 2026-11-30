/**
 * Fills Gym Insights for the demo owner's gym (owner@fitplanet.dev, from db:seed):
 * a sample floor, eight weeks of check-ins with a realistic daily rhythm, and
 * workouts logged after those visits. Local development only.
 *
 *   bun run db:demo-insights            # add (replaces earlier demo activity)
 *   bun run db:demo-insights --remove   # take the demo activity out again
 */
import { ObjectId } from "mongodb";
import { getMongoClient } from "@/server/db/client";
import { collections, ensureIndexes } from "@/server/db/collections";
import type { CheckinDoc, GymFloor, WorkoutDoc } from "@/server/db/models";
import { floorId } from "@/lib/floor";

/** Marks demo check-ins (as the scanning user) and demo workouts (as the routine name) */
const DEMO_SCANNER = new ObjectId("00000000000000000000d3a0");
const DEMO_ROUTINE = "Insights demo";
const WEEKS = 8;
const MEMBERS = 180;

if (process.env.NODE_ENV === "production") {
  console.error("db:demo-insights is for local development only.");
  process.exit(1);
}

/** Arrivals per hour on a typical weekday and weekend day, before noise */
const WEEKDAY = [0, 0, 0, 0, 0, 1, 5, 9, 7, 4, 3, 3, 5, 4, 3, 3, 5, 10, 14, 13, 9, 5, 2, 0];
const WEEKEND = [0, 0, 0, 0, 0, 0, 1, 3, 6, 9, 10, 9, 7, 5, 4, 4, 5, 6, 5, 4, 3, 1, 0, 0];

/** Members here lift far more than they run: the floor below has too many treadmills */
const SESSIONS = [
  ["ex009", "ex010", "ex011", "ex013"],
  ["ex001", "ex002", "ex008", "ex013"],
  ["ex005", "ex006", "ex004", "ex012"],
  ["ex007", "ex008", "ex015", "ex002"],
  ["ex016", "ex017", "ex006"],
  ["ex009", "ex001", "ex005"],
];

function random(seed: number) {
  const x = Math.sin(seed) * 10_000;
  return x - Math.floor(x);
}

function sampleFloor(): GymFloor {
  const zone = (name: string, kind: GymFloor["zones"][number]["kind"]) => ({ id: floorId(), name, kind });
  const cardio = zone("Cardio deck", "cardio");
  const weights = zone("Free weights", "free_weights");
  const machines = zone("Machine floor", "machines");
  const functional = zone("Functional rig", "functional");
  const item = (name: string, category: GymFloor["assets"][number]["category"], zoneId: string, quantity: number, status: "ok" | "faulty" = "ok") => ({
    id: floorId(),
    name,
    category,
    zoneId,
    quantity,
    status,
  });
  return {
    zones: [cardio, weights, machines, functional],
    assets: [
      item("Treadmill", "treadmill", cardio.id, 14),
      item("Treadmill", "treadmill", cardio.id, 1, "faulty"),
      item("Spin bike", "bike", cardio.id, 8),
      item("Rower", "rowing_machine", cardio.id, 3),
      item("Squat rack with barbell", "barbell", weights.id, 3),
      item("Dumbbell rack 2–40 kg", "dumbbell", weights.id, 2),
      item("Adjustable bench", "bench", weights.id, 5),
      item("Dual cable station", "cable", machines.id, 2),
      item("Leg press", "machine", machines.id, 2),
      item("Lat pulldown", "machine", machines.id, 1, "faulty"),
      item("Chest press", "machine", machines.id, 2),
      item("Pull-up bar", "pull_up_bar", functional.id, 2),
      item("Kettlebell set", "kettlebell", functional.id, 1),
    ],
    updatedAt: new Date(),
  };
}

async function main() {
  await ensureIndexes();
  const owner = await (await collections.users()).findOne({ email: "owner@fitplanet.dev" });
  const gym = owner && (await (await collections.gyms()).findOne({ ownerId: owner._id }));
  if (!gym) throw new Error("Run `bun run db:seed` first: no gym for owner@fitplanet.dev");

  const checkins = await collections.checkins();
  const workouts = await collections.workouts();
  await checkins.deleteMany({ gymId: gym._id, byUserId: DEMO_SCANNER });
  await workouts.deleteMany({ gymId: gym._id, routineName: DEMO_ROUTINE });

  if (process.argv.includes("--remove")) {
    await (await collections.gyms()).updateOne({ _id: gym._id }, { $unset: { floor: "" } });
    console.log(`✓ removed demo insights from ${gym.name}`);
    return;
  }

  await (await collections.gyms()).updateOne({ _id: gym._id }, { $set: { floor: sampleFloor() } });

  const members = Array.from({ length: MEMBERS }, () => new ObjectId());
  const offset = (date: Date) => {
    // The gym's UTC offset in minutes at that moment, so hours land in local time
    const local = new Date(date.toLocaleString("en-US", { timeZone: gym.timezone }));
    const utc = new Date(date.toLocaleString("en-US", { timeZone: "UTC" }));
    return (local.getTime() - utc.getTime()) / 60_000;
  };

  const now = Date.now();
  const visits: CheckinDoc[] = [];
  const logged: WorkoutDoc[] = [];
  let seed = 1;
  for (let daysAgo = WEEKS * 7; daysAgo >= 0; daysAgo--) {
    const day = new Date(now - daysAgo * 86_400_000);
    const midnightUtc = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
    const weekday = new Date(midnightUtc).getUTCDay();
    const profile = weekday === 0 || weekday === 6 ? WEEKEND : WEEKDAY;
    // Slow growth over the eight weeks
    const growth = 0.75 + 0.35 * (1 - daysAgo / (WEEKS * 7));
    for (let hour = 0; hour < 24; hour++) {
      const count = Math.round(profile[hour] * growth * (0.7 + random(seed++) * 0.6));
      for (let n = 0; n < count; n++) {
        const localMs = midnightUtc + hour * 3_600_000 + Math.floor(random(seed++) * 3_600_000);
        const at = new Date(localMs - offset(new Date(localMs)) * 60_000);
        if (at.getTime() > now) continue;
        // Regulars come often, others now and then
        const pick = random(seed++);
        const userId = members[Math.floor((pick * pick) * MEMBERS)];
        visits.push({ _id: new ObjectId(), bookingId: new ObjectId(), gymId: gym._id, userId, byUserId: DEMO_SCANNER, method: "manual", at });

        if (daysAgo <= 30 && random(seed++) < 0.45) {
          const plan = SESSIONS[Math.floor(random(seed++) * SESSIONS.length)];
          const startedAt = new Date(at.getTime() + 5 * 60_000);
          const exercises = plan.map((exerciseId) => ({
            exerciseId,
            sets: Array.from({ length: 3 + Math.floor(random(seed++) * 2) }, () => ({ reps: 10, weight: 20, done: true })),
          }));
          const setsDone = exercises.reduce((total, e) => total + e.sets.length, 0);
          logged.push({
            _id: new ObjectId(),
            userId,
            gymId: gym._id,
            routineId: null,
            routineName: DEMO_ROUTINE,
            startedAt,
            completedAt: new Date(startedAt.getTime() + 55 * 60_000),
            durationMin: 55,
            exercises,
            volumeKg: setsDone * 200,
            setsDone,
            createdAt: startedAt,
          });
        }
      }
    }
  }

  if (visits.length) await checkins.insertMany(visits);
  if (logged.length) await workouts.insertMany(logged);
  console.log(`✓ ${gym.name}: sample floor, ${visits.length} check-ins over ${WEEKS} weeks, ${logged.length} workouts`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => (await getMongoClient()).close());
