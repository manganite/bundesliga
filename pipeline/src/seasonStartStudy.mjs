#!/usr/bin/env node
// Offline study behind docs/verification/saisonstart-ohne-clubelo.md (#77).
//
// Question: can season 2027/28 start without clubelo? Two things would be
// missing — how ratings pass the summer, and a start value for the clubs
// coming up from the 3. Liga, which neither the bridge nor the archive knows.
//
// Reads only committed data. No network, no writes, deterministic.
//
//   node pipeline/src/seasonStartStudy.mjs

import { readFileSync } from "node:fs";
import { bridgeDelta, bridgeRatings, expected } from "./eloBridge.mjs";
import { loadAllTraining, isClean, fitRule, fitHome, LEAGUES } from "./eloBridgeFit.mjs";
import { effectiveParams, predictMatch, tendencyOf } from "../../packages/engine/src/model.mjs";

const DATA = loadAllTraining();
const MODEL = JSON.parse(readFileSync(new URL("../../data/season-params.json", import.meta.url), "utf8")).params;
const FIRST = 2011;
const LAST = 2025;

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) * (x - m)))); };
const f1 = (x) => x.toFixed(1);

/** clubelo's value of every club of a league before its first match of the season. */
function startOf(league, season) {
  const out = {};
  for (const m of DATA[league + season]) { out[m.home] ??= m.eloHome; out[m.away] ??= m.eloAway; }
  return out;
}
const clubsOf = (season) => new Set(LEAGUES.flatMap((l) => Object.keys(startOf(l, season))));
const homeOf = (league, season, rule) => fitHome(DATA[league + season].filter(isClean), rule);

/** clubelo's value after the last matchday: its last pre-match value plus that match. */
function endOf(season, rule) {
  const out = {};
  for (const l of LEAGUES) {
    const params = { K: rule.K, a: rule.a, H: homeOf(l, season, rule) };
    for (const m of DATA[l + season]) {
      const d = bridgeDelta(params, m, m.eloHome, m.eloAway);
      out[m.home] = m.eloHome + d;
      out[m.away] = m.eloAway - d;
    }
  }
  return out;
}

