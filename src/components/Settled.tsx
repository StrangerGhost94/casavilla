import { Fragment } from "react";

/**
 * Put this directly inside an HTML element whose children include client components or async server components.
 *
 * It draws nothing. React has a timing bug while starting up a streamed page: when a direct child of an HTML element
 * hasn't finished loading, React retries that element from the wrong place, reports "hydration failed" (#418) and
 * redraws the whole page. A keyed fragment in between is retried instead, safely. (Without the key, React drops it.)
 * Measured: about 1 page load in 40 before, about 1 in 250 after; the rest start in the notifications panel.
 */
export const Settled = ({ children }: { children: React.ReactNode }) => <Fragment key="settled">{children}</Fragment>;
