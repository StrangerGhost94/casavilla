import Link from "next/link";
import { LoginForm } from "@/components/AuthForms";
import { Logo } from "@/components/ui";
import { redirect } from "next/navigation";
import { getUser, homeFor } from "@/lib/auth";
import { IDLE_MINUTES } from "@/lib/idle-minutes";
import { cookies } from "next/headers";
import { CONNECT_COOKIE, GOOGLE_ERRORS, googleOn, LAST_COOKIE, readPerson } from "@/lib/google";
import { afterSignIn } from "@/lib/open-notification";

// A tiny blurred copy of the photo, inside the page itself, so the real one doesn't pop in over plain green.
const BLUR = "data:image/webp;base64,UklGRugAAABXRUJQVlA4INwAAADwBgCdASoUACQAPu1qrFCppaQiqqgBMB2JaACdMsW4Sn/APdjKG7Tdk80kMU7WvnyLNrA7qJLh7pZJDq7wt6wAAP7svp6u5hjcCIyT4S9k26DjvDb/WpP3jWCxiF587foDgLZWoi6QMrpOtBtw89s2gbjYKqLVua1oj8ZOwrVuHhokmNaZa2PiWde6TYwZidltpzK6etCFkotyPJfMyyCON3EElk9RXW58a2cGwA03gqKccz4/qRIzT3OuQqcRYZmt0OyDcwGBQZC5ZH5T50tbymtNVswnIjBtYAAA";

export const metadata = { title: "Sign in", robots: { index: false, follow: true } };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; google?: string; idle?: string; reset?: string }> }) {
  const { next, google, idle, reset } = await searchParams;
  // Already signed in (e.g. the installed app kept them signed in): go where they were heading.
  const me = await getUser();
  if (me) redirect((await afterSignIn(next, me.id)) || homeFor(me.role));
  const jar = await cookies();
  // Google confirmed who they are, but the account with that email still has to be proved theirs (see matchGoogle).
  const connect = google === "connect" ? await readPerson(jar.get(CONNECT_COOKIE)?.value, "connect") : null;
  return (
    <main className="md:py-12">
      <div className="group mx-auto max-w-md overflow-hidden md:rounded-3xl md:bg-white md:shadow-float">
        {/* A fixed height, not a share of the screen: iPhone Safari measures the screen twice while opening, so the form jumped up.
            Tall while there are only buttons, so they sit within reach of a thumb; short once the email form opens, so the
            password box stays above the keyboard, or tapping it moves the whole page. */}
        <div style={{ backgroundImage: `url(${BLUR})` }} className="relative flex h-[calc(21rem+env(safe-area-inset-top))] items-center justify-center overflow-hidden bg-brand-900 bg-cover bg-[position:50%_62%] max-md:[@media(min-height:720px)]:h-[calc(27rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] group-has-[[data-email]]:!h-[calc(13rem+env(safe-area-inset-top))] md:h-64 md:group-has-[[data-email]]:!h-64">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/launch-1200.webp" srcSet="/launch-720.webp 720w, /launch-1200.webp 941w" sizes="(max-width: 768px) 400px, 100vw" fetchPriority="high" alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover object-[50%_62%]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/25" />
          <Logo tile size="md" className="relative -mt-8 shadow-float [&_img]:h-14" />
          <Link href="/" className="absolute right-4 top-[calc(env(safe-area-inset-top)+0.9rem)] rounded-full bg-black/30 px-3.5 py-1.5 text-sm font-semibold text-white backdrop-blur">Skip</Link>
        </div>
        <div className="relative -mt-8 rounded-t-[2rem] bg-cream px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-8 md:bg-white md:px-8">
          <h1 className="mb-5 text-[1.6rem] font-bold text-brand-950">Sign in</h1>
          <LoginForm notice={idle ? `You were signed out because the app wasn't used for ${IDLE_MINUTES} minutes. Sign in to carry on.` : reset ? "Your password is changed. Sign in with the new one." : undefined} next={next} google={googleOn()} problem={google && Object.hasOwn(GOOGLE_ERRORS, google) ? GOOGLE_ERRORS[google === "connect" && !connect ? "failed" : google] : undefined} connectEmail={connect?.email} last={jar.get(LAST_COOKIE)?.value} />
        </div>
      </div>
    </main>
  );
}
