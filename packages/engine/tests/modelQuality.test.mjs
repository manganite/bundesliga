import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  PROVENANCE_ORDER, PROVENANCE_LABEL, groupByProvenance, qualityByProvenance, provenanceNote,
  ratingAgeDays, ratingFreshness, expectedRank, placementVsExpectation,
} from "../src/modelQuality.mjs";
import { accuracy } from "../src/metrics.mjs";
import { snapshotContentHash, missingLeagueMatches, qualityByCompleteness, provenanceNote as note2 } from "../src/modelQuality.mjs";

// ============================================================================
//  §5.3 + Addendum A + epic #83: four provenances, never silently pooled.
// ============================================================================

const scored = (provenance, n, { hit = true } = {}) =>
  Array.from({ length: n }, () => ({
    provenance,
    prediction: hit
      ? { homeWin: 0.6, draw: 0.25, awayWin: 0.15 }
      : { homeWin: 0.15, draw: 0.25, awayWin: 0.6 },
    actual: "homeWin",
  }));

test("the four provenances are the four the data contract knows", () => {
  assert.deepEqual(PROVENANCE_ORDER, ["contemporaneous", "backfilled", "carried-forward", "bridged"]);
  for (const p of PROVENANCE_ORDER) assert.ok(PROVENANCE_LABEL[p]?.length > 0);
});

test("an unknown provenance fails loudly instead of vanishing from every figure", () => {
  assert.throws(
    () => groupByProvenance([...scored("contemporaneous", 2), { provenance: "geraten", prediction: {}, actual: "homeWin" }]),
    /unknown provenance/,
  );
  assert.throws(() => groupByProvenance([{ provenance: undefined, prediction: {}, actual: "homeWin" }]), /unknown/);
});

test("every match lands in exactly one group — nothing is dropped", () => {
  const all = [...scored("contemporaneous", 5), ...scored("backfilled", 3), ...scored("carried-forward", 2)];
  const groups = groupByProvenance(all);
  assert.equal(groups.contemporaneous.length + groups.backfilled.length + groups["carried-forward"].length, all.length);
});

test("figures are reported per group AND pooled, with the mix attached", () => {
  const all = [
    ...scored("contemporaneous", 10),
    ...scored("carried-forward", 4, { hit: false }),
  ];
  const q = qualityByProvenance(all);
  assert.equal(q.byProvenance.contemporaneous.accuracy.value, 1);
  assert.equal(q.byProvenance["carried-forward"].accuracy.value, 0);
  assert.equal(q.byProvenance.backfilled.n, 0);
  assert.equal(q.pooled.accuracy.value, 10 / 14);
  assert.deepEqual(q.pooled.mix.map((m) => m.provenance), ["contemporaneous", "carried-forward"]);
  assert.equal(q.pooled.mix[0].n, 10);
});

test("a pooled figure over more than one group always carries a note", () => {
  const q = qualityByProvenance([...scored("contemporaneous", 3), ...scored("backfilled", 2)]);
  assert.ok(q.note, "a mixed figure without a note is exactly the silent pooling §5.3 forbids");
  assert.match(q.note, /3 vor Anstoß geholt/);
  assert.match(q.note, /2 nachträglich rekonstruiert/);
  assert.match(q.note, /nur rückblickend/);
});

test("a single group needs no note — there is nothing to disclose", () => {
  assert.equal(qualityByProvenance(scored("contemporaneous", 5)).note, null);
  assert.equal(provenanceNote([]), null);
  assert.equal(provenanceNote([{ provenance: "backfilled", n: 7, share: 1 }]), null);
});

test("the note names carried-forward as its own group, not as a kind of backfill", () => {
  const q = qualityByProvenance([...scored("contemporaneous", 2), ...scored("carried-forward", 1)]);
  assert.match(q.note, /übertragener älterer Wert/);
  assert.doesNotMatch(q.note, /nachträglich rekonstruiert/);
});

test("the per-group figures agree with the plain metric on the same subset", () => {
  const all = [...scored("contemporaneous", 6), ...scored("backfilled", 4, { hit: false })];
  const q = qualityByProvenance(all);
  assert.deepEqual(q.byProvenance.backfilled.accuracy, accuracy(scored("backfilled", 4, { hit: false })));
});

