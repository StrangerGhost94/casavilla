/**
 * What makes two emails the same mailbox: capitals never matter, and Gmail ignores dots (and googlemail.com is Gmail).
 * The database keeps the same rule, so one mailbox can't have two accounts: email_key() in migration 9_z31.
 */
export function emailKey(email: string): string {
  const e = email.trim().toLowerCase();
  const m = /^([^@]+)@(gmail|googlemail)\.com$/.exec(e);
  return m ? `${m[1].replaceAll(".", "")}@gmail.com` : e;
}
