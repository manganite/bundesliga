import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { BRIDGE_PARAMS, paramsFor, bridgeDelta, bridgeRatings, expected } from "../src/eloBridge.mjs";
import { loadAllTraining, isClean, fitRule, fitHome } from "../src/eloBridgeFit.mjs";

// ============================================================================
//  The Elo bridge, item 1.1 of epic #83 (Brief 35).
//
//  The criteria come from the plan, not from the code:
//    * the committed parameters are what the committed data gives,
//    * the study and the pipeline run ONE implementation,
//    * the input order changes nothing, and same-kickoff matches commute,
//    * no matches after the anchor -> the anchor, unchanged,
//    * a club without an anchor or a match without a result fails closed.
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../..");
const P1 = paramsFor("bl1");

const match = (id, kickoff, home, away, homeGoals, awayGoals) => ({ id, kickoff, home, away, homeGoals, awayGoals });

test("the committed K and a are what every clean training match gives, bit for bit", () => {
  const data = loadAllTraining();
  const fit = fitRule(Object.values(data).flatMap((ms) => ms.filter(isClean)));
  assert.equal(fit.n, 4142);
  assert.equal(BRIDGE_PARAMS.K, fit.K);
  assert.equal(BRIDGE_PARAMS.a, fit.a);
});

test("each league's committed home advantage is what its 2025 season gives", () => {
  const data = loadAllTraining();
  const fit = fitRule(Object.values(data).flatMap((ms) => ms.filter(isClean)));
  for (const league of ["bl1", "bl2"]) {
    assert.equal(BRIDGE_PARAMS.H[league], fitHome(data[`${league}2025`].filter(isClean), fit), league);
  }
});

test("the study books its matches through the bridge itself, not a copy of the rule", () => {
  const src = fs.readFileSync(path.join(REPO, "pipeline/src/eloBridgeStudy.mjs"), "utf8");
  assert.match(src, /import \{[^}]*\bbridgeRatings\b[^}]*\} from "\.\/eloBridge\.mjs"/);
  // A second copy of the update would need the expectation and the square root.
  assert.doesNotMatch(src, /10 \*\*|Math\.sqrt/);
});

// The formula as written down, not the code's operation order: equal to 1e-12,
// because (K·a)·√g and K·(a·√g) may differ in the last bit.
const close = (actual, wanted) => assert.ok(Math.abs(actual - wanted) <= 1e-12 * Math.abs(wanted), `${actual} vs ${wanted}`);

/** Code without comments, so a `**` in a comment or a doc block is no finding. */
const codeOnly = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const usesPow = (src) => /\*\*|Math\.pow/.test(codeOnly(src));

test("the bridge never uses `**`: V8's pow differs between Node 22 and 24 in the last bit", () => {
  // Measured 2026-12-23: the committed K was bit-exact under Node 24 and off by
  // one ulp in CI (Node 22.23.1). Math.exp agrees across both.
  for (const f of ["eloBridge.mjs", "eloBridgeFit.mjs", "eloBridgeRun.mjs"]) {
    const file = path.join(REPO, "pipeline/src", f);
    if (fs.existsSync(file)) assert.equal(usesPow(fs.readFileSync(file, "utf8")), false, f);
  }
});

test("self-test: the pow guard sees code and ignores comments", () => {
  assert.equal(usesPow("const e = 1 / (1 + 10 ** (-x / 400));"), true);
  assert.equal(usesPow("s += Math.pow(r, 2);"), true);
  assert.equal(usesPow("/** doc */\ns += r * r; // not `** 2`"), false);
});

test("one match follows K · w(g) · (S − E(dr + H)) as the verification document states it", () => {
  const p = { K: 20, a: 0.8, H: 50 };
  const win = match("m1", "2026-09-01T18:30:00Z", "A", "B", 2, 0);
  close(bridgeDelta(p, win, 1600, 1550), 20 * 0.8 * Math.SQRT2 * (1 - expected(100)));
  const draw = match("m2", "2026-09-01T18:30:00Z", "A", "B", 1, 1);
  close(bridgeDelta(p, draw, 1600, 1550), 20 * 1 * (0.5 - expected(100)));
  const loss = match("m3", "2026-09-01T18:30:00Z", "A", "B", 0, 3);
  close(bridgeDelta(p, loss, 1600, 1550), 20 * 0.8 * Math.sqrt(3) * (0 - expected(100)));
});

test("the away club loses exactly what the home club gains", () => {
  const anchor = { A: 1700, B: 1600 };
  const { ratings } = bridgeRatings(anchor, [match("m1", "2026-09-01T18:30:00Z", "A", "B", 0, 1)], P1);
  assert.equal(ratings.A - anchor.A, -(ratings.B - anchor.B));
});

test("no matches after the anchor give the anchor back unchanged", () => {
  const anchor = { A: 1712.25, B: 1588.5 };
  const out = bridgeRatings(anchor, [], P1);
  assert.deepEqual(out.ratings, anchor);
  assert.deepEqual(out.matchCount, { A: 0, B: 0 });
});

