import { describe, expect, it } from "vitest";
import {
  PLANS,
  RETAILERS,
  UNDERWRITERS,
  assignPlansToUnderwriters,
  decideSeedAction,
  type PlanSeed,
} from "../scripts/seed-data";
import { productKindEnum } from "../src/db/schema";

function expectBetween(value: number, exclusiveMin: number, max: number) {
  expect(value).toBeGreaterThan(exclusiveMin);
  expect(value).toBeLessThanOrEqual(max);
}

function planSeed(code: string): PlanSeed {
  return {
    code,
    name: code,
    productKind: "smartphone",
    termMonths: 12,
    priceBps: 1000,
    claimLimitKes: 60000,
  };
}

describe("seed data", () => {
  it("seeds at least one underwriter, retailer and plan", () => {
    expect(UNDERWRITERS.length).toBeGreaterThan(0);
    expect(RETAILERS.length).toBeGreaterThan(0);
    expect(PLANS.length).toBeGreaterThan(0);
  });

  it("gives every underwriter a distinct IRA licence and a sane commission", () => {
    const licences = UNDERWRITERS.map((underwriter) => underwriter.ira_license);
    // The same licence twice would seed one insurer as two underwriters.
    expect(new Set(licences).size).toBe(licences.length);
    for (const underwriter of UNDERWRITERS) {
      expect(underwriter.name.trim().length).toBeGreaterThan(0);
      // Basis points of premium: must be a real, but sub-100%, share.
      expectBetween(underwriter.commissionBps, 0, 10_000);
    }
  });

  it("gives every retailer a distinct slug and a sane revenue share", () => {
    const slugs = RETAILERS.map((retailer) => retailer.slug);
    // Also enforced by the retailers_slug_idx unique index; catching a
    // clash here names the slug instead of failing the seed mid-transaction.
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const retailer of RETAILERS) {
      expect(retailer.name.trim().length).toBeGreaterThan(0);
      expectBetween(retailer.revenueShareBps, 0, 10_000);
      expect(retailer.contactEmail).toContain("@");
    }
  });

  it("gives every plan a distinct code", () => {
    const codes = PLANS.map((plan) => plan.code);
    // Stricter than the database, which only forbids the same code twice for
    // one underwriter (plans_underwriter_code_idx): the seed assigns each
    // code once, to a single underwriter, so a repeat here is a typo.
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("keeps every plan's price, term and limits economically sane", () => {
    for (const plan of PLANS) {
      expect(plan.name.trim().length).toBeGreaterThan(0);
      // Price as bps of the retail price: over 100% would charge more
      // than the device is worth.
      expectBetween(plan.priceBps, 0, 10_000);
      expect(Number.isInteger(plan.termMonths)).toBe(true);
      expect(plan.termMonths).toBeGreaterThan(0);
      expect(plan.claimLimitKes).toBeGreaterThan(0);
      // A deductible at or above the claim limit can never pay out.
      expect(plan.deductibleKes ?? 0).toBeGreaterThanOrEqual(0);
      expect(plan.deductibleKes ?? 0).toBeLessThan(plan.claimLimitKes);
      expect(productKindEnum.enumValues).toContain(plan.productKind);
    }
  });
});

describe("decideSeedAction", () => {
  it("seeds when no seed tables have data", () => {
    expect(
      decideSeedAction({ underwriter: false, retailer: false, plan: false }),
    ).toBe("seed");
  });

  it("skips when every seed table already has data", () => {
    expect(
      decideSeedAction({ underwriter: true, retailer: true, plan: true }),
    ).toBe("skip");
  });

  it("refuses when only some seed tables have data", () => {
    const partialStates = [
      { underwriter: true, retailer: false, plan: false },
      { underwriter: false, retailer: true, plan: false },
      { underwriter: false, retailer: false, plan: true },
      { underwriter: true, retailer: true, plan: false },
      { underwriter: true, retailer: false, plan: true },
      { underwriter: false, retailer: true, plan: true },
    ];

    for (const presence of partialStates) {
      let thrown: unknown;
      try {
        decideSeedAction(presence);
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(Error);
      expect((thrown as Error).message).toBe(
        "Seed data is partially present; refusing to continue. Clean the seeded tables or finish seeding manually.",
      );
    }
  });
});

describe("assignPlansToUnderwriters", () => {
  it("attaches plans to underwriters round-robin", () => {
    const rows = assignPlansToUnderwriters(
      [planSeed("A-12"), planSeed("B-12"), planSeed("C-12"), planSeed("D-12")],
      ["underwriter-1", "underwriter-2"],
    );

    expect(rows.map((row) => row.underwriterId)).toEqual([
      "underwriter-1",
      "underwriter-2",
      "underwriter-1",
      "underwriter-2",
    ]);
    expect(rows.map((row) => row.code)).toEqual(["A-12", "B-12", "C-12", "D-12"]);
  });

  it("fronts every seeded plan with a seeded underwriter slot", () => {
    const rows = assignPlansToUnderwriters(PLANS, ["u1", "u2"]);

    expect(rows).toHaveLength(PLANS.length);
    // With more plans than underwriters, round-robin uses them all.
    expect(new Set(rows.map((row) => row.underwriterId))).toEqual(new Set(["u1", "u2"]));
  });

  it("does not mutate the plan seeds it is given", () => {
    const seeds = [planSeed("A-12")];
    assignPlansToUnderwriters(seeds, ["underwriter-1"]);

    expect(seeds[0]).not.toHaveProperty("underwriterId");
  });

  it("returns no rows when there are no plans", () => {
    expect(assignPlansToUnderwriters<PlanSeed>([], ["underwriter-1"])).toEqual([]);
  });

  it("throws a clear error when there is nobody to attach plans to", () => {
    expect(() => assignPlansToUnderwriters([planSeed("A-12")], [])).toThrow(
      /no underwriters/i,
    );
  });
});
