import { test } from "node:test";
import assert from "node:assert/strict";
import { groupUnits, homeKey, insidePhotos, layoutKey, roomOf, unitNames } from "../src/lib/unit-kind";
import { isShot, roomsDone, shotList } from "../src/lib/photo-check";

const unit = (id: number, over = {}) => ({ id, label: `Apt ${id}`, propertyId: 1, mode: "long", bedrooms: 1, bathrooms: 1, selfContained: true, furnished: false, rent: 500000, ...over });
const photo = (unitId: number | null, label: string) => ({ unitId, label });

test("four units alike are one home; a different rent or layout, or another building, is another", () => {
  const units = [1, 2, 3, 4].map((i) => unit(i));
  assert.deepEqual(groupUnits(units, homeKey).map((g) => g.length), [4]);
  const mixed = [unit(1), unit(2, { rent: 600000 }), unit(3, { bedrooms: 2 }), unit(4), unit(5, { propertyId: 2 })];
  assert.deepEqual(groupUnits(mixed, homeKey).map((g) => g.map((u) => u.id)), [[1, 4], [2], [3], [5]]);
  assert.equal(layoutKey(mixed[0]), layoutKey(mixed[1]), "a different rent still shares photos");
});

test("the photo list asks for each room once per kind of unit, not once per unit", () => {
  const four = [1, 2, 3, 4].map((i) => unit(i));
  assert.deepEqual(roomsDone(four, []), { must: 4, done: 0 }); // front, sitting room, bedroom, bathroom
  assert.equal(shotList(four).length, 2);
  assert.equal(shotList([...four, unit(5, { bedrooms: 2 })]).length, 3);
  assert.deepEqual(roomsDone(four, [photo(null, "Front of the property"), photo(3, "Apt 3 · Sitting room"), photo(3, "Apt 3 · Bedroom")]), { must: 4, done: 3 });
});

test("a renamed unit keeps its photos in their rooms", () => {
  const units = [unit(1, { label: "Block A1" }), unit(2)];
  const s = shotList(units, [photo(1, "Apt 1 · Kitchen")]).flatMap((g) => g.items).find((x) => x.room === "kitchen")!;
  assert.ok(isShot(s, photo(1, "Apt 1 · Kitchen")));
  assert.equal(roomOf("Apt 1 · Bedroom 2 · 3"), "Bedroom 2");
});

test("every unit of a kind shows the shared photos; its own replace only the same room", () => {
  const units = [unit(1), unit(2), unit(3), unit(4, { bedrooms: 3 })];
  const photos = [photo(null, "Front of the property"), photo(1, "Apt 1 · Sitting room"), photo(1, "Apt 1 · Kitchen"), photo(1, "Apt 1 · Kitchen · 2"), photo(3, "Apt 3 · Kitchen")];
  assert.deepEqual(insidePhotos(units[1], units, photos).map((p) => p.label), ["Apt 1 · Sitting room", "Apt 1 · Kitchen", "Apt 1 · Kitchen · 2"]);
  assert.deepEqual(insidePhotos(units[2], units, photos).map((p) => p.label), ["Apt 3 · Kitchen", "Apt 1 · Sitting room"]);
  assert.deepEqual(insidePhotos(units[0], units, photos).length, 3);
  assert.deepEqual(insidePhotos(units[3], units, photos), [], "never photos of a different kind of unit");
  const own = shotList(units, photos).find((g) => g.title === "Only Apt 3")!;
  assert.ok(own.items.every((s) => !s.required), "its own set is optional");
});

test("unit names stay short", () => {
  assert.equal(unitNames(["A"]), "A");
  assert.equal(unitNames(["A", "B"]), "A and B");
  assert.equal(unitNames(["A", "B", "C", "D", "E", "F"]), "A, B and 4 more");
});
