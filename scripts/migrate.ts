import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolClient } from "pg";
import { pathToFileURL } from "node:url";

/**
 * Check existing rows against constraints that a migration added as NOT VALID.
 * This runs after the migration has committed, one statement per transaction,
 * so the scan does not hold the ACCESS EXCLUSIVE lock that blocks reads and
 * writes. A bad row fails the run, and the next run tries again.
 */
async function validateConstraints(client: PoolClient) {
  const { rows } = await client.query<{ statement: string }>(`
    select format('ALTER TABLE %s VALIDATE CONSTRAINT %I', conrelid::regclass, conname) as statement
    from pg_constraint
    where not convalidated and contype = 'c' and connamespace = 'public'::regnamespace
  `);
  for (const { statement } of rows) {
    await client.query(statement);
  }
}

export async function runMigrations(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to run migrations");
  }

  const pool = new Pool({ connectionTimeoutMillis: 5_000, connectionString, max: 1 });
  const client = await pool.connect();
  const db = drizzle({ client });

  try {
    await migrate(db, { migrationsFolder: "./drizzle" });
    await validateConstraints(client);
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
