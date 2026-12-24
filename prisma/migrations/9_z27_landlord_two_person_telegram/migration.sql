-- When a landlord was first approved. A landlord without it needs two super admins, even if they were suspended first.
ALTER TABLE "users" ADD COLUMN "approved_at" TIMESTAMP(3);

-- Landlords who are already active keep working; suspended ones count as approved only if the audit trail shows it.
UPDATE "users" u SET "approved_at" = COALESCE(
  (SELECT MIN(a."created_at") FROM "audit_logs" a WHERE a."entity" = 'user' AND a."entity_id" = u."id" AND a."action" = 'user.active'),
  CASE WHEN u."status" = 'active' THEN u."created_at" END)
WHERE u."role" = 'landlord' AND u."status" <> 'pending';

-- A super admin's own Telegram, for important alerts.
CREATE TABLE "telegram_links" (
  "user_id" INTEGER NOT NULL,
  "chat_id" TEXT,
  "code_hash" TEXT,
  "code_expires" TIMESTAMP(3),
  "connected_at" TIMESTAMP(3),
  CONSTRAINT "telegram_links_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "telegram_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "telegram_links_chat_id_key" ON "telegram_links"("chat_id");
CREATE UNIQUE INDEX "telegram_links_code_hash_key" ON "telegram_links"("code_hash");
