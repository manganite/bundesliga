import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { runUpdate } from "../src/update.mjs";
import { appendSnapshot, readIndex, resolveArchiveBase, contentHash } from "../src/snapshots.mjs";
import { seasonBase, readCommittedSeason } from "../src/eloBridgeSeason.mjs";
import { bridgeLeague } from "../src/eloBridgeRun.mjs";

// ============================================================================
//  The bridge crosses a season boundary (epic #108, items 2.1 and 2.2), through
//  the whole pipeline.
//
//  A small world: two leagues of four. After 2026 Leipzig goes down and Schalke
//  up; Karlsruhe leaves the two leagues and Rostock arrives, a club neither the
//  archive nor the bridge has ever rated.
// ============================================================================

const TEAMS = {
  Bayern: 40, Dortmund: 7, Leverkusen: 6, Leipzig: 1635, Schalke: 9, Hertha: 54, Nürnberg: 18, Karlsruhe: 15, Rostock: 31,
};
const CLUBS = {
  2026: { bl1: ["Bayern", "Dortmund", "Leverkusen", "Leipzig"], bl2: ["Schalke", "Hertha", "Nürnberg", "Karlsruhe"] },
  2027: { bl1: ["Bayern", "Dortmund", "Leverkusen", "Schalke"], bl2: ["Leipzig", "Hertha", "Nürnberg", "Rostock"] },
};
const ANCHOR = { Bayern: 2000, Dortmund: 1830, Leverkusen: 1800, Leipzig: 1760, Schalke: 1520, Hertha: 1460, Nürnberg: 1458, Karlsruhe: 1436 };
const ROUNDS = [[[0, 1], [2, 3]], [[0, 2], [3, 1]], [[0, 3], [1, 2]], [[1, 0], [3, 2]], [[2, 0], [1, 3]], [[3, 0], [2, 1]]];
const DAYS = ["08-14", "08-21", "08-28", "09-18", "09-25", "10-02"];

/** OpenLigaDB as it stands with `played` rounds of `season` finished. */
function source(season, played) {
  const raw = (league) => ROUNDS.flatMap((round, r) => round.map(([h, a], j) => {
    const team = (i) => { const c = CLUBS[season][league][i]; return { teamId: TEAMS[c], teamName: c, shortName: c }; };
    return {
      matchID: Number(`${season}${league === "bl1" ? 1 : 2}${r}${j}`), leagueSeason: season, leagueName: `Test ${season}`,
      group: { groupOrderID: r + 1 }, matchDateTimeUTC: `${season}-${DAYS[r]}T15:30:00Z`,
      team1: team(h), team2: team(a), matchIsFinished: r < played,
      matchResults: r < played ? [{ resultTypeID: 2, pointsTeam1: (r + j) % 3, pointsTeam2: r % 2 }] : [],
    };
  }));
  return async (url) => {
    if (/getmatchdata\/bl1$/.test(url)) return raw("bl1").slice(0, 2);
    const [, league, s] = url.match(/getmatchdata\/(bl1|bl2)\/(\d+)/);
    assert.equal(Number(s), season);
    return raw(league);
  };
}

async function makeWorld() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "bl-wechsel-"));
  const league = {
    clubCount: 4, matchdayCount: 6, pointsForWin: 3, pointsForDraw: 1,
    tiebreakCriteria: ["goalDifference", "goalsFor", "h2hAggregate", "h2hAwayGoals", "awayGoals"],
    targets: { meister: { places: 1, from: 1, to: 1, label: "Meister" }, abstieg: { places: 1, from: 4, to: 4, label: "Abstieg" } },
    playoffPlaces: [],
  };
  for (const season of [2026, 2027]) {
    await fs.mkdir(path.join(dataDir, "seasons", String(season)), { recursive: true });
    await fs.writeFile(path.join(dataDir, "seasons", String(season), "config.json"),
      JSON.stringify({ season, leagues: { bl1: league, bl2: league }, relegationPlayoff: { exists: false } }));
  }
  await fs.writeFile(path.join(dataDir, "season-params.json"), JSON.stringify({ procedureVersion: "test", params: {} }));
  await fs.writeFile(path.join(dataDir, "elo-bridge.json"),
    JSON.stringify({ schemaVersion: 1, season: 2026, anchorContentHash: contentHash(ANCHOR), resultsFrom: "2026-08-14" }));
  await appendSnapshot(resolveArchiveBase(dataDir, {}), {
    source: "clubelo", observedAt: "2026-08-10T04:00:00.000Z", effectiveAt: "2026-08-10", ratings: ANCHOR,
  });
  return dataDir;
}

