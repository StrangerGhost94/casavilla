-- Tenants the office adds from Excel may not have an email yet. Everyone else still needs one.
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "users" ADD CONSTRAINT "users_email_chk" CHECK ("email" IS NOT NULL OR "role" = 'tenant');
-- 'opening': a deposit already held before the tenancy came onto CasaVilla (no payment on the day it is entered).
ALTER TABLE "allocations" DROP CONSTRAINT "allocations_values_chk";
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_values_chk" CHECK ("amount" > 0 AND "source" IN ('payment', 'credit', 'deposit', 'opening'));
