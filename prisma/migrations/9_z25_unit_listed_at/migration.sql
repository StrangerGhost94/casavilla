-- When each home last went on the market (listed and vacant), so a home that comes back after a tenant leaves
-- counts as new: it tops "Newest", gets the "New" tag and reaches people's search alerts.
ALTER TABLE "units" ADD COLUMN "listed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "units" SET "listed_at" = "created_at";
CREATE INDEX "units_listed_at_idx" ON "units"("listed_at");

-- Search alerts remember the time they last looked, not only the highest id.
ALTER TABLE "search_alerts" ADD COLUMN "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Set by the database on every path (new unit, office ticks "listed", relisted at move-out, agent verified…).
CREATE OR REPLACE FUNCTION units_mark_listed() RETURNS trigger AS $$
BEGIN
  IF NEW.listed AND NEW.status = 'vacant' AND NOT (OLD.listed AND OLD.status = 'vacant') THEN
    NEW.listed_at := CURRENT_TIMESTAMP;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER units_mark_listed BEFORE UPDATE ON "units" FOR EACH ROW EXECUTE FUNCTION units_mark_listed();
