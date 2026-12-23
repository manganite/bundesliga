// When and on what the pipeline runs the Elo bridge (epic #83, item 2.1).
//
// The bridge itself is eloBridge.mjs. This file decides whether a run uses it
// and feeds it the matches the anchor does not yet contain.
//
// THE START IS EXPLICIT, NOT THE ANCHOR'S DATE (decision D5 in #83, finding
// #85). clubelo delivered newly dated snapshots with unchanged content from
// 2026-08-09 on: the anchor is dated 2026-08-31 but contains none of the 36
// league matches played up to then. „Book everything after the anchor's date"
// would have lost all of them, silently. So a committed file names the anchor
// by its CONTENT and states from which day on its content lacks results — with
// the evidence, which pipeline/tests/eloBridgeConfig.test.mjs re-checks
// against the archive.

import fs from "node:fs/promises";
import path from "node:path";
import { bridgeRatings, paramsFor } from "./eloBridge.mjs";

export const BRIDGE_CONFIG_FILE = "elo-bridge.json";
export const BRIDGED_PROVENANCE = "bridged";

export class EloBridgeError extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The committed bridge configuration, or null when there is none. */
export async function readBridgeConfig(dataDir) {
  let raw;
  try {
    raw = await fs.readFile(path.join(dataDir, BRIDGE_CONFIG_FILE), "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  return validateBridgeConfig(JSON.parse(raw));
}

/** Fail loudly on a configuration that does not say exactly what it must. */
export function validateBridgeConfig(config) {
  const problems = [];
  if (config?.schemaVersion !== 1) problems.push("schemaVersion must be 1");
  if (typeof config?.anchorContentHash !== "string" || !config.anchorContentHash) problems.push("anchorContentHash missing");
  if (!DATE.test(config?.resultsFrom ?? "")) problems.push("resultsFrom must be YYYY-MM-DD");
  if (!Number.isInteger(config?.season)) problems.push("season must be an integer");
  if (problems.length) throw new EloBridgeError(`${BRIDGE_CONFIG_FILE}: ${problems.join("; ")}`);
  return config;
}

/**
 * Does this run use the bridge?
 *
 *   no switch                      -> off, exactly today's behaviour
 *   switch, no configuration       -> fails: the switch alone says nothing about the anchor
 *   anchor in a LATER season        -> fails: there is nothing to run backwards from
 *   anchor in an earlier season     -> the seasons in between are carried over
 *                                     (eloBridgeSeason.mjs; epic #108, D1)
 *   run date after the switch      -> off, said in the log (the forecast falls back to the archive)
 *   anchor content not archived    -> off: there is nothing to carry forward
 *   clubelo has CAUGHT UP          -> off: the published rating wins (see caughtUp)
 *   otherwise                      -> on, also when clubelo publishes something
 *                                     new that is still behind the results (#97)
 *
 * Expiry turns the bridge OFF rather than failing the run on purpose: failing
 * would stop the league results too, which is exactly what Brief 34 exists to
 * prevent. The status line then shows the archive's date again — honestly.
 */
export function bridgeDecision({ until, today, config, season, anchor, returned = null }) {
  if (!until) return { active: false, reason: "off (no --elo-bridge-until)" };
  if (!DATE.test(until)) throw new EloBridgeError(`--elo-bridge-until must be YYYY-MM-DD, got ${JSON.stringify(until)}`);
  if (!config) throw new EloBridgeError(`--elo-bridge-until is set but there is no ${BRIDGE_CONFIG_FILE}`);
  if (config.season > Number(season)) {
    throw new EloBridgeError(`${BRIDGE_CONFIG_FILE} is anchored in season ${config.season}, this run is the earlier season ${season}`);
  }
  if (today > until) return { active: false, reason: `expired (--elo-bridge-until=${until}, run date ${today})` };
  if (!anchor) {
    return { active: false, reason: `no complete archived snapshot with the anchor's content ${config.anchorContentHash}` };
  }
  if (returned) {
    return { active: false, reason: `clubelo has caught up (${returned.snapshotId}) — the published rating wins` };
  }
  return { active: true, reason: `anchored on ${anchor.snapshotId}, results from ${config.resultsFrom}` };
}

const dayOf = (fx) => String(fx.kickoff).slice(0, 10);

// Same rule as everywhere else: a result needs BOTH goals.
const isPlayed = (fx) => fx.gh !== undefined && fx.ga !== undefined && fx.gh !== null && fx.ga !== null;

/**
 * Bridge one league: its clubs, anchored on the archive's ratings, carried
 * forward over its played matches from `resultsFrom` on. Each league is a
 * closed system with its own home advantage — what the backtest measured.
 */
export function bridgeLeague({ league, clubs, fixtures, anchorRatings, resultsFrom, resultsBefore = null }) {
  const anchor = Object.fromEntries(clubs.map((c) => [c.clubId, anchorRatings[c.clubId]]));
  for (const [clubId, r] of Object.entries(anchor)) {
    if (!Number.isFinite(r)) throw new EloBridgeError(`no anchor rating for ${clubId} in ${league}`);
  }
  const matches = fixtures
    .filter((fx) => isPlayed(fx) && dayOf(fx) >= resultsFrom && (resultsBefore === null || dayOf(fx) < resultsBefore))
    .map((fx) => ({
      id: String(fx.id), kickoff: fx.kickoff, home: fx.homeClubId, away: fx.awayClubId,
      homeGoals: fx.gh, awayGoals: fx.ga,
    }));
  const { ratings, matchCount } = bridgeRatings(anchor, matches, paramsFor(league));
  const lastKickoff = matches.reduce((max, m) => (max === null || m.kickoff > max ? m.kickoff : max), null);
  return { ratings, matchCount, matches: matches.length, lastKickoff };
}

// ---------------------------------------------------------------------------
//  WHEN IS CLUBELO BACK? (#97)
//
//  „Its content changed" is not enough: one moved value would have ended the
//  bridge, and the forecast would have dropped onto ratings that lack almost a
//  whole season. Nor can the archive prove completeness: once every club has
//  moved a little, „moved since August" says nothing about December.
//
//  The bridge itself is the yardstick — it says where clubelo should stand.
//  Compared is the mean deviation of (snapshot − bridge) from its league mean:
//  a shift of the whole league does not reach a forecast, gaps do. Measured
//  over 14 seasons (eloBridgeFit.returnBacktest, elo-bruecke.md §9): every
//  complete state lies below these values; in bl2, where hardly any cup or
//  European match interferes, 0.8 % of the states lacking three matchdays do and
//  none lacking five. BOTH leagues must pass, so bl2 carries the decision.
// ---------------------------------------------------------------------------

export const RETURN_DISTANCE = Object.freeze({ bl1: 12, bl2: 7 });

// From its second season on the bridge no longer starts ON clubelo's values, and
// even a complete state lies further away: with the limits above only 79 % of
// them would pass in the second year, 60 % in the third. Measured again
// (eloBridgeFit.returnBacktestLater, elo-bruecke.md §10): from matchday 8 on
// every complete state lies below these; of the states lacking five matchdays
// at most 1.5 % do, and one from the previous season never does.
export const RETURN_DISTANCE_LATER = Object.freeze({ bl1: 14, bl2: 11 });

/** @param {number} bridgeYear  1 = the season the anchor belongs to */
export function returnLimits(bridgeYear) {
  if (!Number.isInteger(bridgeYear) || bridgeYear < 1) throw new EloBridgeError(`bridgeYear must be a positive integer, got ${bridgeYear}`);
  return bridgeYear === 1 ? RETURN_DISTANCE : RETURN_DISTANCE_LATER;
}

/** Mean absolute deviation of (a − b) from its own mean, over the clubs of b. */
export function snapshotDistance(a, b) {
  const diffs = Object.keys(b).map((c) => a[c] - b[c]);
  const mean = diffs.reduce((x, y) => x + y, 0) / diffs.length;
  return diffs.reduce((x, y) => x + Math.abs(y - mean), 0) / diffs.length;
}

/**
 * Does this snapshot stand where the results say clubelo should stand?
 *
 * `null` = not asked: a league match was played the day before, and how fast
 * clubelo books it was never measured, so the snapshot may rightly lack it.
 *
 * @param {object} snapshot  { effectiveAt, ratings }, covering every club
 * @param {Record<string, {clubs: Array, fixtures: Array}>} seasons  per league
 * @param {number} [bridgeYear]  which season of the bridge this is
 */
export function caughtUp({ snapshot, seasons, anchorRatings, resultsFrom, bridgeYear = 1 }) {
  const limits = returnLimits(bridgeYear);
  const eve = new Date(Date.parse(`${snapshot.effectiveAt}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const leagues = Object.entries(seasons);
  if (leagues.some(([, s]) => s.fixtures.some((fx) => isPlayed(fx) && dayOf(fx) === eve))) return null;
  return leagues.every(([league, { clubs, fixtures }]) => {
    const { ratings } = bridgeLeague({
      league, clubs, fixtures, anchorRatings, resultsFrom, resultsBefore: snapshot.effectiveAt,
    });
    return snapshotDistance(snapshot.ratings, ratings) < limits[league];
  });
}

/**
 * What clubelo has published since the anchor.
 *
 * `returned` is the FIRST daily snapshot that had caught up. From then on the
 * bridge stays off: a value near the limit must not switch the basis of the
 * forecast back and forth. Only snapshots observed on their own day count — a
 * backfilled September state is complete for September and says nothing about
 * today. `newer` is the latest one, for the page to say what is going on.
 *
 * @param {Array} snapshots  complete archived snapshots, any order
 */
export function clubeloReturn({ snapshots, anchor, seasons, resultsFrom, bridgeYear = 1 }) {
  const later = snapshots
    .filter((s) => s.effectiveAt > anchor.effectiveAt && s.contentHash !== anchor.contentHash
      && String(s.observedAt).slice(0, 10) === s.effectiveAt)
    .sort((a, b) => (a.effectiveAt < b.effectiveAt ? -1 : a.effectiveAt > b.effectiveAt ? 1 : a.snapshotId < b.snapshotId ? -1 : 1));
  const returned = later.find((snapshot) =>
    caughtUp({ snapshot, seasons, anchorRatings: anchor.ratings, resultsFrom, bridgeYear }) === true) ?? null;
  return { returned, newer: later.at(-1) ?? null };
}
