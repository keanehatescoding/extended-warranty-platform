import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { plans, retailers, underwriters, users } from "../src/db/schema";

function uniqueIndexColumns(table: Parameters<typeof getTableConfig>[0]) {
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
