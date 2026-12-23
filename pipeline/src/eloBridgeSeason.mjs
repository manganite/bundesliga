// The state the bridge starts a season from (epic #108, item 2.1).
//
// data/elo-bridge.json names ONE anchor and the season it belongs to, and it is
// not rewritten when a season changes. In that season the bridge starts on the
// anchor itself. In a later one it starts on what follows from the anchor: every
// season in between played to its end over the committed results, then carried
// over the summer (seasonCarry.mjs). Recomputed on every run, never stored (D5).

import fs from "node:fs/promises";
import path from "node:path";
import { EloBridgeError } from "./eloBridgeRun.mjs";
import { carryIntoSeason, endOfSeason, SeasonCarryError } from "./seasonCarry.mjs";

const LEAGUES = ["bl1", "bl2"];
const idsOf = (seasons) => Object.fromEntries(LEAGUES.map((l) => [l, seasons[l].clubs.map((c) => c.clubId)]));
const daysOf = (seasons) => LEAGUES.flatMap((l) => seasons[l].fixtures.map((f) => String(f.kickoff).slice(0, 10))).sort();

/** A committed season as the pipeline wrote it, both leagues. */
export async function readCommittedSeason(dataDir, season) {
  const out = {};
  for (const l of LEAGUES) {
    const file = path.join(dataDir, "seasons", String(season), l, "season.json");
    try {
      out[l] = JSON.parse(await fs.readFile(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      throw new EloBridgeError(`the bridge has to pass season ${season}, but ${file} does not exist`);
    }
  }
  return out;
}

/** The clubs the ANCHOR has to cover: those of its own season, not of today's. */
export async function anchorClubIds({ config, season, seasons, loadSeason }) {
  const own = Number(season) === config.season ? seasons : await loadSeason(config.season);
  return Object.values(idsOf(own)).flat();
}

/**
 * @param {object} input.config     data/elo-bridge.json
 * @param {number} input.season     the season of this run
 * @param {object} input.seasons    this run's fetched season, per league
 * @param {Record<string, number>} input.anchorRatings
 * @param {(season: number) => Promise<object>} input.loadSeason
 * @param {(at: {seasons: object, base: object, before: string}) => Promise<object|null>} [input.returnedDuring]
 *   the snapshot with which clubelo came back during a season already over, if it
 *   did. Then nothing is carried: a bridge that has ended stays ended, over the
 *   summer too, instead of starting again on an anchor that is a year older.
 * @returns {Promise<{ ratings: Record<string, number>, resultsFrom: string, bridgeYear: number,
 *   matchCount: Record<string, number>, asOf: string|null,
 *   carried: { through: number, newcomers: string[], startValue: number|null }|null,
 *   returned?: object }>}
 *   resultsFrom: the first day whose results THIS season's bridge books;
 *   matchCount: results a club's start value already rests on beyond the anchor
 */
export async function seasonBase({ config, season, seasons, anchorRatings, loadSeason, returnedDuring = async () => null }) {
  const current = Number(season);
  if (current < config.season) {
    throw new EloBridgeError(`the bridge is anchored in season ${config.season}, this run is the earlier season ${current}`);
  }
  let base = {
    ratings: anchorRatings,
    resultsFrom: config.resultsFrom,
    bridgeYear: 1,
    matchCount: {},
    asOf: null,
    carried: null,
  };
  let played = current === config.season ? seasons : await loadSeason(config.season);
  for (let y = config.season; y < current; y++) {
    const next = y + 1 === current ? seasons : await loadSeason(y + 1);
    // Asked before the season has to be complete: without a bridge there is
    // nothing to carry, and nothing to complete it for.
    const returned = await returnedDuring({ seasons: played, base, before: daysOf(next)[0] });
    if (returned) return { ...base, returned };
    let end;
    try {
      end = endOfSeason({ seasons: played, anchorRatings: base.ratings, resultsFrom: base.resultsFrom });
    } catch (e) {
      if (!(e instanceof SeasonCarryError)) throw e;
      // Once OpenLigaDB has switched, no scheduled run fetches the old season
      // again: this does not heal itself, so it says what does.
      throw new EloBridgeError(
        `season ${y} cannot be carried into ${y + 1} — ${e.message}. Complete it once by hand: `
          + `node pipeline/src/cli.mjs --data-dir data --season ${y} --no-ratings-fetch --elo-bridge-until <date>`,
      );
    }
    const over = carryIntoSeason({ ratings: end, next: idsOf(next) });
    const days = daysOf(played);
    base = {
      ratings: over.ratings,
      resultsFrom: daysOf(next)[0],
      bridgeYear: base.bridgeYear + 1,
      matchCount: Object.fromEntries(Object.keys(over.ratings).map((c) => {
        const own = LEAGUES.flatMap((l) => played[l].fixtures).filter((f) => f.homeClubId === c || f.awayClubId === c).length;
        return [c, over.came.includes(c) ? 0 : (base.matchCount[c] ?? 0) + own];
      })),
      asOf: new Date(Date.parse(`${days.at(-1)}T00:00:00Z`) + 86400000).toISOString().slice(0, 10),
      carried: { through: y, newcomers: over.came, startValue: over.startValue },
    };
    played = next;
  }
  return base;
}
