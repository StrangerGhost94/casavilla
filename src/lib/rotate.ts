// "Mixed" order: which listings come first changes every few hours, so everyone's place gets its turn at the top and
// people who come back see something different. It is a fair draw, not a random jumble:
//  - The order depends only on the listing and the turn. Everybody sees the same one, it holds still while you scroll or
//    come back from a listing, and "load more" never repeats or skips a card.
//  - New, photographed and verified places are drawn sooner more often; ones already taken, less. Nobody can pay for it.
//  - Two from the same building (or seller) aren't put side by side while there is something else to show.

const HOURS = 4;
/** The current turn: a new one at 00:00, 04:00, 08:00… Kampala time. */
export const turnNow = (now = Date.now()) => Math.floor((now + 3 * 3_600_000) / (HOURS * 3_600_000));
/** The turn a list was started with, sent back with "load more" (checked, as it comes from the browser). */
export const turnFrom = (s: string | undefined) => { const n = Number(s), t = turnNow(); return Number.isInteger(n) && n <= t && n > t - 12 ? n : t; };

/** A number from 0 to 1 that is always the same for the same listing in the same turn (FNV-1a, then mixed). */
function draw(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (((h ^ (h >>> 16)) >>> 0) + 0.5) / 4_294_967_296;
}

export type Chance = {
  id: number;
  /** Things with the same group are kept apart (a building, a seller). */
  group?: number | string;
  listedAt?: Date | null; photos?: boolean; verified?: boolean;
  /** Let, under offer or sold out. */
  taken?: boolean;
};
const NEW_DAYS = 14, LOOK_AHEAD = 6;
const chances = (c: Chance, now: number) => (c.listedAt && now - c.listedAt.getTime() < NEW_DAYS * 86_400_000 ? 2.5 : 1) * (c.photos === false ? 0.5 : 1) * (c.verified ? 1.3 : 1) * (c.taken ? 0.3 : 1);

export function rotate<T>(rows: T[], about: (row: T) => Chance, turn = turnNow()): T[] {
  const now = turn * HOURS * 3_600_000; // the turn's own time, so a listing doesn't stop being new halfway down a list
  const left = rows.map((row) => { const c = about(row); return { row, c, score: draw(`${turn}:${c.id}`) ** (1 / chances(c, now)) }; })
    .sort((a, b) => b.score - a.score || a.c.id - b.c.id);
  const out: T[] = [];
  let last: Chance["group"];
  while (left.length) {
    const i = left.slice(0, LOOK_AHEAD).findIndex((x) => x.c.group == null || x.c.group !== last);
    const [next] = left.splice(Math.max(0, i), 1);
    out.push(next.row); last = next.c.group;
  }
  return out;
}
