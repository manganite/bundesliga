import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { bridgedMatches, evaluateIncumbent, evaluationReport, seasonToCheck } from "../src/refit/evaluate.mjs";
import { bridgeDelta, paramsFor } from "../src/eloBridge.mjs";
import { carryIntoSeason } from "../src/seasonCarry.mjs";
import { loadTrainingSeason } from "../src/eloBridgeFit.mjs";
import { heldOutMetrics } from "../../packages/fit/src/procedure.mjs";
import { loadTrainingData } from "../../packages/fit/src/data.mjs";

// ============================================================================
//  The yearly check that fits nothing (#107), in the state of a finished season.
//
//  The state is made here: the FORM of the committed season 2026/27 with every
//  match given a score, the training window and the anchor written out. So no
//  test depends on how much of the season has been played, or on what a later
//  refit writes into season-params.json.
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../..");
const DATA = path.join(REPO, "data");
const ANCHOR_ID = "clubelo-2026-08-31-70469cbfef058681";
const CLI = path.join(REPO, "pipeline/src/refit/evaluateCli.mjs");
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function world({ change = () => {}, fitSeasons = "2011/12–2025/26", bridge = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bl-pruefung-"));
  for (const d of ["ratings", "training"]) fs.symlinkSync(path.join(DATA, d), path.join(dir, d));
  const params = json(path.join(DATA, "season-params.json"));
  params.provenance.fitSeasons = fitSeasons;
  fs.writeFileSync(path.join(dir, "season-params.json"), JSON.stringify(params));
  if (bridge) {
    fs.writeFileSync(path.join(dir, "elo-bridge.json"), JSON.stringify({
      schemaVersion: 1, season: 2026, anchorContentHash: "70469cbfef058681", resultsFrom: "2026-08-07",
    }));
  }
  const seasons = {};
  for (const l of ["bl1", "bl2"]) {
    seasons[l] = json(path.join(DATA, "seasons/2026", l, "season.json"));
    seasons[l].fixtures.forEach((f, i) => { f.gh ??= i % 3; f.ga ??= i % 2; });
  }
  const save = (year, s) => {
    for (const l of ["bl1", "bl2"]) {
      fs.mkdirSync(path.join(dir, "seasons", String(year), l), { recursive: true });
      fs.writeFileSync(path.join(dir, "seasons", String(year), l, "season.json"), JSON.stringify(s[l]));
    }
  };
  change(seasons, save);
  save(2026, seasons);
  return dir;
}

const run = (dataDir, ...args) => {
  const out = path.join(dataDir, "out");
  const r = spawnSync(process.execPath, [CLI, "--data-dir", dataDir, "--out", out, ...args],
    { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: "", GITHUB_SHA: "" } });
  return { ...r, files: fs.existsSync(out) ? fs.readdirSync(out).sort() : [], out };
};

// The same figures by another road: one pass through the matches in order of
// kickoff, each judged and then booked. Mutates `ratings` to the final state.
function onePass(league, fixtures, ratings) {
  const p = paramsFor(league);
  return [...fixtures].sort((a, b) => (a.kickoff < b.kickoff ? -1 : a.kickoff > b.kickoff ? 1 : 0)).map((f) => {
    const row = {
      league, homeGoals: f.gh, awayGoals: f.ga, isGhost: f.isGhost ?? false,
      eloHome: ratings[f.homeClubId], eloAway: ratings[f.awayClubId],
    };
    const d = bridgeDelta(p, row, row.eloHome, row.eloAway);
    ratings[f.homeClubId] += d;
    ratings[f.awayClubId] -= d;
    return row;
  });
}
const anchorRatings = () => ({ ...json(path.join(DATA, "ratings/snapshots", `${ANCHOR_ID}.json`)).ratings });
const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);

