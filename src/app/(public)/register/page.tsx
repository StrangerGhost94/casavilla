import { RegisterForm } from "@/components/AuthForms";
import { messagingConfigured } from "@/lib/messaging";
import { LogoMark } from "@/components/ui";
import { BackButton } from "@/components/client";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { googleOn, NEW_COOKIE, readPerson } from "@/lib/google";
import { afterSignIn } from "@/lib/open-notification";
import { getUser, homeFor } from "@/lib/auth";

export const metadata = { title: "Create a free account", alternates: { canonical: "/register" } };

export default async function Register({ searchParams }: { searchParams: Promise<{ role?: string; next?: string; code?: string; google?: string }> }) {
  const { role, next, code, google } = await searchParams;
  // Signed in already: a new account isn't what they need. Tenants given a landlord code connect from My home.
  const me = await getUser();
  if (me) redirect(code && me.role === "tenant" ? "/tenant" : (await afterSignIn(next, me.id)) || homeFor(me.role));
  // Back from Google with a new email: only the role, name and phone are left to fill in.
  const person = google ? await readPerson((await cookies()).get(NEW_COOKIE)?.value) : null;
  return (
    <main className="mx-auto max-w-md px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] md:mt-10 md:rounded-3xl md:bg-white md:px-8 md:pt-6 md:shadow-float">
      <div className="flex items-center justify-between">
        <BackButton href="/" className="-ml-2 text-brand-900 hover:bg-stone-100" />
        <LogoMark className="h-6" />
        <Link href="/" className="rounded-full px-3 py-1.5 text-sm font-semibold text-stone-500 hover:bg-stone-100">Skip</Link>
      </div>
      <h1 className="mt-4 text-[1.6rem] font-bold leading-tight text-brand-950">{person ? "Almost done" : "Create your account"}</h1>
      <p className="muted mb-5 mt-1">{!person ? "Choose how you'll use CasaVilla, then sign up." : role ? "Just a few details left." : `No CasaVilla account uses ${person.email} yet. Choose how you'll use CasaVilla to make one.`}</p>
      <RegisterForm google={googleOn()} person={person ? { name: person.name, email: person.email } : undefined} role={code ? role || "tenant" : role} next={next} messaging={messagingConfigured()} landlordCode={code?.replace(/[^A-Za-z0-9-]/g, "").slice(0, 12)} />
    </main>
  );
}
