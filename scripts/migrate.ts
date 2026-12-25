import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { pathToFileURL } from "node:url";

export async function runMigrations(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to run migrations");
  }

  const pool = new Pool({ connectionTimeoutMillis: 5_000, connectionString, max: 1 });
  const client = await pool.connect();
  const db = drizzle({ client });

  try {
    await migrate(db, { migrationsFolder: "./drizzle" });
    console.log("Migrations applied successfully");
  } finally {
    client.release();
    await pool.end();
  }
}

export function isCliEntry(argv1 = process.argv[1]) {
  return Boolean(argv1 && import.meta.url === pathToFileURL(argv1).href);
}

async function main() {
  await runMigrations();
}

if (isCliEntry()) {
  main().catch((error) => {
    console.error("Migration failed:", error);
    process.exit(1);
  });
}
