// How the bridge's parameters are estimated from the committed training data
// (docs/verification/elo-bruecke.md §2). Shared by the study
// (eloBridgeStudy.mjs) and by the test that recomputes BRIDGE_PARAMS, so the
// committed constants and the published figures come from ONE procedure.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { bridgeDelta, bridgeRatings, expected } from "./eloBridge.mjs";
import { snapshotDistance } from "./eloBridgeRun.mjs";

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data");
export const LEAGUES = ["bl1", "bl2"];
export const SEASONS = Array.from({ length: 15 }, (_, i) => 2011 + i);

// A match counts as "clean" when both clubs' ratings moved by exactly opposite
// amounts until their next league match: then nothing else (cup, Europe)
// happened in between, and the change is this match's update alone.
const CLEAN_TOLERANCE = 0.01;

const score = (m) => (m.homeGoals > m.awayGoals ? 1 : m.homeGoals < m.awayGoals ? 0 : 0.5);
const margin = (m) => Math.abs(m.homeGoals - m.awayGoals);

/**
 * One training season with each match's observed rating change per club
 * (dHome, dAway: the pre-match value at the club's next league match minus
 * this one; null for its last match). Matches are in the bridge's canonical
 * shape plus eloHome/eloAway.
 */
export function loadTrainingSeason(league, season, dataDir = DATA) {
  const res = JSON.parse(readFileSync(`${dataDir}/training/results/${league}-${season}.json`, "utf8"));
  const elo = JSON.parse(readFileSync(`${dataDir}/ratings/training-elo/${league}-${season}.json`, "utf8"));
  const matches = res.matches
    .filter((m) => m.homeGoals != null && elo.ratings[m.id])
    .map((m) => ({
      id: m.id, kickoff: m.date, matchday: m.matchday, home: m.home, away: m.away,
      homeGoals: m.homeGoals, awayGoals: m.awayGoals,
      eloHome: elo.ratings[m.id].eloHome, eloAway: elo.ratings[m.id].eloAway,
    }))
    .sort((x, y) => (x.kickoff !== y.kickoff ? (x.kickoff < y.kickoff ? -1 : 1) : x.id < y.id ? -1 : 1));
  const byClub = new Map();
  for (const m of matches) {
    for (const side of ["home", "away"]) {
      if (!byClub.has(m[side])) byClub.set(m[side], []);
      byClub.get(m[side]).push({ m, side });
    }
  }
  const pre = ({ m, side }) => (side === "home" ? m.eloHome : m.eloAway);
  for (const list of byClub.values()) {
    list.forEach((entry, i) => {
      entry.m[entry.side === "home" ? "dHome" : "dAway"] = list[i + 1] ? pre(list[i + 1]) - pre(entry) : null;
    });
  }
  return matches;
}

export const isClean = (m) =>
  m.dHome != null && m.dAway != null && Math.abs(m.dHome + m.dAway) < CLEAN_TOLERANCE;

function sse(set, p, H) {
  const params = { ...p, H };
  let s = 0;
  for (const m of set) {
    const r = m.dHome - bridgeDelta(params, m, m.eloHome, m.eloAway);
    s += r * r; // not `** 2`: pow is not bit-stable across Node versions (eloBridge.mjs)
  }
  return s;
}

/** K, a and a home advantage, on a grid of integer H with closed-form K and a. */
export function fitRule(set) {
  let best = null;
  for (let H = 30; H <= 100; H += 1) {
    let sxy = 0, sxx = 0;
    for (const m of set) {
      if (margin(m)) continue;
      const x = 0.5 - expected(m.eloHome - m.eloAway + H);
      sxy += x * m.dHome; sxx += x * x;
    }
    const K = sxy / sxx;
    let ay = 0, ax = 0;
    for (const m of set) {
      if (!margin(m)) continue;
      const x = K * Math.sqrt(margin(m)) * (score(m) - expected(m.eloHome - m.eloAway + H));
      ay += x * m.dHome; ax += x * x;
    }
    const p = { K, a: ay / ax };
    const e = sse(set, p, H);
    if (!best || e < best.sse) best = { ...p, H, sse: e, rmse: Math.sqrt(e / set.length), n: set.length };
  }
  return best;
}

/** The home advantage for given K and a, on a grid of integer H. */
export function fitHome(set, p) {
  let best = null;
  for (let H = 20; H <= 110; H += 1) {
    const e = sse(set, p, H);
    if (!best || e < best.sse) best = { H, sse: e };
  }
  return best.H;
}

/** Every training season, keyed "bl12011" … "bl22025". */
export function loadAllTraining(dataDir = DATA) {
  const data = {};
  for (const l of LEAGUES) for (const s of SEASONS) data[`${l}${s}`] = loadTrainingSeason(l, s, dataDir);
  return data;
}

/**
 * How far a clubelo state lies from the bridge, by what the state lacks (#97,
 * elo-bruecke.md §9). Per season 2012–2025 and league, anchored before matchday
 * 1, parameters fitted without that season: the distance after each matchday
 * from 8 on, for the complete state, for states lacking the last k matchdays,
 * and for a source that resumed without catching up (only the last 3).
 *
 * @returns {Record<string, Record<string, number[]>>}  league -> state -> distances
 */
export function returnBacktest(data = loadAllTraining()) {
  const out = {};
  for (const s of SEASONS.slice(1)) {
    const p = fitRule(Object.entries(data).filter(([k]) => !k.endsWith(String(s))).flatMap(([, ms]) => ms.filter(isClean)));
    for (const l of LEAGUES) {
      const ms = data[`${l}${s}`];
      const params = { K: p.K, a: p.a, H: fitHome(data[`${l}${s - 1}`].filter(isClean), p) };
      // clubelo after matchday M = its pre-match value at matchday M + 1.
      const after = Array.from({ length: 34 }, () => ({}));
      for (const m of ms) {
        after[m.matchday - 1][m.home] = m.eloHome;
        after[m.matchday - 1][m.away] = m.eloAway;
      }
      const put = (state, v) => ((out[l] ??= {})[state] ??= []).push(v);
      let bridge = after[0];
      for (let M = 1; M <= 33; M++) {
        bridge = bridgeRatings(bridge, ms.filter((m) => m.matchday === M), params).ratings;
        if (M < 8) continue;
        put("complete", snapshotDistance(after[M], bridge));
        for (const k of [1, 2, 3, 5, 8]) if (M > k) put(`lacks ${k}`, snapshotDistance(after[M - k], bridge));
        const resumed = Object.fromEntries(Object.keys(bridge).map((c) => [c, after[0][c] + after[M][c] - after[M - 3][c]]));
        put("resumed", snapshotDistance(resumed, bridge));
      }
    }
  }
  return out;
}