test("the scheduled call checks the finished season and proposes no parameters", () => {
  const dir = world();
  const before = fs.readFileSync(path.join(dir, "season-params.json"), "utf8");
  const r = run(dir, "--as-of", "2027-07-15");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.files, ["evaluation.json", "report.md"], "no season-params.json, nothing to merge");
  assert.equal(fs.readFileSync(path.join(dir, "season-params.json"), "utf8"), before);

  const e = json(path.join(r.out, "evaluation.json"));
  assert.equal(e.season, 2026);
  assert.deepEqual([e.total.matches, e.bl1.matches, e.bl2.matches], [612, 306, 306]);
  assert.ok(Math.abs(e.total.logLoss - (e.bl1.logLoss + e.bl2.logLoss) / 2) < 1e-12);
  assert.deepEqual(e.fitted.map((f) => f.season), Array.from({ length: 15 }, (_, i) => 2011 + i));

  const report = fs.readFileSync(path.join(r.out, "report.md"), "utf8");
  assert.match(report, /Sie bleiben unverändert/);
  assert.match(report, /haben diese Saison nie gesehen/);
  assert.match(report, /fortgeschrieben, nicht von clubelo veröffentlicht/);
  assert.match(report, /Pokal und Europapokal fehlen/);
  assert.match(report, /nicht\*\* die Vorhersagen, die die App/);
  assert.doesNotMatch(report, /NaN|undefined|null/);
});

test("the figures are those of the shipped parameters on ratings carried from the anchor over EVERY league match", async () => {
  const dataDir = world();
  const { params } = json(path.join(dataDir, "season-params.json"));
  const e = await evaluateIncumbent({ dataDir, season: 2026 });
  const ratings = anchorRatings();
  const rows = Object.fromEntries(["bl1", "bl2"].map((l) =>
    [l, onePass(l, json(path.join(dataDir, "seasons/2026", l, "season.json")).fixtures, ratings)]));
  for (const [key, list] of [["bl1", rows.bl1], ["bl2", rows.bl2], ["total", [...rows.bl1, ...rows.bl2]]]) {
    const expected = heldOutMetrics(list, params);
    for (const k of ["logLoss", "brier", "rps", "ece"]) close(e[key][k], expected[k], `${key} ${k}`);
  }
});

test("in the bridge's second year the check starts on the state carried over the summer, and says so", async () => {
  // Two clubs change places; that is enough of a summer.
  let second = null;
  const dataDir = world({ change: (s, save) => {
    const [down, up] = [s.bl1.clubs[0], s.bl2.clubs[0]];
    const swap = { [down.clubId]: up.clubId, [up.clubId]: down.clubId };
    second = Object.fromEntries(["bl1", "bl2"].map((l) => [l, {
      ...s[l], season: 2027,
      clubs: s[l].clubs.map((c) => (c === down ? up : c === up ? down : c)),
      fixtures: s[l].fixtures.map((f, i) => ({
        ...f, kickoff: f.kickoff.replace(/^\d{4}/, (y) => Number(y) + 1), gh: (i + 1) % 4, ga: i % 3,
        homeClubId: swap[f.homeClubId] ?? f.homeClubId, awayClubId: swap[f.awayClubId] ?? f.awayClubId,
      })),
    }]));
    save(2027, second);
  } });
  const { params } = json(path.join(dataDir, "season-params.json"));
  const e = await evaluateIncumbent({ dataDir, season: 2027 });
  assert.equal(e.bridge.bridgeYear, 2);

  const ratings = anchorRatings();
  for (const l of ["bl1", "bl2"]) onePass(l, json(path.join(dataDir, "seasons/2026", l, "season.json")).fixtures, ratings);
  const ids = Object.fromEntries(["bl1", "bl2"].map((l) => [l, second[l].clubs.map((c) => c.clubId)]));
  const start = { ...carryIntoSeason({ ratings, next: ids }).ratings };
  const rows = ["bl1", "bl2"].flatMap((l) => onePass(l, second[l].fixtures, start));
  close(e.total.logLoss, heldOutMetrics(rows, params).logLoss, "second year");

  const report = evaluationReport(e);
  assert.match(report, /Jahr 2 der Fortschreibung/);
  assert.match(report, /aber nicht ganz/);
  assert.doesNotMatch(report, /Vergleichbar ist die rechte Spalte\./);
});

