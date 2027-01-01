import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { is, type SQL } from "drizzle-orm";
import { PgDialect, PgTable, getTableConfig } from "drizzle-orm/pg-core";
import * as schema from "../src/db/schema";
import {
  claims,
  payouts,
  plans,
  policies,
  repairJobs,
  retailers,
  underwriters,
  users,
} from "../src/db/schema";

type Table = Parameters<typeof getTableConfig>[0];

const dialect = new PgDialect();

function checks(table: Table): Record<string, string> {
  return Object.fromEntries(
    getTableConfig(table).checks.map((c) => [c.name, dialect.sqlToQuery(c.value).sql]),
  );
}

function partialIndex(table: Table, name: string) {
  const index = getTableConfig(table).indexes.find((i) => i.config.name === name);
  if (!index) return undefined;
  return {
    unique: index.config.unique,
    columns: index.config.columns.map((column) =>
      "name" in column ? String(column.name) : String(column),
    ),
    where: index.config.where ? dialect.sqlToQuery(index.config.where).sql : undefined,
  };
}

function uniqueIndexColumns(table: Table) {
  return getTableConfig(table)
    .indexes.filter((index) => index.config.unique)
    .map((index) => ({
      name: index.config.name,
      columns: index.config.columns.map((column) =>
        typeof column === "object" && column !== null && "name" in column
          ? String(column.name)
          : String(column),
      ),
    }));
}

describe("database schema unique indexes", () => {
  it("identifies an underwriter by its IRA licence", () => {
    expect(uniqueIndexColumns(underwriters)).toContainEqual({
      name: "underwriters_ira_license_idx",
      columns: ["ira_license"],
    });
  });

  it("stops one underwriter fronting the same plan code twice", () => {
    expect(uniqueIndexColumns(plans)).toContainEqual({
      name: "plans_underwriter_code_idx",
      columns: ["underwriter_id", "code"],
    });
  });

  it("keeps the pre-existing identity unique indexes", () => {
    // Users are identified by lower-cased email (expression index), retailers
    // by slug; these are the invariants signup/seed paths rely on.
    expect(
      uniqueIndexColumns(users).some((index) => index.name === "users_email_lower_idx"),
    ).toBe(true);
    expect(uniqueIndexColumns(retailers)).toContainEqual({
      name: "retailers_slug_idx",
      columns: ["slug"],
    });
  });
});

describe("database schema money and date checks", () => {
  it("keeps plan pricing, term and limits payable", () => {
    expect(checks(plans)).toEqual({
      plans_term_months_check: '"plans"."term_months" > 0',
      plans_price_bps_check: '"plans"."price_bps" > 0 and "plans"."price_bps" <= 10000',
      plans_claim_limit_check: '"plans"."claim_limit_kes" > 0',
      plans_deductible_check:
        '"plans"."deductible_kes" >= 0 and "plans"."deductible_kes" < "plans"."claim_limit_kes"',
    });
  });

  it("refuses negative prices and inverted cover windows on policies", () => {
    expect(checks(policies)).toEqual({
      policies_retail_price_check: '"policies"."retail_price_kes" > 0',
      policies_premium_check: '"policies"."premium_kes" >= 0',
      policies_cover_window_check:
        '"policies"."starts_on" >= "policies"."purchased_on" and "policies"."expires_on" > "policies"."starts_on"',
    });
  });

  it("refuses negative claim amounts and payouts above the assessed loss", () => {
    expect(checks(claims)).toEqual({
      claims_amounts_check:
        '"claims"."deductible_kes" >= 0 and "claims"."assessed_kes" >= 0 and "claims"."payout_kes" >= 0',
      claims_payout_within_assessed_check:
        '"claims"."payout_kes" is null or ("claims"."assessed_kes" is not null and "claims"."payout_kes" <= "claims"."assessed_kes")',
    });
  });

  it("refuses non-positive payouts and negative repair costs", () => {
    expect(checks(payouts)).toEqual({ payouts_amount_check: '"payouts"."amount_kes" > 0' });
    expect(checks(repairJobs)).toEqual({ repair_jobs_cost_check: '"repair_jobs"."cost_kes" >= 0' });
  });

  it("bounds commission and revenue shares to 0-100%", () => {
    expect(checks(underwriters)).toEqual({
      underwriters_commission_bps_check: '"underwriters"."commission_bps" between 0 and 10000',
    });
    expect(checks(retailers)).toEqual({
      retailers_revenue_share_bps_check: '"retailers"."revenue_share_bps" between 0 and 10000',
    });
  });
});

describe("payout double-payment guards", () => {
  it("records a provider receipt at most once per channel", () => {
    expect(partialIndex(payouts, "payouts_channel_external_ref_idx")).toEqual({
      unique: true,
      columns: ["channel", "external_ref"],
      where: '"payouts"."external_ref" is not null',
    });
  });

  it("allows one pending-or-paid payout per claim, but retries after a failure", () => {
    expect(partialIndex(payouts, "payouts_claim_live_idx")).toEqual({
      unique: true,
      columns: ["claim_id"],
      where: `"payouts"."status" <> 'failed'`,
    });
  });
});

describe("generated migrations", () => {
  // The schema is only enforced once `npm run db:generate` has emitted it as
  // SQL. Compare against the newest drizzle-kit snapshot so a constraint added
  // here without a migration fails CI instead of silently never reaching the DB.
  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as {
    entries: { idx: number }[];
  };
  const latest = String(journal.entries.at(-1)!.idx).padStart(4, "0");
  const snapshot = JSON.parse(
    readFileSync(`drizzle/meta/${latest}_snapshot.json`, "utf8"),
  ) as {
    tables: Record<
      string,
      {
        checkConstraints: Record<string, { value: string }>;
        indexes: Record<
          string,
          { isUnique: boolean; where?: string; columns: { expression: string }[] }
        >;
      }
    >;
  };

  const tables: PgTable[] = Object.values(schema).flatMap((value) =>
    is(value, PgTable) ? [value as PgTable] : [],
  );

  it.each(tables.map((table) => [getTableConfig(table).name, table] as const))(
    "has the %s table's checks and indexes in the latest migration",
    (name, table) => {
      const migrated = snapshot.tables[`public.${name}`];
      expect(migrated, `table ${name} missing from snapshot`).toBeDefined();

      const migratedChecks = Object.fromEntries(
        Object.entries(migrated.checkConstraints).map(([key, c]) => [key, c.value]),
      );
      expect(migratedChecks).toEqual(checks(table));

      const indexes = getTableConfig(table).indexes.map((i) => ({
        name: i.config.name,
        unique: i.config.unique,
        // Expression columns render table-qualified; the snapshot omits the table.
        columns: i.config.columns.map((column) =>
          "name" in column
            ? String(column.name)
            : dialect.sqlToQuery(column as SQL).sql.replaceAll(`"${name}".`, ""),
        ),
        where: i.config.where ? dialect.sqlToQuery(i.config.where).sql : undefined,
      }));
      const migratedIndexes = Object.entries(migrated.indexes).map(([key, i]) => ({
        name: key,
        unique: i.isUnique,
        columns: i.columns.map((column) => column.expression),
        where: i.where,
      }));
      expect(migratedIndexes).toEqual(expect.arrayContaining(indexes));
      expect(migratedIndexes).toHaveLength(indexes.length);
    },
  );
});
