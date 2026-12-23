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
 *   configuration of another season -> fails: the bridge never crosses a season (#77)
 *   run date after the switch      -> off, said in the log (the forecast falls back to the archive)
 *   anchor with OTHER content      -> off: clubelo has published something new, and that wins
 *   otherwise                      -> on
 *
 * Expiry turns the bridge OFF rather than failing the run on purpose: failing
 * would stop the league results too, which is exactly what Brief 34 exists to
 * prevent. The status line then shows the archive's date again — honestly.
 */
export function bridgeDecision({ until, today, config, season, anchor }) {
  if (!until) return { active: false, reason: "off (no --elo-bridge-until)" };
  if (!DATE.test(until)) throw new EloBridgeError(`--elo-bridge-until must be YYYY-MM-DD, got ${JSON.stringify(until)}`);
  if (!config) throw new EloBridgeError(`--elo-bridge-until is set but there is no ${BRIDGE_CONFIG_FILE}`);
  if (config.season !== Number(season)) {
    throw new EloBridgeError(
      `${BRIDGE_CONFIG_FILE} is for season ${config.season}, this run is season ${season} — `
        + "the bridge does not cross a season boundary (see #77)",
    );
  }
  if (today > until) return { active: false, reason: `expired (--elo-bridge-until=${until}, run date ${today})` };
  if (!anchor) return { active: false, reason: "no complete archived snapshot to anchor on" };
  if (anchor.contentHash !== config.anchorContentHash) {
    return {
      active: false,
      reason: `clubelo content changed (archive ${anchor.contentHash}, bridge anchored on ${config.anchorContentHash}) — the published rating wins`,
    };
  }
  return { active: true, reason: `anchored on ${anchor.snapshotId}, results from ${config.resultsFrom}` };
}

// Same rule as everywhere else: a result needs BOTH goals.
const isPlayed = (fx) => fx.gh !== undefined && fx.ga !== undefined && fx.gh !== null && fx.ga !== null;

/**
 * Bridge one league: its clubs, anchored on the archive's ratings, carried
 * forward over its played matches from `resultsFrom` on. Each league is a
 * closed system with its own home advantage — what the backtest measured.
 */
export function bridgeLeague({ league, clubs, fixtures, anchorRatings, resultsFrom }) {
  const anchor = Object.fromEntries(clubs.map((c) => [c.clubId, anchorRatings[c.clubId]]));
  for (const [clubId, r] of Object.entries(anchor)) {
    if (!Number.isFinite(r)) throw new EloBridgeError(`no anchor rating for ${clubId} in ${league}`);
  }
  const matches = fixtures
    .filter((fx) => isPlayed(fx) && String(fx.kickoff).slice(0, 10) >= resultsFrom)
    .map((fx) => ({
      id: String(fx.id), kickoff: fx.kickoff, home: fx.homeClubId, away: fx.awayClubId,
      homeGoals: fx.gh, awayGoals: fx.ga,
    }));
  const { ratings, matchCount } = bridgeRatings(anchor, matches, paramsFor(league));
  const lastKickoff = matches.reduce((max, m) => (max === null || m.kickoff > max ? m.kickoff : max), null);
  return { ratings, matchCount, matches: matches.length, lastKickoff };
}