const run = (dataDir, season, played, day, extra = {}) => runUpdate({
  dataDir, fetchJson: source(season, played), now: new Date(`${day}T04:00:00.000Z`), fetchRatings: false,
  fetchText: async (u) => { throw new Error(`clubelo must not be contacted: ${u}`); },
  eloBridgeUntil: "2028-06-30", log: () => {}, ...extra,
});
const read = async (dataDir, rel) => JSON.parse(await fs.readFile(path.join(dataDir, rel), "utf8"));
const season27 = (dataDir, league, file) => read(dataDir, `seasons/2027/${league}/${file}.json`);

test("the change of season: every club has a forecast before the first match, and nothing is archived", async () => {
  const dataDir = await makeWorld();
  await run(dataDir, 2026, 6, "2026-10-10");
  const end = { ...(await read(dataDir, "seasons/2026/bl1/outlook.json")).ratings, ...(await read(dataDir, "seasons/2026/bl2/outlook.json")).ratings };
  assert.notEqual(end.Bayern, ANCHOR.Bayern, "2026 was played over the bridge");
  const archived = JSON.stringify(await readIndex(resolveArchiveBase(dataDir, {})));

  await run(dataDir, 2027, 0, "2027-07-20");
  const o = { bl1: await season27(dataDir, "bl1", "outlook"), bl2: await season27(dataDir, "bl2", "outlook") };
  const start = { ...o.bl1.ratings, ...o.bl2.ratings };
  // The clubs keep their value, whichever league they are in now; Rostock starts
  // on what Karlsruhe, the only club that left, had at the end.
  for (const c of ["Bayern", "Dortmund", "Leverkusen", "Schalke", "Leipzig", "Hertha", "Nürnberg"]) assert.ok(Object.is(start[c], end[c]), c);
  assert.ok(Object.is(start.Rostock, end.Karlsruhe));
  assert.equal(start.Karlsruhe, undefined);
  assert.deepEqual(o.bl2.ratingsBridge.carried, { through: 2026, newcomers: ["Rostock"], startValue: end.Karlsruhe });
  assert.equal(o.bl2.ratingsBridge.resultsFrom, "2026-08-14", "carried forward since the ANCHOR, not since this summer");
  assert.equal(o.bl2.ratingsBridge.matches, 0);
  assert.equal(o.bl2.ratingProvenance.Rostock.provenance, "bridged");
  assert.deepEqual([o.bl2.ratingProvenance.Hertha.bridgedMatches, o.bl2.ratingProvenance.Rostock.bridgedMatches], [6, 0]);

  const pm = await season27(dataDir, "bl2", "prematch");
  assert.equal(pm.entries.length, 12);
  assert.deepEqual(pm.gaps, []);
  assert.ok(pm.entries.every((e) => e.provenance === "bridged" && Number.isFinite(e.eloHome) && Number.isFinite(e.eloAway)));
  assert.equal(JSON.stringify(await readIndex(resolveArchiveBase(dataDir, {}))), archived);

  // The same day: on the next one `ageDays` ticks and rewrites the outlook (#112).
  const again = await run(dataDir, 2027, 0, "2027-07-20");
  assert.equal(again.changed, false, "commit only on change");

  // The first matchday moves this season's bridge, on top of the carried state.
  await run(dataDir, 2027, 1, "2027-08-15");
  const played = await season27(dataDir, "bl2", "outlook");
  const s = await season27(dataDir, "bl2", "season");
  const want = bridgeLeague({ league: "bl2", clubs: s.clubs, fixtures: s.fixtures, anchorRatings: start, resultsFrom: "2027-08-14" });
  assert.equal(played.ratingsBridge.matches, 2);
  for (const c of CLUBS[2027].bl2) assert.ok(Object.is(played.ratings[c], want.ratings[c]), c);
  const live = await season27(dataDir, "bl2", "timeline-live");
  assert.deepEqual(live.points.map((p) => [p.matchday, p.bridgedFrom]), [[1, "2026-08-14"]]);
});

