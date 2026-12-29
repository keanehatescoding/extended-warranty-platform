import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { underwriters, retailers, plans } from "../src/db/schema";
import {
  PLANS,
  RETAILERS,
  UNDERWRITERS,
  assignPlansToUnderwriters,
  decideSeedAction,
} from "./seed-data";

export async function runSeed(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to seed the database");
  }

  // Bound connection setup like scripts/migrate.ts, so a database that
  // stalls in startup/auth fails fast instead of hanging the seed forever.
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5_000 });
  try {
    const client = await pool.connect();
    try {
      const db = drizzle({ client });

      const [existingUnderwriter] = await db
        .select({ id: underwriters.id })
        .from(underwriters)
        .limit(1);
      const [existingRetailer] = await db
        .select({ id: retailers.id })
        .from(retailers)
        .limit(1);
      const [existingPlan] = await db
        .select({ id: plans.id })
        .from(plans)
        .limit(1);

      const action = decideSeedAction({
        underwriter: Boolean(existingUnderwriter),
        retailer: Boolean(existingRetailer),
        plan: Boolean(existingPlan),
      });
      if (action === "skip") {
        console.log("Seed data already present; skipping.");
        return;
      }

      const { insertedUnderwriters, insertedRetailers, planRows } =
        await db.transaction(async (tx) => {
          const insertedUnderwriters = await tx
            .insert(underwriters)
            .values(UNDERWRITERS)
            .returning();
          const insertedRetailers = await tx
            .insert(retailers)
            .values(RETAILERS)
            .returning();

          const planRows = assignPlansToUnderwriters(
            PLANS,
            insertedUnderwriters.map((underwriter) => underwriter.id),
          );
          await tx.insert(plans).values(planRows);

          return { insertedUnderwriters, insertedRetailers, planRows };
        });

      console.log(
        `Seeded ${insertedUnderwriters.length} underwriters, ` +
          `${insertedRetailers.length} retailers and ${planRows.length} plans.`,
      );
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

export function isCliEntry(argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(argv1);
  } catch {
    return false;
  }
}

async function main() {
  await runSeed();
}

if (isCliEntry()) {
  main().catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  });
}
