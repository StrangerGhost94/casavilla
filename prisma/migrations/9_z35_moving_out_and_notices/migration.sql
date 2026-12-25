-- A tenant's notice that they are moving out: the date, when they said so, and when the office confirmed it.
ALTER TABLE "leases" ADD COLUMN "leaving_on" DATE;
ALTER TABLE "leases" ADD COLUMN "leaving_asked_at" TIMESTAMP(3);
ALTER TABLE "leases" ADD COLUMN "leaving_ok_at" TIMESTAMP(3);
ALTER TABLE "leases" ADD COLUMN "leaving_shown" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "leases_leaving_on_idx" ON "leases"("leaving_on");

-- One message from the office to every tenant in a building.
CREATE TABLE "building_notices" (
  "id" SERIAL PRIMARY KEY,
  "property_id" INTEGER NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "message" TEXT NOT NULL,
  "sent_by" INTEGER REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "people" INTEGER NOT NULL DEFAULT 0,
  "emailed" INTEGER NOT NULL DEFAULT 0,
  "form_key" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "building_notices_form_key_key" ON "building_notices"("form_key");
CREATE INDEX "building_notices_property_id_created_at_idx" ON "building_notices"("property_id", "created_at");
CREATE INDEX "building_notices_created_at_idx" ON "building_notices"("created_at");
