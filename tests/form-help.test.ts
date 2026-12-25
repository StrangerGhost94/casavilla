import assert from "node:assert/strict";
import { test } from "node:test";
import { group, groupTyped, readAmount } from "../src/lib/amount";
import { emailSlip, explain, phoneCheck } from "../src/lib/field-check";
import { isUgPhone, normalizePhone } from "../src/lib/format";
import { clean } from "../src/lib/recent-homes";
import { int, num, optInt } from "../src/lib/validate";

test("amounts are read however people write them", () => {
  const same: [string, number][] = [["1500000", 1_500_000], ["1,500,000", 1_500_000], ["1 500 000", 1_500_000], ["1.500.000", 1_500_000], ["1.5m", 1_500_000], ["1,5m", 1_500_000], ["1.15M", 1_150_000],
    ["500k", 500_000], ["500 K", 500_000], ["UGX 500,000", 500_000], ["Ugx. 500000", 500_000], ["500,000/=", 500_000], ["shs 800.000", 800_000], ["2 million", 2_000_000], ["1.2bn", 1_200_000_000], ["$85,000", 85_000], ["0", 0], ["1,500k", 1_500_000], ["500000.00", 500_000]];
  for (const [raw, n] of same) assert.equal(readAmount(raw), n, raw);
  for (const raw of ["", "abc", "1,5", "12-13", "5m5", "k", "1.2.3", "1e6", "0x10", "Infinity"]) assert.equal(readAmount(raw), null, raw);
  assert.equal(readAmount("1.250", true), 1.25);
  assert.equal(readAmount("-500"), -500);
});

test("the server reads the same styles, and still refuses what is out of range", async () => {
  const fd = new FormData(); fd.set("a", "1.5m"); fd.set("b", "500k"); fd.set("c", "50.5"); fd.set("d", "nonsense"); fd.set("e", "");
  assert.equal(await int(fd, "a", "the rent", { min: 1000 }), 1_500_000);
  assert.equal(await optInt(fd, "e", "x"), null);
  assert.equal(num(fd, "b"), 500_000); assert.equal(num(fd, "c"), 50.5); assert.ok(Number.isNaN(num(fd, "d"))); assert.equal(num(fd, "e"), null);
  await assert.rejects(int(fd, "a", "the rent", { max: 1000 }));
  await assert.rejects(int(fd, "c", "the rent")); await assert.rejects(int(fd, "d", "the rent"));
});

test("commas appear while typing, letters wait until the person is done", () => {
  assert.equal(groupTyped("1500000"), "1,500,000"); assert.equal(groupTyped("1,5000"), "15,000"); assert.equal(groupTyped("1.5m"), "1.5m"); assert.equal(groupTyped(""), "");
  assert.equal(group(850000), "850,000"); assert.equal(group(null), "");
});

test("phone numbers in every usual style come out the same", () => {
  for (const raw of ["0772123456", "0772 123 456", "0772-123-456", "+256772123456", "+256 772 123 456", "256772123456", "00256772123456", "+256 0772 123456", "772123456"]) {
    assert.equal(normalizePhone(raw), "+256772123456", raw); assert.ok(isUgPhone(normalizePhone(raw)));
    assert.deepEqual(phoneCheck(raw), { show: "0772 123 456", problem: "" }, raw);
  }
  assert.equal(phoneCheck("+44 7700 900123").problem, ""); assert.equal(phoneCheck("+44 7700 900123").show, "+44 7700 900123");
  assert.match(phoneCheck("077212345").problem, /Too short/); assert.match(phoneCheck("07721234567").problem, /Too long/); assert.match(phoneCheck("o772 123 456").problem, /numbers only/);
});

test("messages are plain, and an email slip is offered, not forced", () => {
  assert.equal(explain({ type: "email", value: "x", v: { typeMismatch: true } }).includes("name@gmail.com"), true);
  assert.equal(explain({ type: "text", value: "", v: { valueMissing: true } }), "Please fill this in.");
  assert.equal(explain({ type: "password", value: "abc", minLength: 8, v: { tooShort: true } }), "At least 8 characters. You have 3.");
  assert.equal(emailSlip("jane@gmial.com"), "jane@gmail.com"); assert.equal(emailSlip("jane@gmail.com"), null); assert.equal(emailSlip("jane@yahoo.co.uk"), null);
});

test("recently viewed keeps only real, recent homes", () => {
  const now = Date.now();
  assert.deepEqual(clean([{ k: "rent-4", at: now }, { k: "rent-4'--", at: now }, { k: "sale-2", at: now - 40 * 86_400_000 }, null], now).map((x) => x.k), ["rent-4"]);
  assert.deepEqual(clean("junk", now), []);
});
