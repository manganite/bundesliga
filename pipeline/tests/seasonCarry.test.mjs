import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { carryIntoSeason, endOfSeason, SeasonCarryError } from "../src/seasonCarry.mjs";
import { bridgeRatings, paramsFor } from "../src/eloBridge.mjs";
import { loadTrainingSeason } from "../src/eloBridgeFit.mjs";

// ============================================================================
//  Into the next season (epic #108, item 1.1). The criteria are the plan's:
//    * no club of the new season without a value,
//    * the real change 2024/25 -> 2025/26 matches the study's calculation,
//    * the order of the input changes nothing,
//    * an unfinished season fails loudly.
//  And the ways a club list can be wrong without looking wrong.
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(REPO, p), "utf8"));
const seasonsOf = (y) => Object.fromEntries(["bl1", "bl2"].map((l) => [l, read(`data/seasons/${y}/${l}/season.json`)]));
const idsOf = (seasons) => Object.fromEntries(Object.entries(seasons).map(([l, s]) => [l, s.clubs.map((c) => c.clubId)]));

const OLD = { A: 1900, B: 1700, C: 1600, D: 1500, E: 1420, F: 1380 };
const NEXT = { bl1: ["A", "C"], bl2: ["B", "D", "X", "Y"] }; // B down, C up; E and F leave, X and Y arrive

test("clubs keep their value across the leagues; newcomers start on the mean of those who left", () => {
  const r = carryIntoSeason({ ratings: OLD, next: NEXT });
  assert.deepEqual(r.ratings, { A: 1900, C: 1600, B: 1700, D: 1500, X: 1400, Y: 1400 });
  assert.deepEqual([r.came, r.left, r.startValue], [["X", "Y"], ["E", "F"], 1400]);
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  assert.equal(sum(r.ratings), sum(OLD), "the points of the two leagues stay what they were");
});

test("the order of the input does not change a bit", () => {
  const odd = Object.fromEntries(Object.entries(OLD).map(([c, r], i) => [c, r + 0.1 * i + 1 / 3]));
  const flip = (o) => Object.fromEntries(Object.entries(o).reverse());
  const a = carryIntoSeason({ ratings: odd, next: NEXT });
  const b = carryIntoSeason({ ratings: flip(odd), next: { bl1: [...NEXT.bl1].reverse(), bl2: [...NEXT.bl2].reverse() } });
  for (const c of Object.keys(a.ratings)) assert.ok(Object.is(a.ratings[c], b.ratings[c]), c);
});

test("a wrong club list fails instead of producing a plausible season", () => {
  const go = (next, ratings = OLD) => () => carryIntoSeason({ ratings, next });
  assert.throws(go({ bl1: ["A", "C"], bl2: ["B", "D", "E", "X", "Y"] }), /2 club\(s\) came \(X, Y\) but 1 left \(F\)/);
  assert.throws(go({ bl1: ["A", "X"], bl2: ["B", "C", "D", "E"] }), /X cannot reach bl1/);
  assert.throws(go({ bl1: ["A", "C"], bl2: ["A", "B", "D", "X"] }), /appears twice/);
  assert.throws(go(NEXT, { ...OLD, E: undefined }), /no end rating for E/);
});

test("a season that is still running is not carried", () => {
  const seasons = seasonsOf(2024);
  const anchorRatings = Object.fromEntries(Object.values(idsOf(seasons)).flat().map((c) => [c, 1500]));
  const go = (s, resultsFrom = "2024-07-01") => () => endOfSeason({ seasons: s, anchorRatings, resultsFrom });
  assert.doesNotThrow(go(seasons));
  const open = structuredClone(seasons);
  delete open.bl2.fixtures.at(-1).gh;
  assert.throws(go(open), (e) => e instanceof SeasonCarryError && /bl2: 305 of 306 matches played/.test(e.message));
  // Finished, but the bridge was told to start later: matches would be missing silently.
  assert.throws(go(seasons, "2024-09-01"), /match\(es\) lie before 2024-09-01/);
});

test("the real change 2024/25 -> 2025/26: every club has a value, equal to the training data's calculation", () => {
  const seasons = seasonsOf(2024);
  // clubelo's values at the start of 2024/25, and that season played in the study's shape.
  const start = {};
  const want = {};
  for (const l of ["bl1", "bl2"]) {
    const ms = loadTrainingSeason(l, 2024);
    const s = {};
    for (const m of ms) { s[m.home] ??= m.eloHome; s[m.away] ??= m.eloAway; }
    Object.assign(start, s);
    Object.assign(want, bridgeRatings(s, ms, paramsFor(l)).ratings);
  }
  const end = endOfSeason({ seasons, anchorRatings: start, resultsFrom: "2024-07-01" });
  for (const c of Object.keys(want)) assert.ok(Object.is(end[c], want[c]), c);

  const next = idsOf(seasonsOf(2025));
  const r = carryIntoSeason({ ratings: end, next });
  assert.equal(Object.keys(r.ratings).length, 36);
  assert.ok(Object.values(r.ratings).every(Number.isFinite));
  assert.deepEqual(r.came, ["Bielefeld", "Dresden"]);
  assert.deepEqual(r.left, ["Regensburg", "SSV Ulm 1846"]);
  const clubelo = loadTrainingSeason("bl2", 2025).find((m) => m.home === "Dresden").eloHome;
  assert.ok(Math.abs(r.startValue - clubelo) < 60, `${r.startValue} vs clubelo ${clubelo}`);
});

test("the study carries with this function, not a copy", () => {
  const src = fs.readFileSync(path.join(REPO, "pipeline/src/seasonStartStudy.mjs"), "utf8");
  assert.match(src, /import \{[^}]*carryIntoSeason[^}]*\} from "\.\/seasonCarry\.mjs"/);
  assert.match(src, /ratings = carryIntoSeason\(/);
});