test("an old season that is not complete stops the change, says what to do, and writes nothing", async () => {
  const dataDir = await makeWorld();
  await run(dataDir, 2026, 5, "2026-09-30");
  await assert.rejects(() => run(dataDir, 2027, 0, "2027-07-20"),
    /season 2026 cannot be carried into 2027 — bl1: 10 of 12 matches played.*--season 2026 --no-ratings-fetch/s);
  assert.deepEqual(await fs.readdir(path.join(dataDir, "seasons", "2027")), ["config.json"]);
  // The remedy it names works, on the operator's own flag.
  await run(dataDir, 2026, 6, "2027-07-20", { seasonOverride: 2026 });
  await run(dataDir, 2027, 0, "2027-07-20");
  assert.equal(Object.keys((await season27(dataDir, "bl1", "outlook")).ratings).length, 4);
});

test("clubelo's return in the new season is judged against the carried state, by the later limits", async () => {
  const dataDir = await makeWorld();
  await run(dataDir, 2026, 6, "2026-10-10");
  await run(dataDir, 2027, 0, "2027-07-20");
  const now = { ...(await season27(dataDir, "bl1", "outlook")).ratings, ...(await season27(dataDir, "bl2", "outlook")).ratings };
  const publish = (day, ratings) => appendSnapshot(resolveArchiveBase(dataDir, {}), {
    source: "clubelo", observedAt: `${day}T06:23:00.000Z`, effectiveAt: day, ratings,
  });
  // Off by 9 in bl2: beyond the first year's limit of 7, within the 11 of later years.
  const off = (d) => ({ ...now, Hertha: now.Hertha + 2 * d, Leipzig: now.Leipzig - 2 * d });
  assert.ok(!Object.hasOwn(now, "Karlsruhe"));
  // A file of last season's clubs covers no newcomer and is no candidate at all.
  await publish("2027-07-21", { ...ANCHOR, Bayern: 1990 });
  await publish("2027-07-22", off(15));
  await run(dataDir, 2027, 0, "2027-07-22");
  const during = await season27(dataDir, "bl2", "outlook");
  assert.equal(during.ratingProvenance.Rostock.provenance, "bridged");
  assert.equal(during.ratingsBridge.newerSnapshotAt, "2027-07-22");
  await publish("2027-07-23", off(9));
  await run(dataDir, 2027, 0, "2027-07-23");
  assert.equal((await season27(dataDir, "bl2", "outlook")).ratingsBridge, undefined, "the published rating wins");
});