test("which season: the one that ended this year, never quietly the one before", () => {
  assert.equal(seasonToCheck("2027-07-15"), 2026);
  assert.equal(seasonToCheck("2028-07-15T06:00:00Z"), 2027);
  const r = run(world(), "--as-of", "2028-07-15"); // the results of 2027/28 never arrived
  assert.equal(r.status, 1);
  assert.match(r.stderr, /seasons\/2027\/bl1\/season\.json does not exist/);
  assert.deepEqual(r.files, []);
  assert.equal(run(world(), "--season", "2026").status, 0, "and can be told which one is meant");
});

test("one missing result stops the check, nothing is written", () => {
  for (const goal of ["gh", "ga"]) {
    const r = run(world({ change: (s) => { delete s.bl2.fixtures[305][goal]; } }), "--season", "2026");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /1 of 306 bl2 matches have no result/);
    assert.deepEqual(r.files, []);
  }
});

test("a season inside the training window is refused, the first one after it is not", async () => {
  await assert.rejects(evaluateIncumbent({ dataDir: world({ fitSeasons: "2012/13–2026/27" }), season: 2026 }), /would not be independent/);
  await assert.rejects(evaluateIncumbent({ dataDir: world({ fitSeasons: "fifteen" }), season: 2026 }), /does not name its training window/);
  assert.equal((await evaluateIncumbent({ dataDir: world(), season: 2026 })).season, 2026);
});

test("without the bridge's configuration there is no silent fallback to old ratings", async () => {
  await assert.rejects(evaluateIncumbent({ dataDir: world({ bridge: false }), season: 2026 }), /no elo-bridge\.json/);
});

test("a match is judged on the ratings before it, in order of kickoff", () => {
  const clubs = ["A", "B", "C", "D"].map((clubId) => ({ clubId }));
  const anchorRatings = { A: 1600, B: 1500, C: 1550, D: 1450 };
  const fx = (id, day, h, a, gh, ga) => ({ id, kickoff: `2026-${day}T15:30:00Z`, homeClubId: h, awayClubId: a, gh, ga });
  // "late" belongs to an early matchday and was postponed behind "second".
  const fixtures = [fx("first", "08-14", "A", "B", 0, 2), fx("late", "09-02", "C", "A", 1, 1), fx("second", "08-21", "A", "D", 3, 0)];
  const get = (list) => Object.fromEntries(bridgedMatches({
    league: "bl1", clubs, fixtures: list, anchorRatings, resultsFrom: "2026-08-14",
  }).map((m) => [m.id, m]));
  const m = get(fixtures);

  assert.deepEqual([m.first.eloHome, m.first.eloAway], [1600, 1500], "its own result is not in it");
  const p = paramsFor("bl1");
  const afterFirst = 1600 + bridgeDelta(p, { homeGoals: 0, awayGoals: 2 }, 1600, 1500);
  assert.equal(m.second.eloHome, afterFirst);
  assert.equal(m.second.eloAway, 1450);
  assert.equal(m.late.eloAway, afterFirst + bridgeDelta(p, { homeGoals: 3, awayGoals: 0 }, afterFirst, 1450));

  const other = get(fixtures.map((f) => (f.id === "second" ? { ...f, gh: 0, ga: 5 } : f)));
  assert.deepEqual([other.second.eloHome, other.second.eloAway], [m.second.eloHome, m.second.eloAway]);
});

