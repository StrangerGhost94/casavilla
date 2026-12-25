import { test } from "node:test";
import assert from "node:assert/strict";
import { cardSlides } from "../src/lib/card-photos";

const p = (...ids: number[]) => ids.map((fileId) => ({ fileId }));
test("a card moves through its cover first, no photo twice, five at most", () => {
  assert.deepEqual(cardSlides(3, p(1, 2), p(3, 4)), [3, 1, 2, 4]);
  assert.deepEqual(cardSlides(1, p(2, 3, 4), p(5, 6, 7)), [1, 2, 3, 4, 5]);
  assert.deepEqual(cardSlides(9), [9]);
  assert.deepEqual(cardSlides(null, p(1, 2)), []);
});