test("an empty set produces empty figures rather than throwing", () => {
  const q = qualityByProvenance([]);
  assert.equal(q.pooled.n, 0);
  assert.equal(q.note, null);
  for (const p of PROVENANCE_ORDER) assert.equal(q.byProvenance[p].n, 0);
});

// ============================================================================
//  Rating-Aktualität (§4 addendum) — renamed from „Rating-Verzögerung".
// ============================================================================

test("the age is whole days between the rating's effectiveAt and the kickoff", () => {
  assert.equal(ratingAgeDays("2026-08-28", "2026-08-29T18:30:00Z"), 1);
  assert.equal(ratingAgeDays("2026-07-03", "2026-08-29T15:30:00Z"), 57);
  assert.equal(ratingAgeDays("2026-08-29", "2026-08-29T15:30:00Z"), 0, "same day is zero, not one");
});

test("the age ignores the time of day — a rating is dated, not timestamped", () => {
  assert.equal(ratingAgeDays("2026-08-28", "2026-08-29T00:30:00Z"), 1);
  assert.equal(ratingAgeDays("2026-08-28", "2026-08-29T23:30:00Z"), 1);
});

test("an unparseable date yields null rather than a plausible number", () => {
  assert.equal(ratingAgeDays("kein Datum", "2026-08-29T15:30:00Z"), null);
  assert.equal(ratingAgeDays("2026-08-28", "irgendwann"), null);
});

test("freshness is reported per provenance and the mix carries its note", () => {
  const entries = [
    ...Array.from({ length: 30 }, () => ({ provenance: "contemporaneous", effectiveAt: "2026-08-28", kickoff: "2026-08-29T15:30:00Z" })),
    ...Array.from({ length: 4 }, () => ({ provenance: "carried-forward", effectiveAt: "2026-07-03", kickoff: "2026-08-29T15:30:00Z" })),
  ];
  const f = ratingFreshness(entries);
  assert.equal(f.byProvenance.contemporaneous.median, 1);
  assert.equal(f.byProvenance.contemporaneous.n, 30);
  assert.equal(f.byProvenance["carried-forward"].median, 57);
  assert.equal(f.byProvenance["carried-forward"].max, 57);
  assert.equal(f.byProvenance.backfilled.n, 0);
  assert.equal(f.byProvenance.backfilled.median, null, "an empty group is null, never zero");
  assert.ok(f.note, "a mixed freshness figure must disclose the mix");
});

test("the carried-forward group is exactly the one that stands out", () => {
  const entries = [
    { provenance: "contemporaneous", effectiveAt: "2026-08-28", kickoff: "2026-08-29T15:30:00Z" },
    { provenance: "carried-forward", effectiveAt: "2026-07-03", kickoff: "2026-08-29T15:30:00Z" },
  ];
  const f = ratingFreshness(entries);
  assert.ok(f.byProvenance["carried-forward"].median > f.byProvenance.contemporaneous.median * 10);
});

test("an unknown provenance in the pre-match dataset is an error, not a silent skip", () => {
  assert.throws(
    () => ratingFreshness([{ provenance: "irgendwas", effectiveAt: "2026-08-28", kickoff: "2026-08-29T15:30:00Z" }]),
    /unknown provenance/,
  );
});

test("no entries yields nulls, not zeros — zero days would read as perfectly fresh", () => {
  const f = ratingFreshness([]);
  assert.equal(f.all.n, 0);
  assert.equal(f.all.median, null);
  assert.equal(f.note, null);
});

// ============================================================================
//  Platzierung vs Erwartung
// ============================================================================

test("the expected rank is the mean of the placement distribution", () => {
  assert.equal(expectedRank([1, 0, 0]), 1);
  assert.equal(expectedRank([0, 0, 1]), 3);
  assert.equal(expectedRank([0.5, 0, 0.5]), 2);
  assert.ok(Math.abs(expectedRank([0.2, 0.3, 0.5]) - 2.3) < 1e-12);
});

test("an absent or empty distribution is null, never rank 0", () => {
  assert.equal(expectedRank([]), null);
  assert.equal(expectedRank(undefined), null);
  assert.equal(expectedRank([0, 0, 0]), null);
});

test("standing higher than expected is a negative difference, and says so", () => {
  const [row] = placementVsExpectation([
    { clubId: "a", rank: 3, positionDistribution: [0, 0, 0, 0, 0, 0, 0, 1] },
  ]);
  assert.equal(row.expectedRank, 8);
  assert.equal(row.difference, -5);
  assert.equal(row.betterThanExpected, true);
});

