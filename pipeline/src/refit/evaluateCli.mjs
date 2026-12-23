#!/usr/bin/env node
/**
 * The scheduled summer run (#107): check the shipped parameters, change nothing.
 *
 *   node pipeline/src/refit/evaluateCli.mjs [--season 2026 | --as-of 2027-07-15] [--data-dir data] [--out refit-output]
 *
 * Without --season: the season that ended in the year of the run (or of --as-of).
 * Writes evaluation.json and report.md to the output directory, never to data/.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { evaluateIncumbent, evaluationReport, seasonLabel, seasonToCheck } from "./evaluate.mjs";

const argv = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const ROOT = path.resolve(import.meta.dirname, "../../..");
const outDir = path.resolve(flag("out", path.join(ROOT, "refit-output")));
const seasonArg = flag("season");

try {
  if (seasonArg !== null && !/^\d{4}$/.test(seasonArg)) throw new Error(`--season must be a year like 2026, got ${JSON.stringify(seasonArg)}`);
  const evaluation = await evaluateIncumbent({
    dataDir: path.resolve(flag("data-dir", path.join(ROOT, "data"))),
    season: seasonArg === null ? seasonToCheck(flag("as-of", new Date().toISOString())) : Number(seasonArg),
  });
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, "evaluation.json"), `${JSON.stringify(evaluation, null, 2)}\n`);
  await fs.writeFile(path.join(outDir, "report.md"), evaluationReport(evaluation, { commit: process.env.GITHUB_SHA }));
  if (process.env.GITHUB_OUTPUT) {
    await fs.appendFile(process.env.GITHUB_OUTPUT, `season=${seasonLabel(evaluation.season)}\n`);
  }
  process.stdout.write(`${seasonLabel(evaluation.season)}: log-loss ${evaluation.total.logLoss.toFixed(4)} on ${evaluation.total.matches} matches\n`);
} catch (e) {
  process.stderr.write(`CHECK FAILED — nothing written:\n  ${e.message}\n`);
  process.exit(1);
}
