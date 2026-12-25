import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const fix = createRequire(__filename)("../scripts/react-fixes.cjs") as (s: string) => string;
const squash = (s: string) => s.replace(/\s+/g, "");
/** The part of React that tries a paused element again. */
const replay = (s: string) => squash(s.slice(s.indexOf("function replaySuspendedUnitOfWork("), s.indexOf("function throwAndUnwindWorkLoop(")));

/** Where React hears that something it was waiting for has arrived. */
const ping = (s: string) => {
  const part = s.slice(s.indexOf("function pingSuspendedRoot("), s.indexOf("function retryTimedOutBoundary("));
  return squash(part.slice(part.indexOf("workInProgressRoot === root")));
};

/** Where React tries a page again after an error, and decides whether it worked. */
const recover = (s: string) => {
  const part = s.slice(s.indexOf("function performWorkOnRoot("));
  return /!1\)(?:,|;)if\((.{0,140}?)\)\{?if\(workInProgressRootDidAttachPingListener/.exec(squash(part))?.[1].replace(/errorRetryLanes\$jscomp\$\d+|errorRetryLanes|JSCompiler_inline_result/g, "x");
};

for (const kind of ["production", "development"]) {
  test(`Next's copy of React gets React's own fixes (${kind})`, () => {
    const file = `cjs/react-dom-client.${kind}.js`;
    const fixed = fix(readFileSync(`node_modules/next/dist/compiled/react-dom/${file}`, "utf8"));
    const official = readFileSync(`node_modules/react-dom/${file}`, "utf8");
    assert.equal(replay(fixed), replay(official), "redraw fix: same as the official React release");
    assert.ok(ping(official).length > 100);
    assert.equal(ping(fixed), ping(official), "stuck tap fix: same as the official React release");
    assert.match(recover(official) ?? "", /&&/);
    assert.equal(recover(fixed), recover(official), "half-drawn page fix: same as the official React release");
    assert.equal(fix(fixed), fixed, "does nothing when the fixes are already there");
  });
}

test("an unknown copy of React stops the build", () => assert.throws(() => fix("function other() {}"), /has changed/));
