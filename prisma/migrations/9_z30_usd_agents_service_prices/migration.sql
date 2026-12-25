-- Prices in US dollars for land and property for sale. "price" stays in shillings, so lists, filters and commission work as before.
CREATE TABLE "fx_rates" ("code" TEXT NOT NULL, "ugx" DOUBLE PRECISION NOT NULL, "updated_at" TIMESTAMP(3) NOT NULL, CONSTRAINT "fx_rates_pkey" PRIMARY KEY ("code"), CONSTRAINT "fx_rates_chk" CHECK ("ugx" > 0));
-- Starting rate: open.er-api.com, 25 December 2026. Housekeeping keeps it up to date every day.
INSERT INTO "fx_rates" ("code", "ugx", "updated_at") VALUES ('USD', 4277, '2026-12-25 00:02:31');
ALTER TABLE "sale_listings" ADD COLUMN "usd_price" DOUBLE PRECISION, ADD COLUMN "sold_usd" DOUBLE PRECISION, ADD COLUMN "held" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sale_listings" ADD CONSTRAINT "sale_listings_usd_chk" CHECK (("usd_price" IS NULL OR "usd_price" > 0) AND ("sold_usd" IS NULL OR "sold_usd" > 0));
-- Agents publish their own listings now; anything the office sent back still needs the office.
UPDATE "sale_listings" SET "held" = true WHERE "status" = 'rejected';
INSERT INTO "notifications" ("user_id", "message", "link", "key")
  SELECT l."owner_id", 'You can now publish your own listings: "' || l."title" || '" goes live as soon as it has photos and the owner''s authority to sell.', '/agent/sale/' || l."id", 'agent-publish:' || l."id"
  FROM "sale_listings" l JOIN "users" u ON u."id" = l."owner_id" WHERE l."status" = 'pending' AND u."role" = 'agent' AND u."status" = 'active' ON CONFLICT DO NOTHING;

-- Fixed prices for each kind of service, booked visits, and following a job from booking to finished.
ALTER TABLE "services" ADD COLUMN "pricing" JSONB;
ALTER TABLE "jobs" ADD COLUMN "price_detail" JSONB, ADD COLUMN "tasks" JSONB, ADD COLUMN "scheduled_for" TIMESTAMP(3), ADD COLUMN "slot" TEXT,
  ADD COLUMN "repeat" TEXT, ADD COLUMN "repeat_of_id" INTEGER, ADD COLUMN "accepted_at" TIMESTAMP(3), ADD COLUMN "on_way_at" TIMESTAMP(3),
  ADD COLUMN "eta_minutes" INTEGER, ADD COLUMN "arrived_at" TIMESTAMP(3), ADD COLUMN "started_at" TIMESTAMP(3);
CREATE UNIQUE INDEX "jobs_repeat_of_id_key" ON "jobs"("repeat_of_id");
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_repeat_of_id_fkey" FOREIGN KEY ("repeat_of_id") REFERENCES "jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_visit_chk" CHECK (("repeat" IS NULL OR "repeat" IN ('weekly', 'biweekly', 'monthly', 'quarterly')) AND ("slot" IS NULL OR "slot" IN ('morning', 'afternoon', 'evening')) AND ("eta_minutes" IS NULL OR "eta_minutes" BETWEEN 1 AND 600));