test("the state is carried through several seasons, and a missing one in between fails", async () => {
  const table = (y) => Object.fromEntries(["bl1", "bl2"].map((l) => [l, {
    clubs: CLUBS[y % 2 ? 2027 : 2026][l].map((clubId) => ({ clubId })),
    fixtures: ROUNDS.flatMap((round, r) => round.map(([h, a], j) => ({
      id: `${y}${l}${r}${j}`, matchday: r + 1, kickoff: `${y}-${DAYS[r]}T15:30:00Z`,
      homeClubId: CLUBS[y % 2 ? 2027 : 2026][l][h], awayClubId: CLUBS[y % 2 ? 2027 : 2026][l][a], gh: (r + j) % 3, ga: r % 2,
    }))),
  }]));
  const loaded = [];
  const input = { config: { season: 2026, resultsFrom: "2026-08-14" }, anchorRatings: ANCHOR, loadSeason: async (y) => { loaded.push(y); return table(y); } };
  const b = await seasonBase({ ...input, season: 2029, seasons: table(2029) });
  assert.deepEqual(loaded, [2026, 2027, 2028]);
  assert.equal(b.bridgeYear, 4);
  assert.equal(b.carried.through, 2028);
  assert.equal(b.resultsFrom, "2029-08-14");
  assert.equal(b.asOf, "2028-10-03");
  assert.equal(b.matchCount.Bayern, 18);
  assert.equal(b.matchCount.Rostock, 0, "back again, and new again: its old value is not remembered");
  const first = await seasonBase({ ...input, season: 2026, seasons: table(2026) });
  assert.equal(first.ratings, ANCHOR);
  assert.deepEqual([first.bridgeYear, first.carried, first.resultsFrom], [1, null, "2026-08-14"]);
  await assert.rejects(() => seasonBase({ ...input, season: 2025, seasons: table(2025) }), /earlier season 2025/);
  const dir = await makeWorld();
  await assert.rejects(() => readCommittedSeason(dir, 2026), /has to pass season 2026, but .*season\.json does not exist/);
});

test("the frozen curve starts on the carried state, and keeps that start when clubelo returns (2.3)", async () => {
  const dataDir = await makeWorld();
  await run(dataDir, 2026, 6, "2026-10-10");
  const old = await read(dataDir, "seasons/2026/bl2/timeline-frozen.json");
  assert.equal(old.frozenBridgedFrom, undefined, "the anchor's own season starts on the archive, as before");
  assert.equal(old.frozenRatings.Hertha, ANCHOR.Hertha);

  await run(dataDir, 2027, 0, "2027-07-20");
  const outlook = await season27(dataDir, "bl2", "outlook");
  const f0 = await season27(dataDir, "bl2", "timeline-frozen");
  assert.deepEqual(f0.points.map((p) => p.matchday), [0], "the season start is there before the first match (#100)");
  assert.deepEqual(f0.frozenRatings, outlook.ratings);
  assert.equal(f0.frozenBridgedFrom, "2026-08-14");
  assert.equal(f0.frozenEffectiveAt, "2026-10-03", "the state after the old season's last match");
  assert.equal(f0.label.degraded, false);

  await run(dataDir, 2027, 1, "2027-08-15");
  const f1 = await season27(dataDir, "bl2", "timeline-frozen");
  assert.deepEqual(f1.points.map((p) => p.matchday), [0, 1]);
  assert.deepEqual(f1.points[0], f0.points[0]);
  assert.deepEqual(f1.frozenRatings, f0.frozenRatings, "frozen: the matchday does not reach it");

  const now = { ...(await season27(dataDir, "bl1", "outlook")).ratings, ...(await season27(dataDir, "bl2", "outlook")).ratings };
  await appendSnapshot(resolveArchiveBase(dataDir, {}), { source: "clubelo", observedAt: "2027-08-17T06:23:00.000Z", effectiveAt: "2027-08-17", ratings: now });
  await run(dataDir, 2027, 2, "2027-08-22");
  assert.equal((await season27(dataDir, "bl2", "outlook")).ratingsBridge, undefined, "clubelo is back");
  const f2 = await season27(dataDir, "bl2", "timeline-frozen");
  assert.deepEqual(f2.points.map((p) => p.matchday), [0, 1, 2]);
  assert.deepEqual([f2.frozenRatings, f2.frozenBridgedFrom, f2.frozenEffectiveAt], [f0.frozenRatings, f0.frozenBridgedFrom, f0.frozenEffectiveAt]);
});