test("the yardstick: clubelo's column is the fit's own figure, the other is carried; closed-door seasons included", async () => {
  const dataDir = world();
  const { params } = json(path.join(dataDir, "season-params.json"));
  const e = await evaluateIncumbent({ dataDir, season: 2026 });
  for (const season of [2011, 2019, 2020, 2025]) {
    const { matches } = await loadTrainingData({ dataDir: DATA, window: [season, season] });
    const row = e.fitted.find((f) => f.season === season);
    assert.equal(row.matches, matches.length);
    close(row.clubelo, heldOutMetrics(matches, params).logLoss, `${season} on clubelo`);

    // The like-for-like column: carried from each club's first value of the season.
    const carried = ["bl1", "bl2"].flatMap((l) => {
      const list = loadTrainingSeason(l, season, DATA);
      const first = {};
      for (const m of list) { first[m.home] ??= m.eloHome; first[m.away] ??= m.eloAway; }
      return onePass(l, list.map((m) => ({ kickoff: m.kickoff, homeClubId: m.home, awayClubId: m.away, gh: m.homeGoals, ga: m.awayGoals, isGhost: m.isGhost })), first);
    });
    close(row.bridged, heldOutMetrics(carried, params).logLoss, `${season} carried`);
    assert.notEqual(row.bridged, row.clubelo);
  }
});

test("the report counts only the like-for-like column", () => {
  const m = { matches: 612, logLoss: 1.03, brier: 0.6, rps: 0.2, ece: 2 };
  const e = {
    season: 2026, window: { from: 2024, to: 2025 }, total: m, bl1: m, bl2: m,
    bridge: { anchorSnapshotId: "x", resultsFrom: "2026-08-07", bridgeYear: 1 },
    fitted: [{ season: 2024, clubelo: 1.09, bridged: 1.02 }, { season: 2025, clubelo: 1.01, bridged: 1.04 }],
  };
  assert.match(evaluationReport(e), /1 von 2 Saisons schlechter/);
  assert.doesNotMatch(evaluationReport(e), /über den Sommer übertragen/);
  assert.match(evaluationReport({ ...e, bridge: { ...e.bridge, bridgeYear: 2 } }), /Jahr 2 der Fortschreibung/);
});

// ---------------------------------------------------------------------------
//  refit.yml: with empty inputs only the check runs.
// ---------------------------------------------------------------------------

function refitWorkflowProblems(yml) {
  const job = (name) => new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  \\w+:\\n|$)`).exec(yml.slice(yml.indexOf("\njobs:")))?.[1] ?? "";
  const check = job("pruefen");
  const refit = job("refit");
  const problems = [];
  if (!/^ {4}if: \$\{\{ inputs\.window == '' && inputs\.folds == '' \}\}$/m.test(check)) problems.push("the check does not run on empty inputs");
  if (!/^ {4}if: \$\{\{ inputs\.window != '' \|\| inputs\.folds != '' \}\}$/m.test(refit)) problems.push("a refit can run on empty inputs");
  if (!check.includes("pipeline/src/refit/evaluateCli.mjs")) problems.push("the check does not call evaluateCli.mjs");
  if (/packages\/fit\/src\/cli|season-params|git push/.test(check)) problems.push("the check fits, proposes or pushes something");
  if (!/gh issue create/.test(check) || !/^ {2}issues: write$/m.test(yml)) problems.push("the report reaches nobody");
  return problems;
}

const refitYml = fs.readFileSync(path.join(REPO, ".github/workflows/refit.yml"), "utf8");

test("the scheduled run of refit.yml checks and reports, and never refits", () => {
  assert.deepEqual(refitWorkflowProblems(refitYml), []);
});

test("self-test: each broken half of refit.yml is caught", () => {
  for (const [from, to] of [
    ["if: ${{ inputs.window == '' && inputs.folds == '' }}", "if: ${{ inputs.monitor_season != '' }}"],
    ["    if: ${{ inputs.window != '' || inputs.folds != '' }}\n", ""],
    ["pipeline/src/refit/evaluateCli.mjs", "packages/fit/src/cli.mjs"],
    ["  issues: write\n", ""],
    ["gh issue create", "echo"],
  ]) {
    assert.ok(refitYml.includes(from), from);
    assert.notDeepEqual(refitWorkflowProblems(refitYml.replace(from, to)), [], from);
  }
});
