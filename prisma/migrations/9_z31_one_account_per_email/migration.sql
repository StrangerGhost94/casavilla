-- One account per mailbox. Capitals never matter, and Gmail ignores dots: jane.doe@gmail.com, JaneDoe@gmail.com and
-- janedoe@googlemail.com all reach the same person. The same rule in the app: src/lib/email-key.ts.
CREATE FUNCTION "email_key"("e" TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN lower(btrim(e)) ~ '^[^@]+@(gmail|googlemail)\.com$'
    THEN replace(split_part(lower(btrim(e)), '@', 1), '.', '') || '@gmail.com'
    ELSE lower(btrim(e)) END
$$;

-- Accounts that already share a mailbox can't be merged by a script (each has its own leases and payments), and must not
-- stop the update: the super admins are told which ones, and the rule is still kept by the app for everyone new.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "users" WHERE "email" IS NOT NULL GROUP BY "email_key"("email") HAVING count(*) > 1) THEN
    CREATE INDEX "users_email_key_same" ON "users" ("email_key"("email"));
    INSERT INTO "notifications" ("user_id", "message", "link", "key")
      SELECT m."id", 'Two accounts use the same mailbox: ' || d."names" || '. Close the one that is not used.', '/manager/people/' || d."first", 'same-mailbox:' || d."first"
      FROM (SELECT min("id") AS "first", string_agg("name" || ' (' || "role" || ')', ' and ' ORDER BY "id") AS "names" FROM "users" WHERE "email" IS NOT NULL GROUP BY "email_key"("email") HAVING count(*) > 1) d
      CROSS JOIN "users" m WHERE m."role" = 'manager' AND m."super_admin" AND m."status" = 'active' ON CONFLICT DO NOTHING;
  ELSE
    CREATE UNIQUE INDEX "users_email_key_same" ON "users" ("email_key"("email"));
  END IF;
END $$;