/** Marks the stored points, so that a reused one can be told from a rebuilt one. */
async function markPoints(dataDir) {
  const file = path.join(dataDir, "seasons/2027/bl1/timeline-frozen.json");
  const t = JSON.parse(await fs.readFile(file, "utf8"));
  for (const p of t.points) p.stored = true;
  await fs.writeFile(file, JSON.stringify(t));
}
const stored = (t) => t.points.map((p) => [p.matchday, p.stored === true]);

test("a result of the old season corrected over the summer moves the start, and drops the points on the old one", async () => {
  const dataDir = await makeWorld();
  await run(dataDir, 2026, 6, "2026-10-10");
  await run(dataDir, 2027, 0, "2027-07-20");
  await markPoints(dataDir);
  await run(dataDir, 2027, 0, "2027-07-20");
  const before = await season27(dataDir, "bl1", "timeline-frozen");
  assert.deepEqual(stored(before), [[0, true]], "an unchanged start keeps its points");
  const file = path.join(dataDir, "seasons/2026/bl1/season.json");
  const season = JSON.parse(await fs.readFile(file, "utf8"));
  season.fixtures[0].gh += 3;
  await fs.writeFile(file, JSON.stringify(season));
  await run(dataDir, 2027, 0, "2027-07-21");
  const after = await season27(dataDir, "bl1", "timeline-frozen");
  assert.notDeepEqual(after.frozenRatings, before.frozenRatings);
  assert.deepEqual(after.frozenRatings, (await season27(dataDir, "bl1", "outlook")).ratings);
  // The point itself, not only the start written next to it.
  assert.deepEqual(stored(after), [[0, false]]);
});

test("a curve that began on the archive is rebuilt when the bridge gives it another start", async () => {
  const dataDir = await makeWorld();
  await run(dataDir, 2026, 6, "2026-10-10");
  // A first run of the new season WITHOUT the switch, on a file that covers everyone…
  const file = Object.fromEntries([...CLUBS[2027].bl1, ...CLUBS[2027].bl2].map((c, i) => [c, 1500 + (i % 2 ? 150 : -150)]));
  await appendSnapshot(resolveArchiveBase(dataDir, {}), { source: "clubelo", observedAt: "2027-07-19T06:23:00.000Z", effectiveAt: "2027-07-19", ratings: file });
  await run(dataDir, 2027, 0, "2027-07-20", { eloBridgeUntil: null });
  assert.equal((await season27(dataDir, "bl1", "timeline-frozen")).frozenBridgedFrom, undefined);
  await markPoints(dataDir);
  // …then with it: the file is far behind the results, so the bridge runs.
  await run(dataDir, 2027, 0, "2027-07-20");
  const carried = await season27(dataDir, "bl1", "timeline-frozen");
  assert.equal(carried.frozenBridgedFrom, "2026-08-14");
  assert.deepEqual(stored(carried), [[0, false]], "no point keeps a start it was not computed on");
});

const bothLeagues = async (dataDir, season) => ({
  ...(await read(dataDir, `seasons/${season}/bl1/outlook.json`)).ratings, ...(await read(dataDir, `seasons/${season}/bl2/outlook.json`)).ratings,
});
const publishDaily = (dataDir, day, ratings) => appendSnapshot(resolveArchiveBase(dataDir, {}), {
  source: "clubelo", observedAt: `${day}T06:23:00.000Z`, effectiveAt: day, ratings,
});

