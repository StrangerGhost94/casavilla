-- The sign-in trail. Kept apart from audit_logs, which can never be deleted: this holds network addresses, so it is
-- cleared after a year and goes with the account when someone deletes theirs.
CREATE TABLE "sign_ins" (
  "id" SERIAL PRIMARY KEY,
  "user_id" INTEGER REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "event" TEXT NOT NULL,
  "method" TEXT,
  "tried" TEXT,
  "device" TEXT,
  "ip" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sign_ins_event_chk" CHECK ("event" IN ('in', 'out', 'wrong_password', 'wrong_code', 'locked', 'refused'))
);
CREATE INDEX "sign_ins_created_at_idx" ON "sign_ins"("created_at");
CREATE INDEX "sign_ins_user_id_created_at_idx" ON "sign_ins"("user_id", "created_at");
-- The one sign-in already known for each person: their last.
INSERT INTO "sign_ins" ("user_id", "event", "method", "created_at")
  SELECT "id", 'in', 'before', "last_login_at" FROM "users" WHERE "last_login_at" > now() - interval '1 year';