/** Per season from 2012: who came up from the 3. Liga, who went down, and what clubelo gave. */
export function promotions(rule) {
  const out = {};
  for (let s = FIRST + 1; s <= LAST; s++) {
    const before = clubsOf(s - 1);
    const now = clubsOf(s);
    const bl2 = startOf("bl2", s);
    const end = endOf(s - 1, rule);
    const up = Object.keys(bl2).filter((c) => !before.has(c));
    out[s] = {
      up,
      values: up.map((c) => bl2[c]),
      down: mean(Object.keys(end).filter((c) => !now.has(c)).map((c) => end[c])),
      rest: mean(Object.keys(bl2).filter((c) => before.has(c)).map((c) => bl2[c])),
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
//  The bridge over several summers. Anchored on clubelo at a season's start,
//  then results only; every later start value for a promoted club comes from
//  `newcomer`, never from clubelo. K and a without any season the run touches,
//  H from the season before the anchor — in production nothing newer exists.
// ---------------------------------------------------------------------------

export const NEWCOMER = {
  "Mittel der Absteiger": ({ down }) => down,
  "BL2-Mittel minus Abstand": ({ rest, offset }) => rest + offset,
};

export function longRun(years, newcomer, proms) {
  const rows = [];
  for (let target = FIRST + years; target <= LAST; target++) {
    const anchor = target - years + 1;
    const touched = (k) => Number(k.slice(3)) >= anchor && Number(k.slice(3)) <= target;
    const rule = fitRule(Object.entries(DATA).filter(([k]) => !touched(k)).flatMap(([, ms]) => ms.filter(isClean)));
    const params = Object.fromEntries(LEAGUES.map((l) => [l, { K: rule.K, a: rule.a, H: homeOf(l, anchor - 1, rule) }]));
    const offset = mean(Object.entries(proms).filter(([s]) => Number(s) < anchor || Number(s) > target).map(([, p]) => p.values[0] - p.rest));

    let ratings = Object.assign({}, ...LEAGUES.map((l) => startOf(l, anchor)));
    for (let s = anchor; s <= target; s++) {
      if (s > anchor) {
        const now = clubsOf(s);
        const bl2 = Object.keys(startOf("bl2", s));
        const start = newcomer({
          down: mean(Object.keys(ratings).filter((c) => !now.has(c)).map((c) => ratings[c])),
          rest: mean(bl2.filter((c) => ratings[c] !== undefined).map((c) => ratings[c])),
          offset,
        });
        ratings = Object.fromEntries([...now].map((c) => [c, ratings[c] ?? start]));
      }
      for (const l of LEAGUES) {
        const model = effectiveParams(MODEL, { league: l });
        const frozen = startOf(l, s);
        for (const m of DATA[l + s]) {
          if (s === target) {
            const actual = tendencyOf(m.homeGoals, m.awayGoals);
            const loss = (h, a) => -Math.log(predictMatch(h, a, model).tendency[actual]);
            rows.push({
              league: l, season: s, matchday: m.matchday, home: m.home, away: m.away,
              gap: Math.abs(ratings[m.home] - ratings[m.away] - (m.eloHome - m.eloAway)),
              extra: loss(ratings[m.home], ratings[m.away]) - loss(m.eloHome, m.eloAway),
              frozenExtra: loss(frozen[m.home], frozen[m.away]) - loss(m.eloHome, m.eloAway),
            });
          }
          ratings = bridgeRatings(ratings, [m], params[l]).ratings;
        }
      }
    }
  }
  return rows;
}

/** Mean and its standard error over SEASONS, the unit that is independent. */
export function bySeason(rows, value) {
  const groups = new Map();
  for (const r of rows) groups.set(r.season, [...(groups.get(r.season) ?? []), value(r)]);
  const means = [...groups.values()].map(mean);
  return { mean: mean(means), se: sd(means) / Math.sqrt(means.length - 1), seasons: means.length };
}

function main() {
  const rule = fitRule(Object.values(DATA).flatMap((ms) => ms.filter(isClean)));

  console.log("## 1 · Der Sommer: clubelo am Saisonende gegen den nächsten Saisonstart");
  for (const l of LEAGUES) {
    const pairs = [];
    for (let s = FIRST; s < LAST; s++) {
      const end = endOf(s, rule);
      const next = Object.assign({}, ...LEAGUES.map((x) => startOf(x, s + 1)));
      for (const c of Object.keys(startOf(l, s))) if (next[c] !== undefined) pairs.push([end[c], next[c]]);
    }
    const mx = mean(pairs.map((p) => p[0]));
    const my = mean(pairs.map((p) => p[1]));
    const slope = pairs.reduce((t, [x, y]) => t + (x - mx) * (y - my), 0) / pairs.reduce((t, [x]) => t + (x - mx) * (x - mx), 0);
    const moves = pairs.map(([x, y]) => Math.abs(y - x)).sort((x, y) => x - y);
    console.log(`${l}: n=${pairs.length}  Steigung=${slope.toFixed(3)}  |Änderung| Median ${f1(moves[Math.floor(moves.length / 2)])}, Mittel ${f1(mean(moves))}, Max ${f1(moves.at(-1))}`);
  }

  const proms = promotions(rule);
  console.log("\n## 2 · Der Startwert der Aufsteiger aus der 3. Liga");
  console.log("| Saison | Aufsteiger | clubelo (je Klub gleich) | Mittel der Absteiger | BL2-Mittel der übrigen |");
  console.log("|---|---|---|---|---|");
  for (const [s, p] of Object.entries(proms)) {
    console.log(`| ${s} | ${p.up.length} | ${[...new Set(p.values.map(f1))].join(" / ")} | ${f1(p.down)} | ${f1(p.rest)} |`);
  }
  const all = Object.values(proms);
  const vsDown = all.map((p) => p.values[0] - p.down);
  const vsRest = all.map((p) => p.values[0] - p.rest);
  console.log(`clubelo − Mittel der Absteiger:  ${f1(mean(vsDown))} (Streuung ${f1(sd(vsDown))})`);
  console.log(`clubelo − BL2-Mittel der übrigen: ${f1(mean(vsRest))} (Streuung ${f1(sd(vsRest))})`);

  // Is clubelo's start value right? Points per match beyond the expectation.
  const surplus = {};
  for (let s = FIRST + 1; s <= LAST; s++) {
    const H = homeOf("bl2", s, rule);
    const up = new Set(proms[s].up);
    for (const m of DATA[`bl2${s}`]) {
      const S = m.homeGoals > m.awayGoals ? 1 : m.homeGoals < m.awayGoals ? 0 : 0.5;
      // Against clubelo's START values, so later corrections do not hide the error.
      const start = startOf("bl2", s);
      const d = S - expected(start[m.home] - start[m.away] + H);
      if (up.has(m.home) !== up.has(m.away)) (surplus[`${s}`] ??= []).push(up.has(m.home) ? d : -d);
    }
  }
  const su = Object.values(surplus).map(mean);
  // Slope of the expectation near level sides: d E / d Elo = ln(10) / 1600.
  console.log(`Aufsteiger gegen die übrigen, Ausbeute über Erwartung je Spiel (Sieg 1, Remis ½): ${mean(su).toFixed(3)} ± ${(sd(su) / Math.sqrt(su.length - 1)).toFixed(3)} (${su.length} Saisons) ≈ ${f1(mean(su) * 1600 / Math.LN10)} Elo`);

  console.log("\n## 3 · Die Brücke über mehrere Sommer, gemessen im letzten Jahr");
  console.log("Aufschlag = Log-Loss gegen clubelos eigene Werte, ×1000; ± Standardfehler über Saisons");
  console.log("| Jahre ohne clubelo | Startwert | Saisons | Fehler der Differenz BL1 / BL2 | Aufschlag | Spiele mit Aufsteigern | eingefroren ab Saisonstart |");
  console.log("|---|---|---|---|---|---|---|");
  for (const years of [1, 2, 3, 4, 5, 7]) {
    for (const [name, rule3] of Object.entries(NEWCOMER)) {
      if (years === 1 && name !== "Mittel der Absteiger") continue;
      const rows = longRun(years, rule3, proms);
      const e = bySeason(rows, (r) => r.extra * 1000);
      const z = bySeason(rows, (r) => r.frozenExtra * 1000);
      const withUp = rows.filter((r) => proms[r.season].up.includes(r.home) || proms[r.season].up.includes(r.away));
      const u = bySeason(withUp, (r) => r.extra * 1000);
      const gap = (l) => f1(mean(rows.filter((r) => r.league === l).map((r) => r.gap)));
      console.log(`| ${years} | ${years === 1 ? "—" : name} | ${e.seasons} | ${gap("bl1")} / ${gap("bl2")} | ${f1(e.mean)} ± ${f1(e.se)} | ${f1(u.mean)} ± ${f1(u.se)} | ${f1(z.mean)} ± ${f1(z.se)} |`);
    }
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").at(-1))) main();