test("clubelo came back in the old season: the bridge stays ended over the summer, though the switch is still set", async () => {
  const dataDir = await makeWorld();
  await run(dataDir, 2026, 3, "2026-09-10");
  await publishDaily(dataDir, "2026-09-10", await bothLeagues(dataDir, 2026));
  await run(dataDir, 2026, 6, "2026-10-10");
  assert.equal((await read(dataDir, "seasons/2026/bl1/outlook.json")).ratingsBridge, undefined, "back in September");

  // No file of last season covers Rostock. The bridge must not take that for
  // „clubelo has never been back" and start again on an anchor a year old.
  const lines = [];
  await assert.rejects(() => run(dataDir, 2027, 0, "2027-07-20", { log: (m) => lines.push(m) }), /no archived snapshot covers every club/);
  assert.ok(lines.some((m) => /elo bridge: off — clubelo has caught up/.test(m)), lines.join("\n"));
  assert.ok(!lines.some((m) => /carried through/.test(m)));

  // The next ratings run brings the newcomers, and the season starts on clubelo.
  const { Karlsruhe, ...rest } = ANCHOR;
  await publishDaily(dataDir, "2027-07-20", { ...rest, Bayern: 2025, Rostock: Karlsruhe });
  await run(dataDir, 2027, 0, "2027-07-20");
  const o = await season27(dataDir, "bl1", "outlook");
  assert.deepEqual([o.ratings.Bayern, o.ratingsBridge], [2025, undefined]);
  const frozen = await season27(dataDir, "bl1", "timeline-frozen");
  assert.deepEqual([frozen.frozenRatings.Bayern, frozen.frozenBridgedFrom], [2025, undefined]);
  // …and the live curve does not reach for the bridge either.
  await publishDaily(dataDir, "2027-08-15", { ...rest, Bayern: 2026, Rostock: Karlsruhe });
  await run(dataDir, 2027, 1, "2027-08-15");
  assert.deepEqual((await season27(dataDir, "bl1", "timeline-live")).points.map((x) => [x.matchday, x.bridgedFrom]), [[1, undefined]]);
});

test("the direction gate never compares a clubelo file with where the bridge starts", async () => {
  // clubelo publishes again and is not caught up. The night after a matchday the
  // results run comes before that day's file: without this rule the start of the
  // bridge stood in for it, every winner below clubelo's value „fell", and no
  // result was written until the ratings run.
  for (const [season, day, next] of [[2026, "2026-08-14", "2026-08-15"], [2027, "2027-08-14", "2027-08-15"]]) {
    const dataDir = await makeWorld();
    if (season === 2027) await run(dataDir, 2026, 6, "2026-10-10");
    await run(dataDir, season, 0, `${season}-08-12`);
    const now = await bothLeagues(dataDir, season);
    // Everyone 30 off, in turn above and below: far from the bridge, whoever wins.
    for (const sign of [1, -1]) {
      const file = Object.fromEntries(Object.entries(now).map(([c, v], i) => [c, v + (i % 2 ? -30 : 30) * sign]));
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bl-gate-"));
      await fs.cp(dataDir, dir, { recursive: true });
      await publishDaily(dir, day, file);
      await run(dir, season, 1, next);
      const o = await read(dir, `seasons/${season}/bl2/outlook.json`);
      assert.equal(o.ratingsBridge.matches, 2, `${season}: the results are in, and the bridge runs`);
    }
  }
});

test("the switch expires in the new season: no fallback exists, so the run stops loudly and writes nothing (2.5)", async () => {
  // In the anchor's own season an expired switch falls back to the archive
  // (update.test.mjs). Here the archive has never rated Rostock: there is
  // nothing to fall back TO, and a forecast without it would be a guess.
  const dataDir = await makeWorld();
  await run(dataDir, 2026, 6, "2026-10-10");
  await run(dataDir, 2027, 0, "2027-07-20", { eloBridgeUntil: "2027-07-20" }); // on the date: still on
  const before = await read(dataDir, "seasons/2027/bl2/outlook.json");
  assert.equal(before.ratingProvenance.Rostock.provenance, "bridged");
  const lines = [];
  await assert.rejects(
    () => run(dataDir, 2027, 1, "2027-08-15", { eloBridgeUntil: "2027-08-14", log: (m) => lines.push(m) }),
    /no archived snapshot covers every club/,
  );
  assert.ok(lines.some((m) => /elo bridge: off — expired/.test(m)), "the log names the cause");
  assert.deepEqual(await read(dataDir, "seasons/2027/bl2/outlook.json"), before);
  assert.ok((await season27(dataDir, "bl2", "season")).fixtures.every((f) => f.gh === undefined), "not even the results: this is why the switch must be renewed in time");
});
