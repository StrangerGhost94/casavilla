import "server-only";
import { createHash, randomBytes } from "crypto";
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTVerifyGetKey } from "jose";
import { SITE } from "./seo";
import { authSecret } from "./session";

/**
 * "Continue with Google". On once GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set in Railway; until then no button
 * is shown. Google only tells us the person's name and email address.
 */
export const googleOn = () => !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;

/** Must match the address registered in Google Cloud exactly. */
export const googleReturnUrl = () => `${SITE}/api/auth/google/callback`;

/** Holds the check for one trip to Google and back. */
export const TRIP_COOKIE = "cv_google_trip";
/** Holds the confirmed Google name and email while a new person fills in the rest of the sign-up form. */
export const NEW_COOKIE = "cv_google_new";
/** Holds the confirmed Google account while its owner proves the CasaVilla account with the same email is theirs. */
export const CONNECT_COOKIE = "cv_google_connect";
/** How this device signed in last ("google" or "email"), for the "Last used" mark. */
export const LAST_COOKIE = "cv_last_signin";
export const lastCookie = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 } as const;

const key = () => new TextEncoder().encode(authSecret());
/** `use` keeps one kind of cookie from being accepted as another (or as a session). */
const seal = (use: string, data: Record<string, string>, minutes: number) =>
  new SignJWT(data).setProtectedHeader({ alg: "HS256" }).setAudience(`google-${use}`).setIssuedAt().setExpirationTime(`${minutes}m`).sign(key());
async function open(use: string, token?: string): Promise<Record<string, unknown> | null> {
  if (!token) return null;
  try { return (await jwtVerify(token, key(), { algorithms: ["HS256"], audience: `google-${use}` })).payload; } catch { return null; }
}

/** What someone chose on the sign-up form before leaving for Google: who they are, and their landlord's code if they came with one. */
export type SignupChoice = { role: string; code: string };
export const signupChoice = (role?: string | null, code?: string | null): SignupChoice => ({
  role: ["tenant", "landlord", "provider", "agent"].includes(role ?? "") ? role! : "", code: (code ?? "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 12),
});

/** `app` is "1" when it started inside the installed app (see lib/google-back.ts). `account` is set when someone signed in connects Google from their profile: the account it's for. */
export type Trip = { state: string; nonce: string; verifier: string; next: string; account: string; app: string } & SignupChoice;
export async function startTrip(next: string, choice: SignupChoice = { role: "", code: "" }, account = "", app = false): Promise<{ url: string; cookie: string }> {
  const rnd = () => randomBytes(32).toString("base64url");
  const trip: Trip = { state: rnd(), nonce: rnd(), verifier: rnd(), next, account, app: app ? "1" : "", ...choice };
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: googleReturnUrl(), response_type: "code", scope: "openid email profile",
    state: trip.state, nonce: trip.nonce, code_challenge: createHash("sha256").update(trip.verifier).digest("base64url"), code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, cookie: await seal("trip", trip, 10) };
}
export async function readTrip(token?: string): Promise<Trip | null> {
  const p = await open("trip", token);
  return p ? { state: String(p.state), nonce: String(p.nonce), verifier: String(p.verifier), next: String(p.next ?? ""), account: String(p.account ?? ""), app: String(p.app ?? ""), ...signupChoice(String(p.role ?? ""), String(p.code ?? "")) } : null;
}

/** `owned`: Google runs the mailbox itself, so the email is certainly theirs today (see readIdToken). */
export type GooglePerson = { sub: string; email: string; name: string; owned: boolean };
export const sealPerson = (p: GooglePerson, use: "new" | "connect" = "new") => seal(use, { gid: p.sub, email: p.email, name: p.name, owned: p.owned ? "1" : "" }, use === "new" ? 30 : 15);
export async function readPerson(token?: string, use: "new" | "connect" = "new"): Promise<GooglePerson | null> {
  const p = await open(use, token);
  return p?.gid && p.email ? { sub: String(p.gid), email: String(p.email), name: String(p.name ?? ""), owned: p.owned === "1" } : null;
}

/** Google refuses to open inside other apps' built-in browsers (error "disallowed_useragent"). */
export const insideAnotherApp = (ua: string) => /FBAN|FBAV|FB_IAB|Instagram|musical_ly|TikTok|BytedanceWebview|Snapchat|Twitter for|LinkedInApp|; wv\)/i.test(ua);

let keys: JWTVerifyGetKey | undefined;
const googleKeys = () => (keys ??= createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")));

/** Checks Google's signed answer: from Google, for this app, for this trip, and with an email Google has confirmed. */
export async function readIdToken(idToken: string, nonce: string, getKey: JWTVerifyGetKey = googleKeys()): Promise<GooglePerson> {
  const { payload: p } = await jwtVerify(idToken, getKey, {
    algorithms: ["RS256"], issuer: ["https://accounts.google.com", "accounts.google.com"], audience: process.env.GOOGLE_CLIENT_ID!, clockTolerance: 30,
  });
  if (p.nonce !== nonce) throw new Error("google: wrong nonce");
  if (!p.sub || typeof p.email !== "string" || p.email_verified !== true) throw new Error("google: no confirmed email");
  const email = p.email.trim().toLowerCase();
  // Google runs Gmail and company (Workspace) mailboxes itself. For any other address it only checked once, perhaps years
  // ago, so that isn't enough to open an existing CasaVilla account.
  return { sub: p.sub, email, name: String(p.name ?? "").trim().slice(0, 120), owned: email.endsWith("@gmail.com") || !!p.hd };
}

/** Swaps the one-time code from Google for the person's details. */
export async function finishTrip(code: string, trip: Trip) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: googleReturnUrl(), grant_type: "authorization_code", code_verifier: trip.verifier }),
  });
  const body = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok || !body.id_token) throw new Error(`google: ${res.status} ${body.error ?? "no id_token"}`);
  return readIdToken(body.id_token, trip.nonce);
}

/** What the sign-in page says when Google didn't work out. */
export const GOOGLE_ERRORS: Record<string, string> = {
  cancelled: "Google sign-in was cancelled.",
  failed: "Google sign-in didn't work this time. Try again, or use your email and password.",
  suspended: "This account is suspended. Contact CasaVilla.",
  caretaker: "Caretaker accounts are no longer used. Contact the CasaVilla office.",
  office: "Office accounts sign in with their email and password, not with Google.",
  connect: "You already have a CasaVilla account with this email. Sign in once with its password and Google will be connected, so next time it's one tap. No password? Use “Forgot password”.",
  other: "Your CasaVilla account is connected to a different Google account. Choose that one, or sign in with your password.",
  browser: "Google can't open inside this app. Open casavillaproperties.com in Chrome or Safari, or use your email or phone number here.",
};
