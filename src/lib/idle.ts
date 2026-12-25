import { SignJWT, jwtVerify } from "jose";
import { IDLE_MINUTES } from "./idle-minutes";
import { authSecret, type SessionPayload } from "./session";

/** The page signs them out on time; the server is a little later, because the page reports use only once a minute. */
const SERVER_MINUTES = IDLE_MINUTES + 2;

/** When this device last used an office account. Apart from the session, so renewing it can never bring back a session that was just ended. */
export const SEEN_COOKIE = "cv_seen";
const key = () => new TextEncoder().encode(authSecret());
export const signSeen = (uid: number, at = Date.now()) =>
  new SignJWT({ uid }).setProtectedHeader({ alg: "HS256" }).setAudience("seen").setIssuedAt(Math.floor(at / 1000)).setExpirationTime("1d").sign(key());

/** Has this office session been left unused too long? Other accounts never are. */
export async function isIdle(s: SessionPayload & { issuedAt: number }, seen?: string, now = Date.now()): Promise<boolean> {
  if (s.role !== "manager") return false;
  let last = s.issuedAt;
  if (seen) {
    try {
      const { payload } = await jwtVerify(seen, key(), { algorithms: ["HS256"], audience: "seen" });
      if (payload.uid === s.uid) last = Math.max(last, Number(payload.iat ?? 0));
    } catch { /* out of date or not ours: go by when they signed in */ }
  }
  return now - last * 1000 > SERVER_MINUTES * 60_000;
}
