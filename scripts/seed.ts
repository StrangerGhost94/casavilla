// Demo data so every dashboard has something to show. Run: npm run seed
// Only for an empty database — it stops if the demo accounts already exist.
import bcrypt from "bcryptjs";
import { PrismaClient, type Role, type UserStatus } from "@prisma/client";

const prisma = new PrismaClient();
const PASSWORD = "casavilla123";
const day = (s: string) => new Date(`${s}T00:00:00Z`);

async function main() {
  if (await prisma.user.findUnique({ where: { email: "landlord@demo.casavilla" } })) {
    console.log("Demo data already present.");
    return;
  }
  const hash = await bcrypt.hash(PASSWORD, 10);
  const mk = (v: { name: string; email: string; role: Role; phone?: string; status?: UserStatus; approvedAt?: Date; businessName?: string; area?: string; bio?: string }) =>
    prisma.user.create({ data: { phone: "+256772000000", passwordHash: hash, status: "active", ...v } });

  const manager = await prisma.user.update({ where: { id: (await mk({ name: "CasaVilla Office", email: "manager@demo.casavilla", role: "manager", phone: "+256776593482" })).id }, data: { superAdmin: true } });
  const nakato = await mk({ name: "Grace Nakato", email: "landlord@demo.casavilla", role: "landlord", phone: "+256772410221", approvedAt: new Date() });
  const ssemwanga = await mk({ name: "Joseph Ssemwanga", email: "landlord2@demo.casavilla", role: "landlord", phone: "+256701553002", status: "pending" });
  const okello = await mk({ name: "Brian Okello", email: "tenant@demo.casavilla", role: "tenant", phone: "+256778220114" });
  const amina = await mk({ name: "Amina Nansubuga", email: "tenant2@demo.casavilla", role: "tenant", phone: "+256751887340" });
  const david = await mk({ name: "David Mugisha", email: "tenant3@demo.casavilla", role: "tenant", phone: "+256783009512" });
  const fixit = await mk({ name: "Peter Kato", businessName: "Kato FixIt Plumbing & Electrical", email: "provider@demo.casavilla", role: "provider", phone: "+256774556677", area: "Rubaga, Mengo, Ndeeba", bio: "10 years fixing leaks, blocked drains, wiring and water heaters across Kampala. Same-day call-outs." });
  const sparkle = await mk({ name: "Rehema Akello", businessName: "Sparkle Clean UG", email: "provider2@demo.casavilla", role: "provider", phone: "+256705112233", area: "Greater Kampala", bio: "Move-in / move-out deep cleans, office cleaning and fumigation." });
  await mk({ name: "Moses Wasswa", businessName: "Wasswa Carpentry Works", email: "provider3@demo.casavilla", role: "provider", phone: "+256759441100", area: "Nateete", status: "pending" });

  const court = await prisma.property.create({ data: { landlordId: nakato.id, name: "Rubaga Court", type: "Apartments", location: "Rubaga Road, Kampala", verifiedAt: new Date(), description: "Secure gated apartments 5 minutes from Rubaga Cathedral. NWSC water with reserve tank, Yaka power per unit, parking and 24-hour askari." } });
  const rows = await prisma.property.create({ data: { landlordId: nakato.id, name: "Mengo Rentals", type: "Rentals (row houses)", location: "Mengo, Kampala", description: "Self-contained double rooms near Mengo Hospital. Tiled floors, shared compound." } });
  // Locations come from the imported Uganda dataset (run scripts/import-locations.mjs first). Rubaga Court and Mengo Rentals
  // are left with only their old text address, to exercise the "confirm suggested location" flow.
  const place = (name: string, level: string) => prisma.location.findFirst({ where: { name, level }, select: { id: true } });
  const kira = await place("Kira Division", "subcounty");
  await prisma.property.create({ data: { landlordId: ssemwanga.id, name: "Kira Heights", type: "Standalone house", location: "Kira, Wakiso", locationId: kira?.id, description: "3-bedroom standalone with garden." } });
  const kampala = await place("Kampala", "district");
  const rubN = await place("Rubaga Division North", "county"), rubS = await place("Rubaga Division South", "county");
  const areas = [[fixit.id, rubN], [fixit.id, rubS], [sparkle.id, kampala]] as const;
  for (const [providerId, loc] of areas) if (loc) await prisma.providerArea.create({ data: { providerId, locationId: loc.id } });
  // A furnished studio let by the night (short stays).
  await prisma.unit.create({ data: { propertyId: court.id, label: "Studio S1", bedrooms: 1, bathrooms: 1, rent: 0, status: "vacant", listed: true, furnished: true, amenities: ["Wi-Fi", "Hot shower", "Parking", "Security / askari"], mode: "short", nightlyRate: 120_000, cleaningFee: 30_000, minNights: 2, maxGuests: 2, houseRules: "No parties. No smoking indoors. Quiet after 10pm." } });

  const unitData = [
    { propertyId: court.id, label: "Apt A1", bedrooms: 2, rent: 1_200_000, status: "occupied", listed: false },
    { propertyId: court.id, label: "Apt A2", bedrooms: 2, rent: 1_200_000, status: "occupied", listed: false },
    { propertyId: court.id, label: "Apt B1", bedrooms: 3, rent: 1_650_000 },
    { propertyId: court.id, label: "Apt B2", bedrooms: 1, rent: 850_000 },
    { propertyId: rows.id, label: "Room 1", bedrooms: 1, rent: 350_000, status: "occupied", listed: false },
    { propertyId: rows.id, label: "Room 2", bedrooms: 1, rent: 350_000 },
    { propertyId: rows.id, label: "Room 3", bedrooms: 1, rent: 350_000 },
  ];
  const u = [];
  for (const d of unitData) u.push(await prisma.unit.create({ data: d }));

  const now = new Date();
  const ym = (offset: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset, 1)).toISOString().slice(0, 7);
  const L = [
    await prisma.lease.create({ data: { unitId: u[0].id, tenantId: okello.id, landlordId: nakato.id, startDate: day(`${ym(-3)}-01`), endDate: day(`${ym(9)}-01`), rent: 1_200_000, deposit: 1_200_000, dueDay: 5 } }),
    await prisma.lease.create({ data: { unitId: u[1].id, tenantId: amina.id, landlordId: nakato.id, startDate: day(`${ym(-2)}-01`), endDate: day(`${ym(10)}-01`), rent: 1_200_000, deposit: 0, dueDay: 5 } }),
    await prisma.lease.create({ data: { unitId: u[4].id, tenantId: david.id, landlordId: nakato.id, startDate: day(`${ym(-1)}-01`), endDate: day(`${ym(11)}-01`), rent: 350_000, deposit: 350_000, dueDay: 1 } }),
  ];

  // Charges for each month of each lease up to now.
  for (const l of L) {
    const data: { leaseId: number; period: string; kind?: string; description: string; amount: number; dueDate: Date }[] = [];
    if (l.deposit) data.push({ leaseId: l.id, period: "DEPOSIT", kind: "deposit", description: "Security deposit", amount: l.deposit, dueDate: l.startDate });
    const [y, m] = l.startDate.toISOString().slice(0, 7).split("-").map(Number);
    for (let i = 0; ; i++) {
      const d = new Date(Date.UTC(y, m - 1 + i, 1));
      const p = d.toISOString().slice(0, 7);
      if (p > ym(0)) break;
      const label = d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
      data.push({ leaseId: l.id, period: p, description: `Rent — ${label}`, amount: l.rent, dueDate: day(`${p}-${String(l.dueDay).padStart(2, "0")}`) });
    }
    await prisma.charge.createMany({ data });
  }

  // Payment history: Brian is fully paid, Amina is part-paid last month, David paid only his deposit (in cash).
  const charges = await prisma.charge.findMany({ include: { lease: true }, orderBy: { id: "asc" } });
  let n = 0;
  const pay = async (c: (typeof charges)[number], amount: number, method: string, daysAgo: number) => {
    n++;
    const when = new Date(Date.now() - daysAgo * 86400000);
    const p = await prisma.payment.create({
      data: {
        chargeId: c.id, leaseId: c.leaseId, tenantId: c.lease.tenantId, amount, method, phone: method === "cash" ? null : "+256778220114",
        reference: `SEED${n}`, status: "success", paidAt: when, createdAt: when,
      },
    });
    await prisma.payment.update({ where: { id: p.id }, data: { receiptNo: `CV-${when.getFullYear()}-${String(p.id).padStart(6, "0")}` } });
    await prisma.allocation.create({ data: { paymentId: p.id, chargeId: c.id, amount, source: "payment", createdAt: when } });
    const paid = c.paid + amount;
    await prisma.charge.update({ where: { id: c.id }, data: { paid, status: paid >= c.amount ? "paid" : "partial" } });
  };
  const thisMonth = ym(0);
  for (const c of charges) {
    if (c.lease.tenantId === okello.id) await pay(c, c.amount, "mtn", c.period === thisMonth ? 2 : 35);
    if (c.lease.tenantId === amina.id && c.period !== thisMonth && c.period !== ym(-1)) await pay(c, c.amount, "airtel", 40);
    if (c.lease.tenantId === amina.id && c.period === ym(-1)) await pay(c, 600_000, "airtel", 15);
    if (c.lease.tenantId === david.id && c.period === "DEPOSIT") await pay(c, c.amount, "cash", 30);
  }

  const cleaning = await prisma.service.create({ data: { providerId: sparkle.id, category: "Cleaning", title: "Move-in / move-out deep clean", description: "Whole unit including windows, kitchen degreasing and bathrooms.", priceFrom: 60_000, pricing: { base: { b1: 60_000, b2: 90_000, b3: 130_000 }, addons: { oven: 20_000, fridge: 10_000, laundry: 25_000, windows: 20_000 }, counts: { bath: 15_000 }, pct: { deep: 40, move: 30, sameday: 20 }, off: { weekly: 15, biweekly: 10 } } } });
  await prisma.service.createMany({ data: [
    { providerId: fixit.id, category: "Plumbing", title: "Leak & blocked drain repair", description: "Sinks, toilets, showers, tanks and pipes.", priceFrom: 20_000, pricing: { base: { leak: 40_000, drain: 50_000, toilet: 60_000, tap: 30_000 }, callout: 20_000, addons: {}, counts: {}, pct: { sameday: 20, evening: 25 }, off: {} } },
    { providerId: fixit.id, category: "Electrical", title: "Wiring, sockets & Yaka meter faults", priceFrom: 60_000 },
    { providerId: sparkle.id, category: "Pest control", title: "Fumigation (cockroaches, bedbugs, termites)", priceFrom: 120_000 },
  ] });
  await prisma.product.createMany({ data: [
    { providerId: fixit.id, name: "PPR pipe 20mm (4m)", price: 18_000, stock: 40, description: "Hot & cold water pipe." },
    { providerId: fixit.id, name: "Kitchen sink mixer tap", price: 85_000, stock: 6 },
    { providerId: sparkle.id, name: "Insecticide spray 750ml", price: 22_000, stock: 25 },
  ] });

  const leak = await prisma.job.create({ data: {
    requesterId: okello.id, landlordId: nakato.id, propertyId: court.id, unitId: u[0].id, category: "Plumbing",
    title: "Kitchen sink leaking under cabinet", description: "Water collects under the sink every time we use it. Cabinet base is getting soft.", priority: "urgent",
    providerId: fixit.id, status: "accepted", quote: 80_000,
  } });
  await prisma.jobNote.createMany({ data: [
    { jobId: leak.id, authorId: nakato.id, body: "Assigned to Kato FixIt — please go tomorrow morning." },
    { jobId: leak.id, authorId: fixit.id, body: "Will come at 9am. Likely the trap seal; quote includes parts." },
  ] });
  await prisma.job.create({ data: {
    requesterId: amina.id, landlordId: nakato.id, propertyId: court.id, unitId: u[1].id, category: "Pest control",
    title: "Cockroaches in kitchen", description: "Seeing many at night near the cooker.", status: "open",
  } });
  await prisma.job.create({ data: {
    requesterId: nakato.id, landlordId: nakato.id, propertyId: rows.id, providerId: sparkle.id, serviceId: cleaning.id, category: "Cleaning",
    title: "Clean Room 2 before new tenant", description: "Full deep clean of Room 2 at Mengo Rentals.", status: "done",
  } });
  await prisma.application.create({ data: { unitId: u[2].id, tenantId: david.id, message: "Family of four, I work at Mulago. Would like to move to a bigger unit.", status: "pending" } });
  await prisma.notification.createMany({ data: [
    { userId: nakato.id, message: "David Mugisha applied for Rubaga Court · Apt B1", link: "/landlord/applications" },
    { userId: manager.id, message: "New provider sign-up awaiting approval: Wasswa Carpentry Works", link: "/manager/people" },
  ] });
  // An approved agent: a short-stay house, land for sale (live, waiting, under offer) and people asking about it.
  const agent = await mk({ name: "Sarah Atim", email: "agent@demo.casavilla", role: "agent", phone: "+256772660118" });
  const lake = await prisma.property.create({ data: { landlordId: agent.id, name: "Lakeside Cottage", type: "Standalone house", location: "Entebbe, Wakiso", verifiedAt: new Date(), description: "Quiet cottage near the lake, 10 minutes from the airport." } });
  const cottage = await prisma.unit.create({ data: { propertyId: lake.id, label: "Whole house", bedrooms: 2, bathrooms: 2, rent: 0, status: "vacant", listed: true, furnished: true, amenities: ["Wi-Fi", "Garden", "Parking"], mode: "short", nightlyRate: 250_000, cleaningFee: 50_000, minNights: 1, maxGuests: 4 } });
  const inDays = (k: number) => day(new Date(Date.now() + k * 86400000).toISOString().slice(0, 10));
  await prisma.booking.createMany({ data: [
    { unitId: cottage.id, guestId: okello.id, checkIn: inDays(10), checkOut: inDays(12), nights: 2, guests: 2, nightly: 250_000, cleaningFee: 50_000, total: 550_000, status: "confirmed", reference: "SEEDSTAY1", method: "mtn", phone: "+256778220114", receiptNo: "CV-S-SEED1", paidAt: new Date() },
    { unitId: cottage.id, guestId: amina.id, checkIn: inDays(20), checkOut: inDays(21), nights: 1, guests: 2, nightly: 250_000, cleaningFee: 50_000, total: 300_000, status: "cancelled", reference: "SEEDSTAY2" },
  ] });
  const live = { status: "active", publishedAt: new Date(), expiresAt: inDays(60) };
  const plot = await prisma.saleListing.create({ data: { ownerId: agent.id, kind: "land", title: "50 by 100 ft plot in Kira", description: "Flat residential plot, ready to build.", price: 85_000_000, sizeValue: 12.5, sizeUnit: "decimals", tenure: "mailo", titleStatus: "titled", titleVerified: true, location: "Kira, Wakiso", locationId: kira?.id, ...live } });
  await prisma.saleListing.createMany({ data: [
    { ownerId: agent.id, kind: "house", title: "4-bedroom house in Najjera", description: "Storeyed family house with a garden.", price: 420_000_000, bedrooms: 4, bathrooms: 3, tenure: "freehold", titleStatus: "titled", location: "Najjera, Wakiso", ...live, status: "under_offer" },
    { ownerId: agent.id, kind: "farm", title: "10 acres of farm land in Luweero", price: 150_000_000, sizeValue: 10, sizeUnit: "acres", tenure: "customary", titleStatus: "processing", location: "Luweero" },
  ] });
  await prisma.saleEnquiry.create({ data: { listingId: plot.id, userId: david.id, name: david.name, phone: david.phone, message: "Is the price negotiable?", wantsViewing: true, viewingDate: inDays(5) } });

  // Build with CasaVilla: a plan, a finished project, a new request, and a job under way that Brian is paying in stages.
  const plan = await prisma.housePlan.create({ data: { title: "Three-bedroom bungalow", style: "bungalow", bedrooms: 3, bathrooms: 2, floors: 1, areaSqm: 140, plotSize: "50 x 100 ft", price: 1_500_000, buildFrom: 140_000_000, buildTo: 180_000_000, summary: "A compact family home.", published: true } });
  await prisma.buildProject.create({ data: { title: "Family home in Entebbe", kind: "house", location: "Entebbe", year: now.getFullYear() - 1, summary: "Three bedrooms, handed over on time.", published: true } });
  await prisma.buildRequest.create({ data: { userId: david.id, name: david.name, phone: david.phone, kind: "renovation", location: "Mukono", timeline: "3m", message: "Add two rooms at the back." } });
  const agreed = await prisma.buildRequest.create({ data: { userId: okello.id, name: okello.name, phone: okello.phone, kind: "house", planId: plan.id, location: "Kira", plot: "yes", budget: 150_000_000, timeline: "asap", status: "won", quote: 150_000_000 } });
  const site = await prisma.buildSite.create({ data: { requestId: agreed.id, clientId: okello.id, clientName: okello.name, clientPhone: okello.phone, planId: plan.id, title: "Okello family home", location: "Kira, Wakiso", contractSum: 150_000_000, startDate: inDays(-40), targetDate: inDays(200) } });
  const stage = async (sort: number, name: string, amount: number, status: string) => prisma.buildStage.create({ data: { siteId: site.id, sort, name, amount, status, startedAt: status === "upcoming" ? null : inDays(-40 + sort * 20), doneAt: status === "done" ? inDays(-20) : null } });
  const mobilise = await stage(0, "Deposit & mobilisation", 50_000_000, "done"), base = await stage(1, "Foundation", 40_000_000, "in_progress");
  await stage(2, "Walls, roof & finishes", 60_000_000, "upcoming");
  await prisma.buildUpdate.create({ data: { siteId: site.id, stageId: base.id, authorId: manager.id, note: "Trenches dug and hardcore delivered." } });
  await prisma.buildPayment.create({ data: { siteId: site.id, stageId: mobilise.id, payerId: okello.id, amount: 50_000_000, method: "bank", reference: "SEEDBUILD1", status: "success", receiptNo: "CV-B-SEED1", paidAt: inDays(-38), recordedById: manager.id } });

  // A move-in report waiting for the tenant to agree or disagree.
  await prisma.inspection.create({ data: { unitId: u[0].id, leaseId: L[0].id, kind: "move_in", status: "submitted", conductedById: manager.id, conductedOn: L[0].startDate, keys: 2, submittedAt: new Date(), items: { create: [
    { area: "Kitchen", item: "Sink and taps", sort: 0, condition: "good" }, { area: "Bedroom 1", item: "Walls and paint", sort: 1, condition: "fair", note: "Small mark behind the door" },
  ] } } });
  console.log(`Seeded. All demo accounts use password: ${PASSWORD}`);
}

main().finally(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
