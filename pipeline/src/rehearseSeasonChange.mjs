#!/usr/bin/env node
// Dress rehearsal of a season change without clubelo (epic #108, item 2.4).
//
//   node pipeline/src/rehearseSeasonChange.mjs --from 2025 --out <dir>
//     THE PAST: the real change 2025/26 -> 2026/27 with the clubs that really
//     went up and down, as if clubelo had fallen silent in August 2025.
//
//   node pipeline/src/rehearseSeasonChange.mjs --from 2026 --out <dir>
//     THE FUTURE: the open rest of 2026/27 and a season 2027/28 are INVENTED
//     (drawn scores, a round-robin schedule, former bl2 clubs as newcomers). Its
//     numbers mean nothing; it exists so that everything, the test suite
//     included, can be run in the state of July 2027. One test is rightly red
//     there: the invented newcomers have no verified Kicktipp form (item 4.1).
//     With --before-switch it stops earlier: 2026/27 is over, and of 2027 only
//     the configuration is committed (June 2027, item 4.2).
//
// Everything is written to <dir>/data, which must not exist yet. The pipeline
// runs as in production, except that OpenLigaDB is replaced by the seasons
// above and clubelo must not be contacted.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runUpdate, LEAGUES } from "./update.mjs";
import { knownShortNames, resolveClub } from "./clubMapping.mjs";
import { rankTable, buildTable } from "../../packages/engine/src/ranking.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = async (...p) => JSON.parse(await fs.readFile(path.join(...p), "utf8"));
const write = async (file, o) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(o, null, 2)}\n`);
};
const plusDays = (iso, n) => new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// clubId -> the short name OpenLigaDB sends, found through the real resolver.
const SHORT = {};
for (const s of knownShortNames()) SHORT[resolveClub({ teamId: 0, teamName: s, shortName: s }).clubId] ??= s;

/** The committed season as OpenLigaDB sent it, with results up to and including `until`. */
function asOpenLigaDb(season, league, until) {
  const club = Object.fromEntries(season.clubs.map((c) => [c.clubId, c]));
  const team = (id) => ({ teamId: Number(club[id].openLigaDbId), teamName: club[id].name, shortName: SHORT[id] });
  return season.fixtures.map((f) => {
    const played = f.gh != null && f.kickoff.slice(0, 10) <= until;
    return {
      matchID: Number(f.id), leagueSeason: Number(season.season), leagueName: `${league} ${season.season} (Generalprobe)`,
      group: { groupOrderID: f.matchday }, matchDateTimeUTC: f.kickoff, team1: team(f.homeClubId), team2: team(f.awayClubId),
      matchIsFinished: played, matchResults: played ? [{ resultTypeID: 2, pointsTeam1: f.gh, pointsTeam2: f.ga }] : [],
    };
  });
}

// ---------------------------------------------------------------------------
//  The invented part. A small deterministic generator: same command, same data.
// ---------------------------------------------------------------------------
let state = 20270701;
const draw = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
const goals = (home) => { const x = draw(); return home ? (x < 0.24 ? 0 : x < 0.58 ? 1 : x < 0.82 ? 2 : 3) : (x < 0.31 ? 0 : x < 0.67 ? 1 : x < 0.88 ? 2 : 3); };

function finish(season) {
  return { ...season, fixtures: season.fixtures.map((f) => (f.gh != null ? f : { ...f, finished: true, gh: goals(true), ga: goals(false) })) };
}

function schedule(clubs, year, league, firstDay) {
  const n = clubs.length;
  const rounds = [];
  const ring = clubs.map((c) => c.clubId);
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) pairs.push((r + i) % 2 ? [ring[i], ring[n - 1 - i]] : [ring[n - 1 - i], ring[i]]);
    rounds.push(pairs);
    ring.splice(1, 0, ring.pop());
  }
  const all = [...rounds, ...rounds.map((p) => p.map(([h, a]) => [a, h]))];
  return all.flatMap((pairs, r) => pairs.map(([homeClubId, awayClubId], i) => ({
    id: String(Number(`${year % 100}${league === "bl1" ? 1 : 2}${String(r + 1).padStart(2, "0")}${i}`)),
    matchday: r + 1, kickoff: `${plusDays(firstDay, r * 7 + (r > 16 ? 21 : 0) + (i > 6 ? 1 : 0))}T13:30:00Z`, homeClubId, awayClubId,
    homeName: clubs.find((c) => c.clubId === homeClubId).name, awayName: clubs.find((c) => c.clubId === awayClubId).name, finished: false,
  })));
}

function inventNext(old, config, year) {
  const table = Object.fromEntries(LEAGUES.map((l) => {
    const c = config.leagues[l];
    const played = old[l].fixtures.map((f) => ({ home: f.homeClubId, away: f.awayClubId, homeGoals: f.gh, awayGoals: f.ga }));
    const rules = { pointsForWin: c.pointsForWin, pointsForDraw: c.pointsForDraw, criteria: c.tiebreakCriteria };
    return [l, rankTable(buildTable(old[l].clubs.map((x) => x.clubId), played, rules), played, { ...rules, inSeason: false }).map((r) => r.clubId)];
  }));
  const club = Object.fromEntries(LEAGUES.flatMap((l) => old[l].clubs).map((c) => [c.clubId, c]));
  const present = new Set(Object.keys(club));
  const newcomers = ["Duisburg", "Rostock", "Ingolstadt"].filter((c) => !present.has(c)).map((clubId, i) => ({ clubId, name: clubId, openLigaDbId: String(90001 + i) }));
  if (newcomers.length !== 3) throw new Error("the invented newcomers must not play in the old season");
  const clubs = {
    bl1: [...table.bl1.slice(0, 16), ...table.bl2.slice(0, 2)].map((c) => club[c]),
    bl2: [...table.bl2.slice(2, 15), ...table.bl1.slice(16)].map((c) => club[c]).concat(newcomers),
  };
  const first = { bl1: `${year}-08-20`, bl2: `${year}-08-06` };
  return Object.fromEntries(LEAGUES.map((l) => [l, { ...old[l], season: year, clubs: clubs[l], fixtures: schedule(clubs[l], year, l, first[l]) }]));
}

// ---------------------------------------------------------------------------

async function main(argv) {
  const flag = (name) => { const i = argv.indexOf(`--${name}`); return i === -1 ? null : argv[i + 1]; };
  const from = Number(flag("from"));
  if (![2025, 2026].includes(from) || !flag("out")) throw new Error("usage: --from 2025|2026 --out <dir> [--before-switch]");
  const dataDir = path.join(path.resolve(flag("out")), "data");
  if (await fs.access(dataDir).then(() => true, () => false)) throw new Error(`${dataDir} exists already`);
  const src = path.join(ROOT, "data");
  const past = from === 2025;
  const seasonOf = async (y) => Object.fromEntries(await Promise.all(LEAGUES.map(async (l) => [l, await read(src, "seasons", String(y), l, "season.json")])));

  await fs.cp(src, dataDir, { recursive: true });
  const seasons = { [from]: await seasonOf(from) };
  if (past) {
    // As if nothing after the start of 2025/26 had ever been published.
    // The frozen curve of 2025/26 stays: it starts on that very anchor, and
    // recomputing its 70 points would take minutes for the same bytes.
    for (const y of [2025, 2026]) {
      for (const l of LEAGUES) {
        const dir = path.join(dataDir, "seasons", String(y), l);
        for (const f of await fs.readdir(dir)) if (y !== 2025 || f !== "timeline-frozen.json") await fs.rm(path.join(dir, f));
      }
    }
    seasons[2026] = await seasonOf(2026);
    const index = await read(src, "ratings", "index.json");
    const start = LEAGUES.flatMap((l) => seasons[2025][l].fixtures.map((f) => f.kickoff.slice(0, 10))).sort()[0];
    const kept = index.snapshots.filter((m) => m.effectiveAt <= start);
    await write(path.join(dataDir, "ratings", "index.json"), { ...index, snapshots: kept });
    await write(path.join(dataDir, "elo-bridge.json"), { schemaVersion: 1, season: 2025, anchorContentHash: kept.sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt)).at(-1).contentHash, resultsFrom: start });
  } else {
    seasons[2026] = Object.fromEntries(Object.entries(seasons[2026]).map(([l, s]) => [l, finish(s)]));
    const config = await read(src, "seasons", "2026", "config.json");
    seasons[2027] = inventNext(seasons[2026], config, 2027);
    await write(path.join(dataDir, "seasons", "2027", "config.json"), { ...config, season: 2027, label: "2027/28" });
  }

  const step = async (label, season, day) => {
    const t = Date.now();
    const log = [];
    const r = await runUpdate({
      dataDir, now: new Date(`${day}T04:00:00.000Z`), fetchRatings: false, eloBridgeUntil: "2099-06-30", log: (m) => log.push(m),
      fetchJson: async (url) => {
        const m = url.match(/getmatchdata\/(bl1|bl2)(?:\/(\d+))?$/);
        if (!m || (m[2] && Number(m[2]) !== season)) throw new Error(`unexpected request ${url}`);
        const raw = asOpenLigaDb(seasons[season][m[1]], m[1], plusDays(day, -1));
        return m[2] ? raw : raw.slice(0, 9);
      },
      fetchText: async (url) => { throw new Error(`clubelo must not be contacted: ${url}`); },
    });
    const notable = log.filter((m) => /carried through|timeline skipped|gap\(s\)/.test(m));
    console.log(`${day}  ${label}: ${r.changed ? r.changes.length + " Dateien geändert" : "nichts geändert"} (${((Date.now() - t) / 1000).toFixed(0)} s)`);
    for (const m of notable) console.log(`            ${m}`);
    return r;
  };

  const next = from + 1;
  const last = LEAGUES.flatMap((l) => seasons[from][l].fixtures.map((f) => f.kickoff)).sort().at(-1);
  const firstOf = (l) => seasons[next][l].fixtures.filter((f) => f.matchday === 1).map((f) => f.kickoff).sort();
  await step(`Saison ${from} zu Ende`, from, plusDays(last, 2));
  if (argv.includes("--before-switch")) return void console.log(`Daten: ${dataDir}`);
  await step(`Umschalten auf ${next}, noch kein Spiel`, next, `${next}-07-20`);
  const again = await step("derselbe Tag noch einmal", next, `${next}-07-20`);
  if (again.changed) throw new Error(`a rerun changed: ${again.changes.join(", ")}`);
  if (past) {
    await step("nach dem 1. Spieltag der BL2", next, plusDays(firstOf("bl2").at(-1), 1));
    await step("nach dem 1. Spieltag der BL1", next, plusDays(firstOf("bl1").at(-1), 1));
  }

  // Every club has a forecast, a pre-match rating for each open match, and a season start.
  for (const l of LEAGUES) {
    const dir = path.join(dataDir, "seasons", String(next), l);
    const [o, pm, fz] = [await read(dir, "outlook.json"), await read(dir, "prematch.json"), await read(dir, "timeline-frozen.json")];
    const ok = Object.keys(o.ratings).length === 18 && pm.entries.length === 306 && pm.gaps.length === 0 && fz.points[0].matchday === 0;
    console.log(`${l} ${next}: ${Object.keys(o.ratings).length} Klubs, ${pm.entries.length} Pre-Match-Einträge, ${pm.gaps.length} Lücken, eingefrorene Kurve ab Spieltag ${fz.points[0].matchday}${ok ? "" : "  ← FEHLT ETWAS"}`);
    if (!ok) process.exitCode = 1;
  }
  console.log(`Daten: ${dataDir}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
