import type { plans } from "../src/db/schema";

/** A plan row as seeded, before it is attached to an underwriter. */
export type PlanSeed = Omit<typeof plans.$inferInsert, "underwriterId">;

export const UNDERWRITERS = [
  {
    name: "Britam Insurance Company Limited",
    ira_license: "IRA/01/2025/00147",
    commissionBps: 1500,
  },
  {
    name: "APA Insurance Limited",
    ira_license: "IRA/01/2025/00023",
    commissionBps: 1500,
  },
];

export const RETAILERS = [
  {
    name: "Nairobi Electronics Hub",
    slug: "nairobi-electronics",
    contactEmail: "partners@nairobi-electronics.example",
    revenueShareBps: 2500,
  },
  {
    name: "Mombasa Phones Ltd",
    slug: "mombasa-phones",
    contactEmail: "warranty@mombasa-phones.example",
    revenueShareBps: 3000,
  },
];

// Price in KES as a percentage of retail price (bps). 1000 bps = 10%.
export const PLANS: PlanSeed[] = [
  {
    code: "SMART-12",
    name: "Smartphone - 12 months",
    productKind: "smartphone",
    termMonths: 12,
    priceBps: 1000,
    claimLimitKes: 60000,
    deductibleKes: 3000,
    coversAdp: true,
    coversMechanical: true,
  },
  {
    code: "SMART-24",
    name: "Smartphone - 24 months",
    productKind: "smartphone",
    termMonths: 24,
    priceBps: 1750,
    claimLimitKes: 60000,
    deductibleKes: 3000,
    coversAdp: true,
    coversMechanical: true,
  },
  {
    code: "LAP-12",
    name: "Laptop - 12 months",
    productKind: "laptop",
    termMonths: 12,
    priceBps: 900,
    claimLimitKes: 120000,
    deductibleKes: 5000,
    coversAdp: true,
    coversMechanical: true,
  },
  {
    code: "TV-12",
    name: "TV - 12 months",
    productKind: "tv",
    termMonths: 12,
    priceBps: 800,
    claimLimitKes: 80000,
    deductibleKes: 4000,
    coversAdp: false,
    coversMechanical: true,
  },
  {
    code: "APP-12",
    name: "Major appliance - 12 months",
    productKind: "appliance_major",
    termMonths: 12,
    priceBps: 750,
    claimLimitKes: 150000,
    deductibleKes: 2500,
    coversAdp: false,
    coversMechanical: true,
  },
];

export type SeedPresence = {
  underwriter: boolean;
  retailer: boolean;
  plan: boolean;
};

export type SeedAction = "seed" | "skip";

/**
 * Decide whether the seed should run, skip, or refuse.
 *
 * A partial state (some tables seeded, others empty) means a previous run
 * was interrupted; blindly inserting would duplicate or orphan rows, so we
 * refuse instead of guessing.
 */
export function decideSeedAction(presence: SeedPresence): SeedAction {
  const present = [presence.underwriter, presence.retailer, presence.plan];
  if (present.every(Boolean)) return "skip";
  if (present.some(Boolean)) {
    throw new Error(
      "Seed data is partially present; refusing to continue. Clean the seeded tables or finish seeding manually.",
    );
  }
  return "seed";
}

/**
 * Attach each plan to an underwriter, round-robin, so no single
 * underwriter fronts the whole ratebook.
 *
 * Throws when there are plans but nobody to attach them to. Without the
 * guard, `index % 0` is NaN, the lookup yields `undefined`, and the seed
 * dies inside its transaction with an opaque "reading 'id'" TypeError.
 */
export function assignPlansToUnderwriters<T extends PlanSeed>(
  planSeeds: readonly T[],
  underwriterIds: readonly string[],
): Array<T & { underwriterId: string }> {
  if (planSeeds.length > 0 && underwriterIds.length === 0) {
    throw new Error("Cannot seed plans: no underwriters to attach them to");
  }
  return planSeeds.map((plan, index) => ({
    ...plan,
    underwriterId: underwriterIds[index % underwriterIds.length],
  }));
}
