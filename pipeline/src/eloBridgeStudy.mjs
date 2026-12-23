#!/usr/bin/env node
// Offline study behind docs/verification/elo-bruecke.md.
//
// Question: if clubelo stays unreachable, how well does a league-only Elo
// bridge (start from the last clubelo value, update from OpenLigaDB results)
// track the real clubelo series — compared with today's behaviour, which
// freezes every rating at the last archived snapshot?
//
// Reads only committed data (data/training/results, data/ratings/training-elo).
// No network, no writes. Deterministic: same data, same numbers.
//
//   node pipeline/src/eloBridgeStudy.mjs [--anchor-matchday 1]

import { bridgeRatings } from "./eloBridge.mjs";
import { loadAllTraining, isClean, fitRule, fitHome, returnBacktest, returnBacktestLater, SEASONS, LEAGUES } from "./eloBridgeFit.mjs";
import { RETURN_DISTANCE, RETURN_DISTANCE_LATER } from "./eloBridgeRun.mjs";

function main(argv) {
  const i = argv.indexOf("--anchor-matchday");
  const anchorMatchday = i >= 0 ? Number(argv[i + 1]) : 1;

  const data = loadAllTraining();
  const cleanIn = (pred) =>
    Object.entries(data).filter(([k]) => pred(k)).flatMap(([, ms]) => ms.filter(isClean));

  const all = cleanIn(() => true);
  const rule = fitRule(all);
  console.log("## Update-Regel (alle sauberen Spiele 2011–2025)");
  console.log(`n=${rule.n}  K=${rule.K.toFixed(2)}  a=${rule.a.toFixed(3)}  H=${rule.H}  RMSE=${rule.rmse.toFixed(2)} Elo`);

  // Backtest: for each target season, fit the rule WITHOUT that season and the
  // home advantage on the PREVIOUS season only — nothing from the future leaks in.
  const horizons = [5, 10, 15, 20, 25, 30, 34].filter((k) => k > anchorMatchday);
  const err = { bridge: {}, frozen: {}, bridgeGap: {}, frozenGap: {} };
  const add = (o, k, v) => (o[k] ??= []).push(v);
  const finals = [];
  for (const s of SEASONS.slice(1)) {
    const p = fitRule(cleanIn((k) => !k.endsWith(String(s))));
    for (const l of LEAGUES) {
      const H = fitHome(data[`${l}${s - 1}`].filter(isClean), p);
      const params = { K: p.K, a: p.a, H };
      const anchor = {};
      for (const m of data[`${l}${s}`]) {
        if (m.matchday <= anchorMatchday) continue;
        anchor[m.home] ??= m.eloHome;
        anchor[m.away] ??= m.eloAway;
      }
      let bridge = { ...anchor };
      const last = { b: 0, f: 0, n: 0 };
      for (const m of data[`${l}${s}`]) {
        if (m.matchday <= anchorMatchday) continue;
        const eb = [bridge[m.home] - m.eloHome, bridge[m.away] - m.eloAway];
        const ef = [anchor[m.home] - m.eloHome, anchor[m.away] - m.eloAway];
        for (const e of eb) add(err.bridge, m.matchday, Math.abs(e));
        for (const e of ef) add(err.frozen, m.matchday, Math.abs(e));
        add(err.bridgeGap, m.matchday, Math.abs(eb[0] - eb[1]));
        add(err.frozenGap, m.matchday, Math.abs(ef[0] - ef[1]));
        if (m.matchday === 34) {
          last.b += Math.abs(eb[0] - eb[1]); last.f += Math.abs(ef[0] - ef[1]); last.n++;
        }
        // One step of the SAME function the pipeline runs (eloBridge.mjs).
        bridge = bridgeRatings(bridge, [m], params).ratings;
      }
      finals.push({ key: `${l} ${s}/${String(s + 1).slice(2)}`, H, bridge: last.b / last.n, frozen: last.f / last.n });
    }
  }

  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const p90 = (a) => [...a].sort((x, y) => x - y)[Math.floor(0.9 * (a.length - 1))];
  console.log(`\n## Rückwirkender Test, Anker nach Spieltag ${anchorMatchday}, Saisons 2012–2025, beide Ligen`);
  console.log("| Spieltag | Klub: Brücke (Mittel / p90) | Klub: eingefroren (Mittel / p90) | Differenz: Brücke | Differenz: eingefroren |");
  console.log("|---|---|---|---|---|");
  for (const k of horizons) {
    console.log(
      `| ${k} | ${mean(err.bridge[k]).toFixed(1)} / ${p90(err.bridge[k]).toFixed(1)} | ` +
        `${mean(err.frozen[k]).toFixed(1)} / ${p90(err.frozen[k]).toFixed(1)} | ` +
        `${mean(err.bridgeGap[k]).toFixed(1)} | ${mean(err.frozenGap[k]).toFixed(1)} |`,
    );
  }
  console.log("\n## Fehler der Elo-Differenz am 34. Spieltag je Saison");
  console.log("| Saison | H (Vorsaison) | Brücke | eingefroren |");
  console.log("|---|---|---|---|");
  for (const f of finals) console.log(`| ${f.key} | ${f.H} | ${f.bridge.toFixed(1)} | ${f.frozen.toFixed(1)} |`);

  // §9: does the distance to the bridge tell a complete clubelo state from one
  // that lacks matchdays? The limits are RETURN_DISTANCE.
  console.log("\n## Rückkehr von clubelo: Abstand zur Brücke je Stand (ab Spieltag 8)");
  console.log("| Liga | Stand | n | min | max | unter der Schwelle |");
  console.log("|---|---|---|---|---|---|");
  const LABEL = (k) => (k === "complete" ? "vollständig" : k === "resumed" ? "nur die letzten 3" : `ohne die letzten ${k.slice(6)}`);
  for (const [l, states] of Object.entries(returnBacktest(data))) {
    for (const [k, v] of Object.entries(states)) {
      const below = v.filter((x) => x < RETURN_DISTANCE[l]).length;
      console.log(`| ${l} (${RETURN_DISTANCE[l]}) | ${LABEL(k)} | ${v.length} | ${Math.min(...v).toFixed(1)} | ${Math.max(...v).toFixed(1)} | ${(100 * below / v.length).toFixed(1)} % |`);
    }
  }

  // §10: the same for a bridge that has crossed summers.
  const passes = (r) => LEAGUES.every((l) => r.distance[l] < RETURN_DISTANCE_LATER[l]);
  const PARTS = [["0–3", 0, 3], ["4–7", 4, 7], ["8–33", 8, 33]];
  console.log(`\n## Rückkehr ab dem zweiten Brückenjahr: Anteil unter ${RETURN_DISTANCE_LATER.bl1} (BL1) und ${RETURN_DISTANCE_LATER.bl2} (BL2)`);
  console.log(`| Jahr | Stand | ${PARTS.map(([n]) => `Spieltag ${n}`).join(" | ")} | größter Abstand ab Spieltag 8, BL1 / BL2 |`);
  console.log("|---|---|---|---|---|---|");
  for (const years of [2, 3, 4]) {
    const rows = returnBacktestLater(years, data);
    for (const state of [...new Set(rows.map((r) => r.state))]) {
      const of = (lo, hi) => rows.filter((r) => r.state === state && r.matchday >= lo && r.matchday <= hi);
      const share = ([, lo, hi]) => `${(100 * of(lo, hi).filter(passes).length / of(lo, hi).length).toFixed(1)} %`;
      const max = LEAGUES.map((l) => Math.max(...of(8, 33).map((r) => r.distance[l])).toFixed(1)).join(" / ");
      const label = state === "complete" ? "vollständig" : `ohne die letzten ${state.slice(6)}`;
      console.log(`| ${years} | ${label} | ${PARTS.map(share).join(" | ")} | ${max} |`);
    }
  }
}

main(process.argv.slice(2));
