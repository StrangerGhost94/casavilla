import "server-only";
import { db, type User } from "@/db";
import { emailKey } from "./email-key";

/** The account that uses this mailbox, however the address was typed. The exact address first. */
export async function userByEmail(email: string): Promise<User | null> {
  const exact = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (exact) return exact;
  const [row] = await db.$queryRaw<{ id: number }[]>`SELECT "id" FROM "users" WHERE "email_key"("email") = ${emailKey(email)} ORDER BY "id" LIMIT 1`;
  return row ? db.user.findUnique({ where: { id: row.id } }) : null;
}
