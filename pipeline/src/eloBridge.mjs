// The Elo bridge (Brief 35, epic #83): carry clubelo's scale forward from the
// last complete snapshot using league results only, while clubelo publishes
// nothing.
//
// What this is: an ESTIMATE of clubelo's update rule, fitted on 4142 clean
// league matches 2011–2025 (docs/verification/elo-bruecke.md §2). It is not
// clubelo's published formula, and a bridged value is a computed value, never
// a rating clubelo published — it never goes into the archive.
//
// Pure: same anchor, same results, same parameters -> bitwise the same ratings.
// No clock, no randomness, no state between calls.

/**
 * E(x) = 1 / (1 + 10^(-x/400)), the logistic expectation on the Elo scale —
 * written with Math.exp, not `10 **`. V8's pow differs in the last bit between
 * Node 22 (CI) and Node 24 (measured 2026-12-23); exp does not. A bridge whose
 * values depend on the Node version would break „same inputs, same bits".
 */
const LN10_OVER_400 = Math.LN10 / 400;
export const expected = (x) => 1 / (1 + Math.exp(-x * LN10_OVER_400));

const score = (m) => (m.homeGoals > m.awayGoals ? 1 : m.homeGoals < m.awayGoals ? 0 : 0.5);
const margin = (m) => Math.abs(m.homeGoals - m.awayGoals);

/**
 * The parameters the bridge runs on in season 2026/27. Recomputed from the
 * committed training data by pipeline/tests/eloBridge.test.mjs, so a value
 * here that the data does not give fails there.
 *
 *  K, a  fitted on every clean league match 2011/12–2025/26 (eloBridgeFit.fitRule)
 *  H     the bridge's home advantage PER LEAGUE, fitted on the previous season
 *        only (2025/26; eloBridgeFit.fitHome) — exactly what the backtest in
 *        docs/verification/elo-bruecke.md §3 measured, and fixed, not tracked
 *        (Brief 35 §2, decided 2026-10-30)
 *
 * These describe clubelo's UPDATE, not our goal model: they are not HOME_ADV
 * or ELO_PER_GOAL, and the names keep them apart on purpose.
 */
export const BRIDGE_PARAMS = Object.freeze({
  K: 19.832444739226833,
  a: 0.8065772033673857,
  H: Object.freeze({ bl1: 44, bl2: 41 }),
  fittedOn: "K, a: clean league matches bl1+bl2 2011–2025; H: each league's 2025 season",
});

/** The { K, a, H } one league's bridge runs on. Unknown league: fail closed. */
export function paramsFor(league, params = BRIDGE_PARAMS) {
  const H = params.H[league];
  if (!Number.isFinite(H)) throw new Error(`elo bridge: no home advantage for league "${league}"`);
  return { K: params.K, a: params.a, H };
}

/**
 * One match's rating change for the HOME club (the away club gets the
 * negative): delta = K · w(g) · (S − E(dr + H)), w(0) = 1, w(g) = a·√g.
 */
export function bridgeDelta(params, match, eloHome, eloAway) {
  const g = margin(match);
  const w = g ? params.a * Math.sqrt(g) : 1;
  return params.K * w * (score(match) - expected(eloHome - eloAway + params.H));
}

/**
 * Canonical order of updates: kickoff, then id. Only the chronological order
 * PER CLUB carries meaning; matches with the same kickoff involve disjoint
 * clubs, so their updates touch disjoint values and commute exactly, even in
 * floating point. The id step only makes the order unique.
 */
export function compareMatches(x, y) {
  if (x.kickoff !== y.kickoff) return x.kickoff < y.kickoff ? -1 : 1;
  return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
}

/**
 * Carry ratings forward from an anchor.
 *
 * @param {Record<string, number>} anchor  clubId -> rating at the anchor
 * @param {Array<{id: string, kickoff: string, home: string, away: string,
 *                homeGoals: number, awayGoals: number}>} matches
 *        played matches AFTER the anchor; the caller decides which those are
 * @param {{K: number, a: number, H: number}} params  one league's, see paramsFor
 * @returns {{ ratings: Record<string, number>, matchCount: Record<string, number> }}
 *        ratings for every anchored club; matchCount = matches booked per club
 */
export function bridgeRatings(anchor, matches, params) {
  const ratings = { ...anchor };
  const matchCount = Object.fromEntries(Object.keys(anchor).map((c) => [c, 0]));
  for (const m of [...matches].sort(compareMatches)) {
    for (const side of [m.home, m.away]) {
      // Fail closed: a club without an anchor would need a guessed start value.
      if (!(side in ratings)) throw new Error(`elo bridge: no anchor rating for "${side}" (match ${m.id})`);
    }
    if (!Number.isInteger(m.homeGoals) || !Number.isInteger(m.awayGoals)) {
      throw new Error(`elo bridge: match ${m.id} has no complete result`);
    }
    const d = bridgeDelta(params, m, ratings[m.home], ratings[m.away]);
    ratings[m.home] += d;
    ratings[m.away] -= d;
    matchCount[m.home] += 1;
    matchCount[m.away] += 1;
  }
  return { ratings, matchCount };
}