test("standing lower than expected is positive", () => {
  const [row] = placementVsExpectation([
    { clubId: "a", rank: 14, positionDistribution: [0, 0, 0, 1] },
  ]);
  assert.equal(row.difference, 10);
  assert.equal(row.betterThanExpected, false);
});

test("a shared table place is carried through, not flattened away", () => {
  const [row] = placementVsExpectation([
    { clubId: "a", rank: 1, sharedRank: true, positionDistribution: [0.5, 0.5] },
  ]);
  assert.equal(row.sharedRank, true);
  assert.equal(row.expectedRank, 1.5);
});

// ============================================================================
//  Against the real committed data.
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../../..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(REPO, p), "utf8"));

// What the live season can honestly be asked: does every provenance that ACTUALLY
// occurs in the committed data have a group in this module? That holds whatever
// clubelo published this week.
//
// What it must NOT be asked: whether a PARTICULAR group is non-empty. This test
// once asserted `counts["carried-forward"] > 0`, written while Bayern and
// Stuttgart ran on carried ratings — and it read as a coverage check. It was a
// weather report. When clubelo resumed publishing both clubs the group emptied,
// the assertion failed, and because test.yml is the deployment gate, four
// consecutive deploys died on it: the repository kept committing correct data for
// two days while the site served the state from 2026-08-08. Carried-forward is
// covered above against constructed input, where a group's size is ours to set —
// that is where a group-specific claim belongs.
test("the live season's pre-match dataset uses only provenances this module groups", () => {
  let entries = 0;
  for (const league of ["bl1", "bl2"]) {
    const pre = read(`data/seasons/2026/${league}/prematch.json`);
    for (const e of pre.entries) {
      assert.ok(
        PROVENANCE_ORDER.includes(e.provenance),
        `${league}: ${e.provenance} is not a provenance this module knows`,
      );
    }
    entries += pre.entries.length;
  }
  // Without this the loop above passes on an empty dataset, which is the
  // vacuous-gate failure verify.mjs is careful about everywhere else.
  assert.ok(entries > 0, "no pre-match entries at all — the check would be vacuous");
});

test("the completed season is entirely backfilled — and a figure on it must say so", () => {
  const pre = read("data/seasons/2025/bl1/prematch.json");
  const provenances = new Set(pre.entries.map((e) => e.provenance));
  assert.deepEqual([...provenances], ["backfilled"]);
  // One group, so no note — but the caller still has to name the group itself.
  const q = qualityByProvenance(pre.entries.map((e) => ({
    provenance: e.provenance,
    prediction: { homeWin: 0.4, draw: 0.3, awayWin: 0.3 },
    actual: "homeWin",
  })));
  assert.equal(q.note, null);
  assert.equal(q.mix.length, 1);
  assert.equal(q.mix[0].provenance, "backfilled");
});

test("bridged predictions are a group of their own, never pooled silently and never an error (epic #83)", () => {
  const groups = groupByProvenance([
    { provenance: "contemporaneous" }, { provenance: "bridged" }, { provenance: "bridged" },
  ]);
  assert.equal(groups.bridged.length, 2);
  assert.equal(groups.contemporaneous.length, 1);
  assert.equal(PROVENANCE_LABEL.bridged, "aus Ligaergebnissen fortgeschrieben");
  assert.equal(PROVENANCE_ORDER.at(-1), "bridged");
});

// ---------------------------------------------------------------------------
//  Ratings that lacked earlier league matches (epic #83, D3 as amended). The
//  cases from the requirement: on the stale content each club's FIRST match
//  lacks nothing, every later one lacks the matches since resultsFrom; any
//  other content lacks nothing; bridged entries lack nothing; unplayed
//  fixtures never count; without the configuration nothing is claimed.
// ---------------------------------------------------------------------------

