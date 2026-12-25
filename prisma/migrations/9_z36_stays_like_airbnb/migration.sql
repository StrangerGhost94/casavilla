-- Short stays: prices that vary by night, a cancellation rule per home, refunds that stay open until they are paid,
-- arrival details for booked guests, and reviews from people who stayed.
ALTER TABLE "units"
  ADD COLUMN "weekend_rate" INTEGER,
  ADD COLUMN "weekly_pct" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "monthly_pct" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "cancel_policy" TEXT NOT NULL DEFAULT 'standard',
  ADD CONSTRAINT "units_stay_chk" CHECK ("weekly_pct" BETWEEN 0 AND 80 AND "monthly_pct" BETWEEN 0 AND 80
    AND ("weekend_rate" IS NULL OR "weekend_rate" > 0) AND "cancel_policy" IN ('standard', 'flexible', 'moderate', 'strict'));

CREATE TABLE "stay_rates" (
  "id" SERIAL PRIMARY KEY,
  "unit_id" INTEGER NOT NULL REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "from_day" DATE NOT NULL,
  "to_day" DATE NOT NULL,
  "price" INTEGER NOT NULL,
  "label" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stay_rates_chk" CHECK ("to_day" >= "from_day" AND "price" > 0)
);
CREATE INDEX "stay_rates_unit_id_to_day_idx" ON "stay_rates"("unit_id", "to_day");

-- Kept apart from the unit, so Wi-Fi and entry details can't reach a public page by being loaded along with it.
CREATE TABLE "stay_arrivals" (
  "unit_id" INTEGER PRIMARY KEY REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "arrival_info" TEXT NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "bookings"
  ADD COLUMN "night_prices" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN "nights_total" INTEGER,
  ADD COLUMN "discount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "cancel_policy" TEXT NOT NULL DEFAULT 'standard',
  ADD COLUMN "cancelled_at" TIMESTAMP(3),
  ADD COLUMN "refund_due" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "refund_paid_at" TIMESTAMP(3),
  ADD COLUMN "refund_ref" TEXT,
  ADD COLUMN "rating" INTEGER,
  ADD COLUMN "review" TEXT,
  ADD COLUMN "reviewed_at" TIMESTAMP(3),
  ADD COLUMN "review_hidden" BOOLEAN NOT NULL DEFAULT false;

-- Bookings made before this have one price for every night: nights_total stays empty and is nights x nightly.
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_values_chk";
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_values_chk" CHECK ("check_out" > "check_in" AND "nights" = ("check_out" - "check_in") AND "guests" >= 1 AND "nightly" >= 0 AND "cleaning_fee" >= 0
  AND "discount" >= 0 AND "total" = COALESCE("nights_total", "nightly" * "nights") - "discount" + "cleaning_fee"
  AND "refund_due" BETWEEN 0 AND "total" AND ("rating" IS NULL OR "rating" BETWEEN 1 AND 5)
  AND "status" IN ('pending','confirmed','cancelled','completed','expired','blocked'));

-- Refunds that until now were only written in the note become refunds to pay.
UPDATE "bookings" SET "refund_due" = LEAST("total", REPLACE(SUBSTRING("note" FROM 'Refund due to guest: UGX ([0-9,]+)'), ',', '')::BIGINT)::INTEGER
  WHERE "status" = 'cancelled' AND "paid_at" IS NOT NULL AND "note" ~ 'Refund due to guest: UGX [0-9]';
UPDATE "bookings" SET "status" = 'cancelled', "refund_due" = "total"
  WHERE "status" = 'expired' AND "paid_at" IS NOT NULL AND "note" LIKE 'Paid after the hold expired%';

CREATE INDEX "bookings_refund_due_idx" ON "bookings"("refund_due") WHERE "refund_due" > 0 AND "refund_paid_at" IS NULL;
