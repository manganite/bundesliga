import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// ============================================================================
//  The bridge switch in data.yml (epic #83, item 4.1).
//
//  STRUCTURAL only. Whether the date has passed is deliberately NOT checked: a
//  test about „today" would stop every deploy on the day after expiry — the
//  weather-report class CLAUDE.md warns about. Expiry is handled at run time
//  (the bridge switches itself off, grenzfaelle.md row 16).
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../..");

/** Problems with the switch line, given the workflow text and the bridge config (or null). */
export function bridgeSwitchProblems(dataYml, config) {
  const line = dataYml.split("\n").find((l) => l.includes("pipeline/src/cli.mjs")) ?? "";
  const m = /--elo-bridge-until\s+(\S+)/.exec(line);
  if (!m) return [];
  const problems = [];
  const until = m[1];
  const isDate = /^\d{4}-\d{2}-\d{2}$/.test(until);
  if (!isDate) problems.push(`--elo-bridge-until ${until} is no YYYY-MM-DD date`);
  if (!line.includes("--no-ratings-fetch")) problems.push("--elo-bridge-until without --no-ratings-fetch: the run would refuse it");
  if (!config) problems.push("--elo-bridge-until is set but data/elo-bridge.json is missing");
  else if (isDate && until > `${config.season + 1}-06-30`) {
    problems.push(`--elo-bridge-until ${until} reaches into the next season (config is for ${config.season}, see #77)`);
  }
  return problems;
}

const dataYml = fs.readFileSync(path.join(REPO, ".github/workflows/data.yml"), "utf8");
const cfgFile = path.join(REPO, "data/elo-bridge.json");
const config = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, "utf8")) : null;

test("the switch in data.yml is a date, on the results path, with a configuration, within its season", () => {
  assert.deepEqual(bridgeSwitchProblems(dataYml, config), []);
});

test("self-test: each broken form of the switch is caught", () => {
  const run = (flags) => `        run: node pipeline/src/cli.mjs --data-dir data ${flags}`;
  const cfg = { season: 2026 };
  assert.deepEqual(bridgeSwitchProblems(run("--no-ratings-fetch"), cfg), [], "no switch: nothing to check");
  assert.equal(bridgeSwitchProblems(run("--no-ratings-fetch --elo-bridge-until 30.06.2027"), cfg).length, 1);
  assert.equal(bridgeSwitchProblems(run("--elo-bridge-until 2027-06-30"), cfg).length, 1);
  assert.equal(bridgeSwitchProblems(run("--no-ratings-fetch --elo-bridge-until 2027-06-30"), null).length, 1);
  assert.equal(bridgeSwitchProblems(run("--no-ratings-fetch --elo-bridge-until 2027-07-01"), cfg).length, 1);
  assert.deepEqual(bridgeSwitchProblems(run("--no-ratings-fetch --elo-bridge-until 2027-06-30"), cfg), []);
});
