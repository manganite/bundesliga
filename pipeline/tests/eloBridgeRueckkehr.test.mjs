import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { bridgeLeague, caughtUp, clubeloReturn, returnLimits, snapshotDistance, RETURN_DISTANCE, RETURN_DISTANCE_LATER } from "../src/eloBridgeRun.mjs";
import { returnBacktest, returnBacktestLater } from "../src/eloBridgeFit.mjs";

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

// --- from the second bridge season on (epic #108, item 1.2) -------------------

test("later years: every complete state passes from matchday 8 on, a state of last season never does", () => {
  for (const years of [2, 3]) {
    const rows = returnBacktestLater(years);
    const share = (state, lo, hi, limits) => {
      const v = rows.filter((r) => r.state === state && r.matchday >= lo && r.matchday <= hi);
      return v.filter((r) => r.distance.bl1 < limits.bl1 && r.distance.bl2 < limits.bl2).length / v.length;
    };
    const L = RETURN_DISTANCE_LATER;
    assert.equal(share("complete", 8, 33, L), 1, `year ${years}`);
    assert.ok(share("complete", 0, 7, L) > 0.85, "at the start it may take a few days longer");
    assert.ok(share("lacks 5", 0, 33, L) < 0.02);
    // Lacking 8 before matchday 8 = a state from the end of last season.
    for (const state of ["lacks 8", "lacks 17", "lacks 34"]) assert.equal(share(state, 0, 7, L), 0, `${years} ${state}`);
    assert.equal(share("lacks 17", 0, 33, L), 0);
    // And why there are two sets: the first year's limits would turn complete states away.
    assert.ok(share("complete", 8, 33, RETURN_DISTANCE) < 0.85, "the first year's limits do not carry over");
  }
});

test("the year decides which limits apply, and nothing else does", () => {
  assert.equal(returnLimits(1), RETURN_DISTANCE);
  assert.equal(returnLimits(2), RETURN_DISTANCE_LATER);
  assert.equal(returnLimits(5), RETURN_DISTANCE_LATER);
  for (const bad of [0, 1.5, undefined, "2"]) assert.throws(() => returnLimits(bad), /positive integer/);

  // Between the two limits: 9 in a one-league world of bl2.
  const clubs = [{ clubId: "A" }, { clubId: "B" }];
  const input = { snapshot: { effectiveAt: "2027-08-01", ratings: { A: 1609, B: 1591 } }, seasons: { bl2: { clubs, fixtures: [] } }, anchorRatings: { A: 1600, B: 1600 }, resultsFrom: "2027-07-31" };
  assert.equal(caughtUp(input), false, "the default is the first year");
  assert.equal(caughtUp({ ...input, bridgeYear: 2 }), true);
  const run = (bridgeYear) => clubeloReturn({
    snapshots: [{ ...input.snapshot, snapshotId: "s", contentHash: "new", observedAt: "2027-08-01T06:23:00Z" }],
    anchor: { effectiveAt: "2026-08-31", contentHash: "old", ratings: input.anchorRatings }, seasons: input.seasons, resultsFrom: input.resultsFrom, bridgeYear,
  }).returned?.snapshotId ?? null;
  assert.deepEqual([run(1), run(2)], [null, "s"]);
});
