// A NEW DATE IS NOT A NEW RATING (#85).
//
// From 2026-08-09 to 2026-08-31 clubelo served newly dated files whose content
// never moved, while 36 league matches were played. Everything that read the
// DATE of a snapshot called those ratings fresh.
//
// Days of unchanged content cannot catch this: in normal operation nothing
// moves for 11–18 days in every international and winter break, because
// nothing is played. What can be PROVEN is per match: a league result moves
// both clubs, so if one of them carries the same rating afterwards as before,
// that match has not been booked. Measured on the archive: 1 of 598 checkable
// matches in 2025/26 (a 1:1 that moved nobody), 31 of 31 in August 2026.
//
// It is a lower bound. A rating moved by a cup match hides an unbooked league
// match; nothing here claims the matches it does not list were booked.

import { contentHash } from "./snapshots.mjs";

// One day of grace beyond clubelo's own convention (a result of day d is in the
// row of d+1, see verify.mjs). How late clubelo really publishes was never
// measured — every 2025/26 snapshot was backfilled — so the day after a match
// is not held against it.
export const STALL_GRACE_DAYS = 2;

// One unmoved match can be chance (a draw between sides the rule rates level);
// 2025/26 has exactly one. Two at once did not occur.
export const STALL_MIN_MATCHES = 2;

// Daily file and club history round differently in the last digits (1e-4
// measured); the smallest real movement in 2025/26 was 0.0068.
const UNMOVED = 0.001;

const dayBefore = (isoDate, days) =>
  new Date(Date.parse(`${isoDate}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

/**
 * The played league matches that `ratings` demonstrably does not contain.
 *
 * @param {object} input
 * @param {Array} input.fixtures   kickoff, homeClubId, awayClubId, gh, ga
 * @param {Array} input.snapshots  archived snapshots: { effectiveAt, ratings }, any order
 * @param {object} input.ratings   clubId -> rating, the snapshot under question
 * @param {string} input.effectiveAt  its date
 * @returns {{ matches: number, since: string|null }}  since = day of the earliest one
 */
export function unbookedLeagueMatches({ fixtures, snapshots, ratings, effectiveAt }) {
  const newestFirst = snapshots
    .filter((s) => s.effectiveAt < effectiveAt)
    .sort((a, b) => (a.effectiveAt < b.effectiveAt ? 1 : a.effectiveAt > b.effectiveAt ? -1 : 0));
  const latest = dayBefore(effectiveAt, STALL_GRACE_DAYS);

  let matches = 0;
  let since = null;
  for (const fx of fixtures) {
    if (fx.gh == null || fx.ga == null) continue;
    const day = String(fx.kickoff).slice(0, 10);
    if (day > latest) continue;
    const clubs = [fx.homeClubId, fx.awayClubId];
    // The row covering the match day is the PRE-match rating (verify.mjs).
    const before = newestFirst.find((s) => s.effectiveAt <= day && clubs.every((c) => s.ratings[c] !== undefined));
    if (!before) continue;
    if (!clubs.some((c) => Math.abs(ratings[c] - before.ratings[c]) < UNMOVED)) continue;
    matches += 1;
    if (since === null || day < since) since = day;
  }
  return { matches, since };
}

/** Enough unbooked matches that chance is no explanation? */
export const isStalled = (unbooked) => unbooked.matches >= STALL_MIN_MATCHES;

/**
 * The gate of the ratings run: clubelo answers, but NOTHING has moved since the
 * newest archived snapshot although league matches were played. Returns the
 * reason to fail, or null.
 *
 * Only a complete standstill fails. If anything moved, clubelo published
 * something new and the archive records it; what it still lacks is said by the
 * status line, not by refusing the rest.
 */
export function standstillProblem({ fixtures, snapshots, ratings, effectiveAt }) {
  const newest = snapshots.reduce((a, s) => (a === null || s.effectiveAt > a.effectiveAt ? s : a), null);
  if (!newest || contentHash(newest.ratings) !== contentHash(ratings)) return null;
  const unbooked = unbookedLeagueMatches({ fixtures, snapshots, ratings, effectiveAt });
  if (!isStalled(unbooked)) return null;
  return `clubelo's file for ${effectiveAt} has the same content as the snapshot of ${newest.effectiveAt}, `
    + `although at least ${unbooked.matches} league matches since ${unbooked.since} should have moved it — `
    + "a new date, not a new rating (#85). Nothing archived.";
}
