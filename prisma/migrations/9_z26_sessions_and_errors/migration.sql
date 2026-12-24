-- Lets a password change (or "sign out other devices") end sessions that were started earlier.
ALTER TABLE "users" ADD COLUMN "sessions_valid_from" TIMESTAMP(3);

-- Server errors, grouped, for System health.
CREATE TABLE "app_errors" (
  "key" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "code" TEXT,
  "count" INTEGER NOT NULL DEFAULT 1,
  "first_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "app_errors_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "app_errors_last_at_idx" ON "app_errors"("last_at");
