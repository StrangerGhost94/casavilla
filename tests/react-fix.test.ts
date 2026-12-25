import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const fix = createRequire(__filename)("../scripts/react-hydration-fix.cjs") as (s: string) => string;
const squash = (s: string) => s.replace(/\s+/g, "");
/** The part of React that tries a paused element again. */
const replay = (s: string) => squash(s.slice(s.indexOf("function replaySuspendedUnitOfWork("), s.indexOf("function throwAndUnwindWorkLoop(")));

for (const kind of ["production", "development"]) {
  test(`Next's copy of React gets React's own fix (${kind})`, () => {
    const file = `cjs/react-dom-client.${kind}.js`;
    const fixed = fix(readFileSync(`node_modules/next/dist/compiled/react-dom/${file}`, "utf8"));
    assert.equal(replay(fixed), replay(readFileSync(`node_modules/react-dom/${file}`, "utf8")), "same as the official React release");
    assert.equal(fix(fixed), fixed, "does nothing when the fix is already there");
  });
}

test("an unknown copy of React stops the build", () => assert.throws(() => fix("function other() {}"), /has changed/));