const STALE = { anchorContentHash: "70469cbfef058681", resultsFrom: "2026-08-07" };
const fixturesD3 = [
  { id: "1", kickoff: "2026-08-07T18:30:00Z", homeClubId: "A", awayClubId: "B", gh: 1, ga: 0 },
  { id: "2", kickoff: "2026-08-15T13:30:00Z", homeClubId: "C", awayClubId: "A", gh: 2, ga: 2 },
  { id: "3", kickoff: "2026-08-22T13:30:00Z", homeClubId: "A", awayClubId: "D", gh: 0, ga: 1 },
  { id: "4", kickoff: "2026-08-29T13:30:00Z", homeClubId: "B", awayClubId: "A" },
];
const entry = (fixtureId, kickoff, home, away, snapshotId, provenance = "contemporaneous") =>
  ({ fixtureId, kickoff, homeClubId: home, awayClubId: away, ratingSnapshotId: snapshotId, provenance });

test("the content hash is read from the snapshot id, and nothing is read from anything else", () => {
  assert.equal(snapshotContentHash("clubelo-2026-08-31-70469cbfef058681"), "70469cbfef058681");
  assert.equal(snapshotContentHash("anchor"), null);
  assert.equal(snapshotContentHash(undefined), null);
});

test("on the stale content a club's first match lacks nothing and each later one lacks the matches before it", () => {
  const snap = "clubelo-2026-08-14-70469cbfef058681";
  assert.equal(missingLeagueMatches(entry("1", "2026-08-07T18:30:00Z", "A", "B", snap), fixturesD3, STALE), 0);
  assert.equal(missingLeagueMatches(entry("2", "2026-08-15T13:30:00Z", "C", "A", snap), fixturesD3, STALE), 1, "A had played once");
  assert.equal(missingLeagueMatches(entry("3", "2026-08-22T13:30:00Z", "A", "D", snap), fixturesD3, STALE), 2);
  // The larger of the two clubs' counts; the unplayed fixture 4 never counts.
  assert.equal(missingLeagueMatches(entry("5", "2026-09-05T13:30:00Z", "B", "A", snap), fixturesD3, STALE), 3);
});

test("other content, a bridged entry, or no configuration: nothing is claimed missing", () => {
  const late = "2026-09-05T13:30:00Z";
  assert.equal(missingLeagueMatches(entry("5", late, "B", "A", "clubelo-2026-08-14-aaaaaaaaaaaaaaaa"), fixturesD3, STALE), 0);
  assert.equal(missingLeagueMatches(entry("5", late, "B", "A", "clubelo-2026-08-31-70469cbfef058681", "bridged"), fixturesD3, STALE), 0);
  assert.equal(missingLeagueMatches(entry("5", late, "B", "A", "clubelo-2026-08-31-70469cbfef058681"), fixturesD3, null), 0);
});

test("resultsFrom bounds the count: a match on the day before is not missing", () => {
  const snap = "clubelo-2026-08-14-70469cbfef058681";
  const from = { ...STALE, resultsFrom: "2026-08-08" };
  assert.equal(missingLeagueMatches(entry("2", "2026-08-15T13:30:00Z", "C", "A", snap), fixturesD3, from), 0);
});

test("the two groups' figures stand apart, and an empty group says n = 0", () => {
  const s = (missingMatches, actual) => ({ provenance: "contemporaneous", missingMatches, actual, prediction: { homeWin: 0.5, draw: 0.3, awayWin: 0.2 } });
  const q = qualityByCompleteness([s(0, "homeWin"), s(2, "awayWin"), s(5, "draw")]);
  assert.equal(q.complete.n, 1);
  assert.equal(q.incomplete.n, 2);
  assert.equal(q.maxMissing, 5);
  assert.equal(qualityByCompleteness([s(0, "homeWin")]).incomplete.n, 0);
});

test("the mix note tells bridged values apart from reconstructions, and is unchanged without them", () => {
  const without = note2([{ provenance: "contemporaneous", n: 3 }, { provenance: "backfilled", n: 2 }]);
  assert.match(without, /Nur die vor Anstoß geholten Ratings sind das, was die App damals gezeigt hätte; die übrigen sind Rekonstruktionen und gelten nur rückblickend\./);
  const withBridge = note2([{ provenance: "contemporaneous", n: 3 }, { provenance: "bridged", n: 2 }]);
  assert.match(withBridge, /2 aus Ligaergebnissen fortgeschrieben/);
  assert.match(withBridge, /die fortgeschriebenen beruhen auf einer geschätzten Rechenregel/);
  assert.doesNotMatch(withBridge, /Nur die vor Anstoß geholten Ratings sind das/);
});
