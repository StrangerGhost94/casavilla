-- "Continue with Google": Google's permanent id for the person (their email can change, this can't).
ALTER TABLE "users" ADD COLUMN "google_id" TEXT;
CREATE UNIQUE INDEX "users_google_id_key" ON "users"("google_id");
