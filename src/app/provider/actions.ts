"use server";
import { revalidatePath } from "next/cache";
import { ALL_SERVICE_CATEGORIES, db, PRODUCT_CATEGORIES } from "@/db";
import { requireUser } from "@/lib/auth";
import { saveUpload } from "@/lib/uploads";
import { normalizePhone, isUgPhone, ugx } from "@/lib/format";
import { fail } from "@/lib/flash";
import { audit } from "@/lib/audit";
import { advanceOrder } from "@/lib/orders";
import { id, int, oneOf, optInt, reqText, text } from "@/lib/validate";
import { Prisma } from "@prisma/client";
import { hasPrices, lowest, REPEAT, templateFor, type Pricing } from "@/lib/service-pricing";

const refresh = () => revalidatePath("/", "layout");

/** The provider's own prices for this kind of work. Blank means "I don't offer that". */
async function readPricing(fd: FormData, category: string): Promise<Pricing | null> {
  const t = templateFor(category);
  const money = async (keys: { key: string; label: string }[] | undefined, pre: string) => {
    const out: Record<string, number> = {};
    for (const k of keys ?? []) { const n = await optInt(fd, `${pre}.${k.key}`, `the price for “${k.label}”`, { min: 0, max: 100_000_000 }); if (n) out[k.key] = n; }
    return out;
  };
  const pct: Record<string, number> = {}, off: Pricing["off"] = {};
  for (const k of [...(t.extras?.map((x) => x.key) ?? []), ...(t.auto ?? [])]) { const n = await optInt(fd, `x.${k}`, "the extra charge (%)", { min: 0, max: 200 }); if (n) pct[k] = n; }
  for (const k of t.repeats ?? []) { const n = await optInt(fd, `r.${k}`, `the discount for “${REPEAT[k].label.toLowerCase()}”`, { min: 0, max: 30 }); if (n) off[k] = n; }
  const callout = t.callout ? await optInt(fd, "callout", "the visit fee", { min: 0, max: 100_000_000 }) : null;
  const p: Pricing = { base: await money(t.options, "b"), ...(callout ? { callout } : {}), addons: await money(t.addons, "a"), counts: await money(t.counts, "c"), pct, off };
  return hasPrices(category, p) ? p : null;
}

export async function saveService(fd: FormData) {
  const u = await requireUser("provider");
  const sid = id(fd) || null;
  const category = await oneOf(fd, "category", ALL_SERVICE_CATEGORIES, "category");
  const pricing = await readPricing(fd, category);
  const data = {
    category,
    title: await reqText(fd, "title", "a service name", { max: 120 }),
    description: await text(fd, "description", "the description", { optional: true, max: 2000 }),
    pricing: pricing ?? Prisma.DbNull,
    priceFrom: pricing ? lowest(category, pricing) : await optInt(fd, "priceFrom", "the starting price", { min: 0, max: 100_000_000 }),
    active: fd.get("active") !== "off",
  };
  if (sid) {
    const r = await db.service.updateMany({ where: { id: sid, providerId: u.id }, data });
    if (!r.count) return fail("Service not found");
    await audit(u.id, "service.updated", "service", sid, data.title);
  } else {
    const same = await db.service.findFirst({ where: { providerId: u.id, title: { equals: data.title, mode: "insensitive" } } });
    if (same) return fail(`You already list "${same.title}"`);
    const made = await db.service.create({ data: { ...data, providerId: u.id } });
    await audit(u.id, "service.added", "service", made.id, data.title);
  }
  refresh();
}

export async function toggleService(fd: FormData) {
  const u = await requireUser("provider");
  const s = await db.service.findFirst({ where: { id: id(fd), providerId: u.id } });
  if (s) {
    const on = fd.has("on") ? fd.get("on") === "1" : !s.active;
    await db.service.update({ where: { id: s.id }, data: { active: on } });
    await audit(u.id, on ? "service.shown" : "service.hidden", "service", s.id, s.title);
  }
  refresh();
}

export async function saveProduct(fd: FormData) {
  const u = await requireUser("provider");
  const pid = id(fd) || null;
  const data = {
    name: await reqText(fd, "name", "the item name", { max: 120 }),
    description: await text(fd, "description", "the description", { optional: true, max: 2000 }),
    price: await int(fd, "price", "the price", { min: 100, max: 100_000_000 }),
    stock: await int(fd, "stock", "the stock", { min: 0, max: 100_000, fallback: 0 }),
    category: await oneOf(fd, "category", PRODUCT_CATEGORIES, "the shop section", "Other"),
  };
  if (pid && !(await db.product.findFirst({ where: { id: pid, providerId: u.id } }))) return fail("Item not found");
  const photoId = await saveUpload(fd.get("photo"), u.id, true, true);
  const full = { ...data, ...(photoId ? { photoId } : {}) };
  const item = pid ? await db.product.update({ where: { id: pid }, data: full }) : await db.product.create({ data: { ...full, providerId: u.id } });
  await audit(u.id, pid ? "product.updated" : "product.added", "product", item.id, `${item.name}, ${ugx(item.price)}`);
  refresh();
}

export async function toggleProduct(fd: FormData) {
  const u = await requireUser("provider");
  const p = await db.product.findFirst({ where: { id: id(fd), providerId: u.id } });
  if (p) {
    const on = fd.has("on") ? fd.get("on") === "1" : !p.active;
    await db.product.update({ where: { id: p.id }, data: { active: on } });
    await audit(u.id, on ? "product.shown" : "product.hidden", "product", p.id, p.name);
  }
  refresh();
}

export async function updateOrder(fd: FormData) {
  const u = await requireUser("provider");
  const status = await oneOf(fd, "status", ["confirmed", "delivered", "cancelled"] as const, "status");
  await advanceOrder(id(fd), status, u.id, u.id);
  refresh();
}

export async function saveProfile(fd: FormData) {
  const u = await requireUser("provider");
  const phone = normalizePhone(String(fd.get("phone") || u.phone));
  if (!isUgPhone(phone)) return fail("Enter a valid Ugandan phone number");
  await db.user.update({
    where: { id: u.id },
    data: {
      name: await reqText(fd, "name", "your name", { max: 100 }),
      businessName: await text(fd, "businessName", "the business name", { optional: true, max: 120 }),
      area: await text(fd, "area", "your area", { optional: true, max: 120 }),
      bio: await text(fd, "bio", "the bio", { optional: true, max: 1500 }),
      phone,
    },
  });
  await audit(u.id, "user.profile_updated", "user", u.id, phone === u.phone ? "" : "including the phone number");
  refresh();
}
