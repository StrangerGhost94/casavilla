/**
 * Build step (see next.config.mjs): puts one official React fix into the copy of React that ships inside Next.js 15.5.
 *
 * The bug: a page arrives in pieces. When a piece directly inside an HTML element is still on its way, React tries that
 * element again, but from the wrong place, reports "hydration failed" (#418) and draws the whole page a second time.
 * React fixed it in 19.3.0 (replaySuspendedUnitOfWork, "case 5"); Next.js 15.5 still carries a copy from August 2025.
 * The lines added are React's own, word for word.
 *
 * Once Next.js includes the fix this does nothing, and can be deleted. If that code changes in any other way the build
 * stops, so an upgrade can't drop the fix unnoticed.
 */
const FIXED = "(nextHydratableInstance = fiber.stateNode)";

module.exports = function reactHydrationFix(source) {
  if (source.includes(FIXED)) return source;
  const needed = ["function popToNextHostParent(fiber)", "hydrationParentFiber", "isHydrating", "nextHydratableInstance"];
  const place = /(case 5:\s*resetHooksOnUnwind\((\w+)\);)(\s*default:\s*unwindInterruptedWork\()/g;
  const found = [...source.matchAll(place)];
  if (found.length !== 1 || !needed.every((n) => source.includes(n))) {
    throw new Error("scripts/react-hydration-fix.cjs: Next.js's copy of React has changed. Check whether it now includes the fix from React 19.3.0 (replaySuspendedUnitOfWork); if so, remove this step from next.config.mjs.");
  }
  return source.replace(place, (_, before, unit, after) => `${before}
      var fiber = ${unit};
      fiber === hydrationParentFiber &&
        (isHydrating
          ? (popToNextHostParent(fiber),
            5 === fiber.tag &&
              null != fiber.stateNode &&
              ${FIXED})
          : (popToNextHostParent(fiber), (isHydrating = !0)));${after}`);
};
