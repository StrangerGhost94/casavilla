-- An authenticator app (Google Authenticator and the like) on an office account. Optional.
CREATE TABLE "authenticators" (
  "user_id" INTEGER PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "secret" TEXT NOT NULL,
  "on_at" TIMESTAMP(3),
  "last_step" INTEGER NOT NULL DEFAULT 0,
  "backup" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
