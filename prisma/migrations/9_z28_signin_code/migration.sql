-- Codes emailed to office accounts when they sign in.
ALTER TABLE "phone_codes" DROP CONSTRAINT "phone_codes_chk";
ALTER TABLE "phone_codes" ADD CONSTRAINT "phone_codes_chk" CHECK ("purpose" IN ('signup', 'reset', 'signin') AND "attempts" >= 0);
