import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { underwriters, retailers, plans } from "../src/db/schema";
import {
  PLANS,
  RETAILERS,
  UNDERWRITERS,
  assignPlansToUnderwriters,
} from "./seed-data";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to seed the database");
  }

  // Bound connection setup like scripts/migrate.ts, so a database that
  // stalls in startup/auth fails fast instead of hanging the seed forever.
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5_000 });
  const client = await pool.connect();
  const db = drizzle({ client });

  try {
    const existing = await db
      .select({ id: underwriters.id })
      .from(underwriters)
      .limit(1);
    if (existing.length > 0) {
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
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
