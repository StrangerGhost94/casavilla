import type { Instrumentation } from "next";

// The work itself is in instrumentation-node.ts: the middleware's lightweight runtime can't load database code,
// and this exact check is what keeps it out of that bundle.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startTimer } = await import("./instrumentation-node");
    startTimer();
  }
}

/** Every unexpected server error also goes to System health. */
export const onRequestError: Instrumentation.onRequestError = async (err, _request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { recordError } = await import("./instrumentation-node");
    await recordError(err, context.routePath);
  }
};
