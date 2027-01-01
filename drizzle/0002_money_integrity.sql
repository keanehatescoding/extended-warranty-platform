CREATE UNIQUE INDEX "payouts_channel_external_ref_idx" ON "payouts" USING btree ("channel","external_ref") WHERE "payouts"."external_ref" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_claim_live_idx" ON "payouts" USING btree ("claim_id") WHERE "payouts"."status" <> 'failed';--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_amounts_check" CHECK ("claims"."deductible_kes" >= 0 and "claims"."assessed_kes" >= 0 and "claims"."payout_kes" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_payout_within_assessed_check" CHECK ("claims"."payout_kes" is null or ("claims"."assessed_kes" is not null and "claims"."payout_kes" <= "claims"."assessed_kes")) NOT VALID;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_amount_check" CHECK ("payouts"."amount_kes" > 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_term_months_check" CHECK ("plans"."term_months" > 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_price_bps_check" CHECK ("plans"."price_bps" > 0 and "plans"."price_bps" <= 10000) NOT VALID;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_claim_limit_check" CHECK ("plans"."claim_limit_kes" > 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_deductible_check" CHECK ("plans"."deductible_kes" >= 0 and "plans"."deductible_kes" < "plans"."claim_limit_kes") NOT VALID;--> statement-breakpoint
ALTER TABLE "policies" ADD CONSTRAINT "policies_retail_price_check" CHECK ("policies"."retail_price_kes" > 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "policies" ADD CONSTRAINT "policies_premium_check" CHECK ("policies"."premium_kes" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "policies" ADD CONSTRAINT "policies_cover_window_check" CHECK ("policies"."starts_on" >= "policies"."purchased_on" and "policies"."expires_on" > "policies"."starts_on") NOT VALID;--> statement-breakpoint
ALTER TABLE "repair_jobs" ADD CONSTRAINT "repair_jobs_cost_check" CHECK ("repair_jobs"."cost_kes" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "retailers" ADD CONSTRAINT "retailers_revenue_share_bps_check" CHECK ("retailers"."revenue_share_bps" between 0 and 10000) NOT VALID;--> statement-breakpoint
ALTER TABLE "underwriters" ADD CONSTRAINT "underwriters_commission_bps_check" CHECK ("underwriters"."commission_bps" between 0 and 10000) NOT VALID;