import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { bridgeLeague, caughtUp, clubeloReturn, snapshotDistance, RETURN_DISTANCE } from "../src/eloBridgeRun.mjs";
import { returnBacktest } from "../src/eloBridgeFit.mjs";

// ============================================================================
//  When does the bridge end? (#97)
//
//  The cases, before the implementation:
//    * one value moved                      -> clubelo is not back
//    * every club moved, but only to autumn -> not back („moved" proves nothing)
//    * resumed without catching up          -> not back
//    * complete                             -> back, and from then on for good
//    * a league match the day before        -> not asked, the file may lack it
//    * a backfilled old date                -> complete for then, says nothing now
// ============================================================================

const DATA = path.resolve(import.meta.dirname, "../../data");
const read = (p) => JSON.parse(fs.readFileSync(path.join(DATA, p), "utf8"));

test("the limits: every complete state of 14 seasons passes, far-behind ones do not", () => {
  const study = returnBacktest();
  const share = (l, state) => {
    const v = study[l][state];
    return v.filter((x) => x < RETURN_DISTANCE[l]).length / v.length;
  };
  for (const l of ["bl1", "bl2"]) assert.equal(share(l, "complete"), 1, l);
  assert.ok(share("bl2", "lacks 2") < 0.05);
  assert.ok(share("bl2", "lacks 3") < 0.01);
  for (const state of ["lacks 5", "lacks 8", "resumed"]) assert.equal(share("bl2", state), 0, state);
});

test("a shift of a whole league is no distance; gaps are", () => {
  const b = { A: 1700, B: 1600, C: 1500 };
  assert.equal(snapshotDistance({ A: 1720, B: 1620, C: 1520 }, b), 0);
  assert.equal(snapshotDistance({ A: 1709, B: 1600, C: 1491 }, b), 6);
});

// --- the completed 2025/26 season, played through the rule -------------------
// Its snapshots were backfilled; here each is taken as observed on its own day.

const seasons = Object.fromEntries(["bl1", "bl2"].map((l) => [l, read(`seasons/2025/${l}/season.json`)]));
const START = "2025-08-01";
const clubIds = Object.values(seasons).flatMap((s) => s.clubs.map((c) => c.clubId));
const archive = read("ratings/index.json").snapshots
  .filter((m) => m.source === "clubelo" && m.effectiveAt < "2026-05-01")
  .map((m) => ({ ...read(`ratings/snapshots/${m.snapshotId}.json`), snapshotId: m.snapshotId, observedAt: `${m.effectiveAt}T06:23:00.000Z` }))
  .filter((s) => clubIds.every((c) => s.ratings[c] !== undefined))
  .sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt));
const anchor = archive.filter((s) => s.effectiveAt <= START).at(-1);
const base = { seasons, anchorRatings: anchor.ratings, resultsFrom: START };
const onDay = (snap, day) => ({ ...snap, effectiveAt: day, observedAt: `${day}T06:23:00.000Z`, snapshotId: `clubelo-${day}-x` });

test("2025/26: complete snapshots of the whole winter are recognised", () => {
  const verdicts = archive.filter((s) => s.effectiveAt >= "2025-11-01").map((s) => [s.effectiveAt, caughtUp({ ...base, snapshot: s })]);
  const asked = verdicts.filter(([, v]) => v !== null);
  assert.ok(asked.length > 40, `${asked.length} snapshots asked`);
  assert.deepEqual(asked.filter(([, v]) => v === false), []);
});

test("2025/26: an autumn state under a winter date is not back, although every club has moved", () => {
  const autumn = archive.find((s) => s.effectiveAt >= "2025-09-25");
  const moved = clubIds.filter((c) => autumn.ratings[c] !== anchor.ratings[c]);
  assert.equal(moved.length, clubIds.length, "„everybody moved“ would have called this complete");
  assert.equal(caughtUp({ ...base, snapshot: onDay(autumn, "2026-01-05") }), false);
  assert.equal(caughtUp({ ...base, snapshot: onDay(anchor, "2026-01-05") }), false);
  const one = { ...anchor, ratings: { ...anchor.ratings, Bayern: anchor.ratings.Bayern + 3 } };
  assert.equal(caughtUp({ ...base, snapshot: onDay(one, "2026-01-05") }), false);
});

test("the first complete daily snapshot ends the bridge for good; backfilled dates never do", () => {
  const winter = archive.filter((s) => s.effectiveAt >= "2025-12-01");
  const autumn = archive.find((s) => s.effectiveAt >= "2025-09-25");
  const complete = winter.find((s) => caughtUp({ ...base, snapshot: s }));
  const partial = onDay({ ...autumn, contentHash: "partial" }, "2025-11-30");
  const run = (snapshots) => clubeloReturn({ snapshots, anchor, seasons, resultsFrom: START });
  assert.equal(run([partial]).returned, null);
  assert.equal(run([partial]).newer.effectiveAt, "2025-11-30");
  // Something worse afterwards does not switch it on again; input order is irrelevant.
  const worse = onDay({ ...autumn, contentHash: "worse" }, "2026-01-05");
  assert.equal(run([worse, complete, partial]).returned.effectiveAt, complete.effectiveAt);
  const backfilled = { ...complete, observedAt: "2026-04-01T06:23:00.000Z" };
  assert.deepEqual(run([backfilled]), { returned: null, newer: null });
  assert.deepEqual(run([onDay(anchor, "2026-01-05")]), { returned: null, newer: null }, "old content under a new date (#85)");
});

test("the day after a league match the question is not asked", () => {
  const league = { clubs: [{ clubId: "A" }, { clubId: "B" }], fixtures: [{ id: "1", kickoff: "2026-08-29T13:30:00Z", homeClubId: "A", awayClubId: "B", gh: 1, ga: 0 }] };
  const ratings = { A: 1600, B: 1600 };
  const ask = (effectiveAt) => caughtUp({ snapshot: { effectiveAt, ratings: bridgeLeague({ league: "bl2", ...league, anchorRatings: ratings, resultsFrom: "2026-08-07" }).ratings }, seasons: { bl2: league }, anchorRatings: ratings, resultsFrom: "2026-08-07" });
  assert.equal(ask("2026-08-30"), null);
  assert.equal(ask("2026-08-31"), true);
});