test("the order of the input does not change a single bit", () => {
  const anchor = { A: 1700, B: 1650, C: 1600, D: 1550 };
  const ms = [
    match("1", "2026-09-05T13:30:00Z", "A", "B", 2, 1),
    match("2", "2026-09-05T13:30:00Z", "C", "D", 0, 0),
    match("3", "2026-09-12T13:30:00Z", "B", "C", 1, 3),
    match("4", "2026-09-12T16:30:00Z", "D", "A", 2, 2),
    match("5", "2026-09-19T13:30:00Z", "A", "C", 4, 0),
  ];
  const ref = bridgeRatings(anchor, ms, P1);
  for (const order of [[4, 3, 2, 1, 0], [2, 0, 4, 1, 3], [1, 0, 3, 2, 4]]) {
    const out = bridgeRatings(anchor, order.map((i) => ms[i]), P1);
    for (const c of Object.keys(anchor)) assert.ok(Object.is(out.ratings[c], ref.ratings[c]), c);
    assert.deepEqual(out.matchCount, ref.matchCount);
  }
  assert.deepEqual(ref.matchCount, { A: 3, B: 2, C: 3, D: 2 });
});

test("two matches with the same kickoff commute exactly, so the id step only makes the order unique", () => {
  const anchor = { A: 1701.3, B: 1633.7, C: 1590.1, D: 1544.9 };
  const x = match("x", "2026-09-05T13:30:00Z", "A", "B", 3, 1);
  const y = match("y", "2026-09-05T13:30:00Z", "C", "D", 1, 2);
  // Applied one at a time in both orders, bypassing the canonical sort.
  const xy = bridgeRatings(bridgeRatings(anchor, [x], P1).ratings, [y], P1).ratings;
  const yx = bridgeRatings(bridgeRatings(anchor, [y], P1).ratings, [x], P1).ratings;
  for (const c of Object.keys(anchor)) assert.ok(Object.is(xy[c], yx[c]), c);
});

test("a club without an anchor rating fails closed instead of starting from a guess", () => {
  assert.throws(
    () => bridgeRatings({ A: 1600 }, [match("m1", "2026-09-01T18:30:00Z", "A", "Neu", 1, 0)], P1),
    /no anchor rating for "Neu"/,
  );
});

test("a match without a complete result fails closed", () => {
  assert.throws(
    () => bridgeRatings({ A: 1600, B: 1600 }, [match("m1", "2026-09-01T18:30:00Z", "A", "B", 1, null)], P1),
    /no complete result/,
  );
});

test("a league without a fitted home advantage fails closed", () => {
  assert.throws(() => paramsFor("bl3"), /no home advantage for league "bl3"/);
});

test("resultsFrom: a match on that day is booked, one on the day before is not (Grenze 17)", async () => {
  const { bridgeLeague } = await import("../src/eloBridgeRun.mjs");
  const clubs = [{ clubId: "A" }, { clubId: "B" }, { clubId: "C" }, { clubId: "D" }];
  const fx = (id, kickoff, homeClubId, awayClubId, gh, ga) => ({ id, kickoff, homeClubId, awayClubId, gh, ga });
  const fixtures = [
    fx("before", "2026-08-06T18:30:00Z", "A", "B", 1, 0),
    fx("on", "2026-08-07T18:30:00Z", "C", "D", 2, 1),
    fx("open", "2026-08-08T13:30:00Z", "A", "C"),
  ];
  const r = bridgeLeague({ league: "bl1", clubs, fixtures, anchorRatings: { A: 1600, B: 1600, C: 1600, D: 1600 }, resultsFrom: "2026-08-07" });
  assert.equal(r.matches, 1);
  assert.deepEqual(r.matchCount, { A: 0, B: 0, C: 1, D: 1 });
  assert.equal(r.lastKickoff, "2026-08-07T18:30:00Z");
});

test("a postponed match from an earlier matchday is booked when it was played, not where its matchday stands (Grenze 20)", async () => {
  const { bridgeLeague } = await import("../src/eloBridgeRun.mjs");
  const clubs = [{ clubId: "A" }, { clubId: "B" }, { clubId: "C" }];
  const fx = (id, matchday, kickoff, homeClubId, awayClubId, gh, ga) => ({ id, matchday, kickoff, homeClubId, awayClubId, gh, ga });
  const anchorRatings = { A: 1700, B: 1600, C: 1650 };
  // Matchday 2's A–B was postponed and played after matchday 5's A–C.
  const fixtures = [
    fx("md2", 2, "2026-10-20T18:30:00Z", "A", "B", 0, 1),
    fx("md5", 5, "2026-10-03T13:30:00Z", "A", "C", 3, 0),
  ];
  const r = bridgeLeague({ league: "bl1", clubs, fixtures, anchorRatings, resultsFrom: "2026-08-07" });
  const P = paramsFor("bl1");
  const want = bridgeRatings(bridgeRatings(anchorRatings, [{ id: "md5", kickoff: "2026-10-03T13:30:00Z", home: "A", away: "C", homeGoals: 3, awayGoals: 0 }], P).ratings,
    [{ id: "md2", kickoff: "2026-10-20T18:30:00Z", home: "A", away: "B", homeGoals: 0, awayGoals: 1 }], P).ratings;
  for (const c of ["A", "B", "C"]) assert.ok(Object.is(r.ratings[c], want[c]), c);
  assert.equal(r.lastKickoff, "2026-10-20T18:30:00Z");
});
