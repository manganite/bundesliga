import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { unbookedLeagueMatches, isStalled, standstillProblem } from "../src/ratingStall.mjs";

// ============================================================================
//  A new date is not a new rating (#85).
//
//  The cases, before the implementation:
//    * nobody played          -> nothing is missing, however long nothing moves
//    * played, both moved     -> booked
//    * played, one unmoved    -> not booked
//    * played yesterday       -> grace, not held against the file
//    * exactly two days ago   -> counts
//    * one match alone        -> may be chance, no alarm
//    * something else moved   -> no standstill, the file is archived
//  Then the two measurements the rule rests on, against the real archive.
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../..");
const fx = (day, homeClubId, awayClubId, gh = 1, ga = 0) => ({ kickoff: `${day}T13:30:00Z`, homeClubId, awayClubId, gh, ga });
const snap = (effectiveAt, ratings) => ({ effectiveAt, ratings });
const R = { A: 1700, B: 1600, C: 1500, D: 1400 };
const MOVED = { A: 1705, B: 1595, C: 1508, D: 1392 };

test("a long break without matches is no standstill, however old the content", () => {
  const input = { fixtures: [fx("2026-01-20", "A", "B", null, null)], snapshots: [snap("2025-12-22", R)], ratings: R, effectiveAt: "2026-01-09" };
  assert.deepEqual(unbookedLeagueMatches(input), { matches: 0, since: null });
  assert.equal(standstillProblem(input), null);
});

test("a match is unbooked when either club is unmoved, booked when both moved", () => {
  const base = { fixtures: [fx("2026-08-28", "A", "B"), fx("2026-08-29", "C", "D")], snapshots: [snap("2026-08-28", R)], effectiveAt: "2026-08-31" };
  assert.deepEqual(unbookedLeagueMatches({ ...base, ratings: R }), { matches: 2, since: "2026-08-28" });
  assert.deepEqual(unbookedLeagueMatches({ ...base, ratings: MOVED }), { matches: 0, since: null });
  // A alone moved (a cup match): A–B is still not in there.
  assert.equal(unbookedLeagueMatches({ ...base, ratings: { ...MOVED, B: R.B } }).matches, 1);
  // A rounding remainder is not a movement.
  assert.equal(unbookedLeagueMatches({ ...base, ratings: { ...R, A: R.A + 0.0001, B: R.B - 0.0001 } }).matches, 2);
});

test("the grace: a match one day before the file does not count, two days before does", () => {
  const at = (day) => unbookedLeagueMatches({ fixtures: [fx(day, "A", "B")], snapshots: [snap("2026-08-25", R)], ratings: R, effectiveAt: "2026-08-31" }).matches;
  assert.equal(at("2026-08-31"), 0);
  assert.equal(at("2026-08-30"), 0);
  assert.equal(at("2026-08-29"), 1);
  assert.equal(at("2026-08-28"), 1);
});

test("without a rating from before the match nothing is claimed", () => {
  assert.equal(unbookedLeagueMatches({ fixtures: [fx("2026-08-20", "A", "B")], snapshots: [snap("2026-08-25", R)], ratings: R, effectiveAt: "2026-08-31" }).matches, 0);
});

test("one unmoved match may be chance; from two on it is a standstill", () => {
  assert.equal(isStalled({ matches: 1 }), false);
  assert.equal(isStalled({ matches: 2 }), true);
  const input = (fixtures, ratings = R) => ({ fixtures, snapshots: [snap("2026-08-27", R)], ratings, effectiveAt: "2026-08-31" });
  assert.equal(standstillProblem(input([fx("2026-08-28", "A", "B")])), null);
  const two = [fx("2026-08-28", "A", "B"), fx("2026-08-29", "C", "D")];
  assert.match(standstillProblem(input(two)), /same content as the snapshot of 2026-08-27, although at least 2 league matches since 2026-08-28/);
});

test("anything new in the file is archived, even while league matches are missing from it", () => {
  const fixtures = [fx("2026-08-28", "A", "B"), fx("2026-08-29", "C", "D")];
  const ratings = { ...R, A: 1701 };
  assert.equal(standstillProblem({ fixtures, snapshots: [snap("2026-08-27", R)], ratings, effectiveAt: "2026-08-31" }), null);
  assert.equal(unbookedLeagueMatches({ fixtures, snapshots: [snap("2026-08-27", R)], ratings, effectiveAt: "2026-08-31" }).matches, 2, "but the status line says so");
});

test("the ratings run asks the gate BEFORE it archives", () => {
  const src = fs.readFileSync(path.join(REPO, "pipeline/src/ratingsCli.mjs"), "utf8");
  const gate = src.indexOf("standstillProblem({");
  assert.ok(gate > 0 && src.indexOf("if (problem) throw") > gate);
  assert.ok(src.indexOf("if (problem) throw") < src.indexOf("await appendSnapshot("));
});

// --- the archive -----------------------------------------------------------
// Only snapshots observed before September 2026 and finished matches: both are
// immutable, so this is no statement about the running season.

const DATA = path.join(REPO, "data");
const read = (p) => JSON.parse(fs.readFileSync(path.join(DATA, p), "utf8"));
const archive = read("ratings/index.json").snapshots
  .filter((m) => m.source === "clubelo" && m.observedAt < "2026-09-01")
  .map((m) => read(`ratings/snapshots/${m.snapshotId}.json`));
const fixturesOf = (season) => ["bl1", "bl2"].flatMap((l) => read(`seasons/${season}/${l}/season.json`).fixtures);
const complete = (s) => Object.keys(s.ratings).length >= 34;
const countAt = (s, fixtures) => unbookedLeagueMatches({ fixtures, snapshots: archive, ratings: s.ratings, effectiveAt: s.effectiveAt });

test("a whole normal season, every break included, never reads as a standstill", () => {
  const fixtures = fixturesOf(2025);
  const season = archive.filter((s) => s.effectiveAt > "2025-08-03" && s.effectiveAt < "2026-06-01" && complete(s));
  assert.ok(season.length > 100, `${season.length} snapshots`);
  assert.deepEqual(season.filter((s) => isStalled(countAt(s, fixtures))).map((s) => s.effectiveAt), []);
});

test("August 2026 reads as a standstill from the first weekend on", () => {
  const fixtures = fixturesOf(2026);
  const at = (day) => archive.find((s) => s.effectiveAt === day && complete(s));
  assert.equal(isStalled(countAt(at("2026-08-07"), fixtures)), false, "nothing played yet");
  for (const day of ["2026-08-10", "2026-08-19", "2026-08-31"]) assert.ok(isStalled(countAt(at(day), fixtures)), day);
  const s = at("2026-08-31");
  const before = archive.filter((x) => x.effectiveAt < "2026-08-31");
  assert.match(standstillProblem({ fixtures, snapshots: before, ratings: s.ratings, effectiveAt: "2026-08-31" }), /since 2026-08-07/);
});
