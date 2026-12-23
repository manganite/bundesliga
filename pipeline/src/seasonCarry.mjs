// Carrying bridged ratings from one season into the next (epic #108, item 1.1).
//
// The summer itself changes nothing: clubelo carries its values over unchanged
// (docs/verification/saisonstart-ohne-clubelo.md §1). What changes is who
// plays. A club that switches between bl1 and bl2 keeps its value; a club from
// the 3. Liga has none, because neither the bridge nor clubelo rates that
// league. It starts on the MEAN OF THE CLUBS THAT LEFT (decision D2): no
// parameter of its own, on average where clubelo puts them, and the points of
// the two leagues together stay what they were.
//
// Pure: end ratings and two club lists in, start ratings out. Nothing is
// stored; the start of a season is recomputed from the anchor and the committed
// results every time (D5).

import { bridgeLeague } from "./eloBridgeRun.mjs";

export class SeasonCarryError extends Error {}

/** Summed in a fixed order: floating-point addition depends on it. */
const meanOf = (ratings, clubIds) =>
  [...clubIds].sort().reduce((sum, c) => sum + ratings[c], 0) / clubIds.length;

/** D2. */
export const meanOfLeavers = ({ ratings, left }) => meanOf(ratings, left);

/**
 * @param {object} input
 * @param {Record<string, number>} input.ratings  every club of the old season, after its last match
 * @param {{bl1: string[], bl2: string[]}} input.next  club ids of the new season
 * @param {function} [input.startValue]  only the study passes another one
 * @returns {{ ratings: Record<string, number>, came: string[], left: string[], startValue: number|null }}
 */
export function carryIntoSeason({ ratings, next, startValue = meanOfLeavers }) {
  const nextIds = [...next.bl1, ...next.bl2];
  if (new Set(nextIds).size !== nextIds.length) throw new SeasonCarryError("a club appears twice in the new season");
  for (const [c, r] of Object.entries(ratings)) {
    if (!Number.isFinite(r)) throw new SeasonCarryError(`no end rating for ${c}`);
  }
  const has = (c) => Object.hasOwn(ratings, c);
  const came = nextIds.filter((c) => !has(c)).sort();
  const inNext = new Set(nextIds);
  const left = Object.keys(ratings).filter((c) => !inNext.has(c)).sort();

  // Two leagues of fixed size exchange as many clubs as they receive. Anything
  // else is a wrong club list — or a renamed club read as one leaving and one
  // arriving, which the first check cannot see but the second does for bl1.
  if (came.length !== left.length) {
    throw new SeasonCarryError(`${came.length} club(s) came (${came.join(", ")}) but ${left.length} left (${left.join(", ")})`);
  }
  const intoBl1 = next.bl1.filter((c) => !has(c));
  if (intoBl1.length) throw new SeasonCarryError(`${intoBl1.join(", ")} cannot reach bl1 from outside the two leagues`);

  const value = came.length ? startValue({ ratings, left, came, next }) : null;
  if (came.length && !Number.isFinite(value)) throw new SeasonCarryError("no start value for the promoted clubs");
  return {
    ratings: Object.fromEntries(nextIds.map((c) => [c, has(c) ? ratings[c] : value])),
    came,
    left,
    startValue: value,
  };
}

/**
 * The ratings after a season's last match.
 *
 * Fails unless every match of every league is played: a carry from a season
 * that is still running would freeze an unfinished state into the next one.
 *
 * @param {Record<string, {clubs: Array, fixtures: Array}>} input.seasons  per league, season.json shape
 * @param {Record<string, number>} input.anchorRatings
 * @param {string} input.resultsFrom  YYYY-MM-DD
 */
export function endOfSeason({ seasons, anchorRatings, resultsFrom }) {
  const out = {};
  for (const [league, { clubs, fixtures }] of Object.entries(seasons)) {
    const played = fixtures.filter((f) => f.gh != null && f.ga != null).length;
    const expectedMatches = clubs.length * (clubs.length - 1);
    if (played !== expectedMatches) {
      throw new SeasonCarryError(`${league}: ${played} of ${expectedMatches} matches played — the season is not over`);
    }
    const run = bridgeLeague({ league, clubs, fixtures, anchorRatings, resultsFrom });
    if (run.matches !== expectedMatches) {
      throw new SeasonCarryError(`${league}: ${expectedMatches - run.matches} match(es) lie before ${resultsFrom}`);
    }
    Object.assign(out, run.ratings);
  }
  return out;
}
