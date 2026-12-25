/**
 * Build step (see next.config.mjs): puts two official React fixes into the copy of React that ships inside Next.js 15.5.
 * React has both since 19.3.0; Next.js 15.5 still carries a copy from August 2025. The lines added are React's own, word for word.
 *
 * 1. Pages redrawing themselves (replaySuspendedUnitOfWork, "case 5"). A page arrives in pieces. When a piece directly
 *    inside an HTML element is still on its way, React tries that element again, but from the wrong place, reports
 *    "hydration failed" (#418) and draws the whole page a second time.
 * 2. Taps that open nothing (pingSuspendedRoot). When the next page finishes loading while React is in the middle of
 *    drawing, React forgets it was told, and the old page stays until something else is tapped.
 *
 * Once Next.js includes a fix, that part does nothing and can be deleted. If the code changes in any other way the build
 * stops, so an upgrade can't drop a fix unnoticed.
 */
const FIXES = [
  {
    name: "replaySuspendedUnitOfWork",
    done: (s) => s.includes("(nextHydratableInstance = fiber.stateNode)"),
    needed: ["function popToNextHostParent(fiber)", "hydrationParentFiber", "isHydrating", "nextHydratableInstance"],
    place: /(case 5:\s*resetHooksOnUnwind\((\w+)\);)(\s*default:\s*unwindInterruptedWork\()/g,
    put: (_, before, unit, after) => `${before}
      var fiber = ${unit};
      fiber === hydrationParentFiber &&
        (isHydrating
          ? (popToNextHostParent(fiber),
            5 === fiber.tag &&
              null != fiber.stateNode &&
              (nextHydratableInstance = fiber.stateNode))
          : (popToNextHostParent(fiber), (isHydrating = !0)));${after}`,
  },
  {
    name: "pingSuspendedRoot",
    done: (s) => /\?\s*prepareFreshStack\(root, 0\)\s*: \(workInProgressRootPingedLanes \|= pingedLanes\)/.test(s),
    needed: ["function pingSuspendedRoot(root, wakeable, pingedLanes)"],
    // "a === b && prepareFreshStack(root, 0) : (…)" becomes "a === b ? prepareFreshStack(root, 0) : (…) : (…)"
    place: /(\? (?:0 === \(executionContext & 2\)|\(executionContext & RenderContext\) === NoContext)) &&(\s*prepareFreshStack\(root, 0\))(\s*: \(workInProgressRootPingedLanes \|= pingedLanes\))/g,
    put: (_, before, fresh, remember) => `${before} ?${fresh}${remember}${remember}`,
  },
];

module.exports = function reactFixes(source) {
  for (const f of FIXES) {
    if (f.done(source)) continue;
    const found = [...source.matchAll(f.place)];
    if (found.length !== 1 || !f.needed.every((n) => source.includes(n))) {
      throw new Error(`scripts/react-fixes.cjs: Next.js's copy of React has changed. Check whether it now includes the fix from React 19.3.0 (${f.name}); if so, remove that part.`);
    }
    source = source.replace(f.place, f.put);
  }
  return source;
};
