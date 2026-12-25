import { SeenHome } from "@/components/RecentHomes";
import { OFFICE } from "@/lib/social";
import type { Metadata } from "next";
import { abs, areaHref, areaOf, breadcrumbLd, idFrom, listingLd, stayHref } from "@/lib/seo";
import { JsonLd } from "@/components/JsonLd";
import { fileUrl } from "@/lib/file-url";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bath, BadgeCheck, BedDouble, LogIn, LogOut, MapPin, Moon, Users, type LucideIcon } from "lucide-react";
import { db } from "@/db";
import { getUser } from "@/lib/auth";
import { kampalaToday, ugx } from "@/lib/format";
import { crumbText, trailFor } from "@/lib/geo";
import { MoreInArea } from "@/components/AreaLinks";
import { AroundHere } from "@/components/AroundHere";
import { bookedNights, ratingsOf, specialsOf } from "@/lib/stays";
import { addDays, policyOf, ROUGH_METRES, roughSpot } from "@/lib/stay-price";
import { StarRow } from "@/components/StarInput";
import { Stars } from "@/components/Stars";
import { stayKey } from "@/lib/unit-kind";
import { ListingPhotos } from "@/components/Gallery";
import { VideoTour } from "@/components/VideoTour";
import { ActionBar, Checklist, FactTiles, LocationCard, PhotoButtons, shareLink } from "@/components/ListingParts";
import { StayBooker } from "@/components/StayBooker";
import { StayCalendar } from "@/components/StayCalendar";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const u = await db.unit.findUnique({ where: { id: idFrom((await params).id) }, include: { property: true } });
  if (!u) notFound();
  if (u.mode !== "short" || !u.nightlyRate) return {};
  const p = u.property, area = areaOf(p.location);
  const title = `${p.name} · ${u.label} — short stay in ${area} from ${ugx(u.nightlyRate)} a night`;
  const description = `Furnished ${u.bedrooms ? `${u.bedrooms}-bedroom` : "studio"} short stay in ${p.location}, sleeps ${u.maxGuests}. ${ugx(u.nightlyRate)} per night${u.amenities.length ? `; ${u.amenities.slice(0, 4).join(", ")}` : ""}. Book online and pay with Mobile Money.`.slice(0, 300);
  const path = stayHref({ id: u.id, label: u.label, property: p });
  return {
    title, description, alternates: { canonical: path },
    openGraph: { title, description, url: path, images: p.photoId ? [{ url: abs(fileUrl(p.photoId, 1024)), width: 1024, alt: title }] : undefined },
    robots: u.listed && !p.archivedAt ? undefined : { index: false, follow: true },
  };
}

export default async function StayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ checkIn?: string; checkOut?: string; guests?: string }> }) {
  const u = await db.unit.findUnique({ where: { id: idFrom((await params).id) }, include: { property: { include: { landlord: { select: { name: true, status: true } } } } } });
  if (!u || u.mode !== "short" || !u.nightlyRate || u.property.landlord.status !== "active") notFound();
  const sp = await searchParams;
  const user = await getUser();
  // Places exactly like this one: worth a look when the dates you want are taken here.
  const near = await db.unit.findMany({ where: { propertyId: u.propertyId, mode: "short", listed: true, nightlyRate: u.nightlyRate, id: { not: u.id } }, orderBy: { id: "asc" } });
  const specials = await specialsOf([u.id, ...near.map((x) => x.id)]);
  const priced = <T extends { id: number }>(x: T) => ({ ...x, specials: specials.get(x.id) });
  const twins = near.filter((x) => stayKey(priced(x)) === stayKey(priced(u)));
  // Words from people who stayed here, or in a place laid out the same in this building.
  const kind = { propertyId: u.propertyId, mode: "short", bedrooms: u.bedrooms, bathrooms: u.bathrooms, selfContained: u.selfContained, furnished: u.furnished };
  const [stars, reviews] = await Promise.all([
    ratingsOf([u]).then((m) => m.get(u.id)!),
    db.booking.findMany({ where: { rating: { not: null }, unit: kind }, orderBy: { reviewedAt: "desc" }, take: 12, select: { id: true, rating: true, review: true, reviewHidden: true, checkIn: true, guest: { select: { name: true, status: true } } } }),
  ]);
  const dates = new URLSearchParams(Object.entries({ checkIn: sp.checkIn, checkOut: sp.checkOut, guests: sp.guests }).filter(([, v]) => v) as [string, string][]).toString();
  const today = kampalaToday();
  const booked = await bookedNights(u.id, today, addDays(today, 370));
  const trail = await trailFor(u.property.locationId);
  const p = u.property;
  const area = [...trail].reverse().find((c) => ["subcounty", "county", "district"].includes(c.level));
  const share = shareLink(`${p.name} · ${u.label}, ${p.location}: ${ugx(u.nightlyRate)} a night`, `/stays/${u.id}`);
  const facts: [LucideIcon, string, string][] = [
    [Users, String(u.maxGuests), "Guests max"],
    [BedDouble, u.bedrooms ? String(u.bedrooms) : "Studio", u.bedrooms === 1 ? "Bedroom" : u.bedrooms ? "Bedrooms" : "Layout"],
    [Bath, String(u.bathrooms), u.bathrooms === 1 ? "Bathroom" : "Bathrooms"],
    [Moon, String(u.minNights), u.minNights === 1 ? "Night min" : "Nights min"],
    [LogIn, u.checkInFrom, "Check-in from"],
    [LogOut, u.checkOutBy, "Check-out by"],
  ];
  const amenities = [u.selfContained ? "Self-contained" : null, u.furnished ? "Furnished" : null, u.sizeSqm ? `${u.sizeSqm} m²` : null, ...u.amenities].filter(Boolean) as string[];
  // The host or CasaVilla staff manage the place; they don't book it.
  const manages = !!user && (user.id === p.landlordId || user.role === "manager");
  const manageHref = user ? (user.role === "manager" ? "/manager/stays" : "/landlord") : "";
  return (
    <main className="mx-auto max-w-6xl md:px-4 md:pt-6">
      <SeenHome k={`stay-${u.id}`} />
      <JsonLd data={[
        listingLd({ path: stayHref({ id: u.id, label: u.label, property: p }), name: `${p.name} · ${u.label}`, description: p.description, image: p.photoId ? fileUrl(p.photoId, 1024) : null,
          type: "Accommodation", price: u.nightlyRate, per: "DAY", rooms: u.bedrooms, bathrooms: u.bathrooms, sizeSqm: u.sizeSqm, address: p.location, amenities: u.amenities }),
        breadcrumbLd([["Home", "/"], ["Short stays", "/stays"], [areaOf(p.location), areaHref("short-stays", areaOf(p.location))], [`${p.name} · ${u.label}`, stayHref({ id: u.id, label: u.label, property: p })]]),
      ]} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <ListingPhotos propertyId={p.id} unitId={u.id} coverId={p.photoId} alt={p.name} overlay={<PhotoButtons back="/stays" backLabel="Back to stays" share={share} video={!!p.videoUrl} save={{ kind: "stay", id: u.id }} />} />
          <div className="relative -mt-6 rounded-t-3xl bg-cream px-4 pt-5 md:mt-0 md:bg-transparent md:px-0">
            <div className="flex flex-wrap gap-1.5">
              <span className="pill bg-gold-400 uppercase tracking-wide text-brand-950">Short stay</span>
              {p.verifiedAt && <span className="pill bg-brand-50 text-brand-700"><BadgeCheck className="h-3.5 w-3.5" /> Verified</span>}
            </div>
            <h1 className="mt-3 text-2xl font-bold text-brand-950 md:text-3xl">{p.name} · {u.label}</h1>
            {stars.rating ? <a href="#reviews" className="mt-1 inline-block"><Stars rating={stars.rating} count={stars.reviews} /></a> : null}
            <div className="mt-1 flex items-center gap-1 text-sm text-stone-500"><MapPin className="h-4 w-4 shrink-0" /> {p.location}</div>
            {trail.length > 1 && <div className="mt-1 text-xs text-brand-800">{crumbText(trail, true)}</div>}
            <div className="mt-3 text-2xl font-bold text-brand-900 lg:hidden">{ugx(u.nightlyRate)} <span className="text-sm font-normal text-stone-500">/ night</span>{u.cleaningFee > 0 && <span className="block text-xs font-normal text-stone-500">+ {ugx(u.cleaningFee)} cleaning, once per stay</span>}</div>

            <FactTiles facts={facts} />
            {p.videoUrl && <VideoTour url={p.videoUrl} title={`${p.name} · ${u.label}`} />}
            <Checklist title="What this place offers" items={amenities} />
            {p.description && <section className="mt-6"><h2 className="h2">About this place</h2><p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-stone-600">{p.description}</p></section>}
            {u.houseRules && <section className="mt-6"><h2 className="h2">House rules</h2><p className="mt-2 whitespace-pre-line break-words rounded-2xl border border-stone-200/70 bg-white p-4 text-sm text-stone-600">{u.houseRules}</p></section>}
            <section className="mt-6"><h2 className="h2">If you cancel</h2><p className="mt-2 text-sm text-stone-600">{policyOf(u.cancelPolicy).text} The cleaning fee is always given back. If CasaVilla cancels, you get everything back.</p></section>
            {manages && <section className="mt-6"><h2 className="h2">Availability</h2><p className="text-xs text-stone-500">Crossed-out nights are already booked.</p><div className="mt-2"><StayCalendar booked={booked} today={today} /></div></section>}
            <section>
              {twins.length > 0 && <div className="mt-3 rounded-2xl border border-stone-200/70 bg-white p-4"><p className="text-sm text-stone-600"><b className="text-brand-950">Nights taken?</b> {twins.length === 1 ? "There is another place" : `There are ${twins.length} more places`} exactly like this here, at the same price.</p>
                <div className="mt-2.5 flex flex-wrap gap-2">{twins.map((t) => <Link key={t.id} href={`/stays/${t.id}${dates ? `?${dates}` : ""}`} className="chip py-2">{t.label}</Link>)}</div></div>}
            </section>
            {reviews.length > 0 && (
              <section id="reviews" className="mt-6 scroll-mt-20">
                <h2 className="h2 flex items-center gap-2">Reviews <Stars rating={stars.rating} count={stars.reviews} /></h2>
                <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {reviews.map((r) => (
                    <figure key={r.id} className="card p-4">
                      <StarRow n={r.rating!} />
                      {r.review && !r.reviewHidden && <blockquote className="mt-2 break-words text-sm text-stone-700">{r.review}</blockquote>}
                      <figcaption className="mt-2 text-xs text-stone-500">{r.guest.name === "Deleted user" ? "Guest" : r.guest.name.split(" ")[0]} · stayed {r.checkIn.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</figcaption>
                    </figure>
                  ))}
                </div>
              </section>
            )}
            <LocationCard address={p.location} {...(p.lat != null && p.lng != null ? roughSpot(p.lat, p.lng) : {})} rough={ROUGH_METRES} />
            <AroundHere area={area} skip="stays" />
            <MoreInArea location={p.location} />
          </div>
        </div>
        <aside id="book" className="min-w-0 scroll-mt-20 px-4 pb-24 md:px-0 lg:pb-6">
          <div className="card lg:sticky lg:top-24">
            <div className="mb-4">
              <div className="text-2xl font-bold text-brand-950">{ugx(u.nightlyRate)} <span className="text-sm font-normal text-stone-500">/ night</span></div>
              <div className="mt-0.5 text-xs text-stone-500">{u.weekendRate ? `${ugx(u.weekendRate)} Friday and Saturday · ` : ""}{u.cleaningFee > 0 ? `+ ${ugx(u.cleaningFee)} cleaning · ` : ""}Paid with MTN or Airtel MoMo</div>
              {(u.weeklyPct > 0 || u.monthlyPct > 0) && <div className="mt-1 text-xs font-medium text-brand-700">{[u.weeklyPct && `${u.weeklyPct}% off 7 nights or more`, u.monthlyPct > u.weeklyPct && `${u.monthlyPct}% off 28 or more`].filter(Boolean).join(" · ")}</div>}
            </div>
            {manages ? (
              <div className="space-y-2">
                <Link href={manageHref} className="btn-primary btn-lg w-full">{user?.role === "manager" ? "Manage bookings & dates" : "See it in your dashboard"}</Link>
                <p className="text-center text-xs text-stone-500">This is how guests see your place.</p>
              </div>
            ) : (
              <StayBooker unitId={u.id} rates={{ nightlyRate: u.nightlyRate, weekendRate: u.weekendRate, weeklyPct: u.weeklyPct, monthlyPct: u.monthlyPct, cleaningFee: u.cleaningFee, specials: specials.get(u.id) }} cancelPolicy={u.cancelPolicy} minNights={u.minNights} maxGuests={u.maxGuests} booked={[...booked]} today={today} phone={user?.phone ?? null}
                initial={{ checkIn: sp.checkIn, checkOut: sp.checkOut, guests: Number(sp.guests) || 1 }} />
            )}
            <p className="mt-3 border-t border-stone-100 pt-3 text-[12px] text-stone-500">Managed by {OFFICE.name}</p>
          </div>
        </aside>
      </div>
      <ActionBar price={ugx(u.nightlyRate)} per="/ night" sub={`${p.name} · ${u.label}`}>
        {manages ? <Link href={manageHref} className="btn-primary btn-sm">Manage</Link> : <a href="#book" className="btn-primary btn-sm">Choose dates</a>}
      </ActionBar>
    </main>
  );
}
