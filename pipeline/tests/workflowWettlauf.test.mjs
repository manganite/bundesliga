import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// ============================================================================
//  A queued run must not push from a stale state (#93).
//
//  On 2026-12-23 a dispatched and a scheduled results run started in the same
//  second. The concurrency group ran them one after the other — and the second
//  checked out the commit of ITS trigger time, not main after the first run,
//  so its push was rejected and the channel turned red. Two halves:
//
//    * checkout `ref: main` — a queued run of the SAME workflow computes on the
//      current state (a bare rebase would hide that it computed on stale input),
//    * `git pull --rebase` before `git push` — covers the OTHER workflow and a
//      human pushing in between; safe because the two jobs commit disjoint
//      paths (entkopplung.test.mjs), and a conflict fails loudly.
//
//  Same shape as deployTrigger.test.mjs: a pure check plus a self-test against
//  each half removed on its own.
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../..");
const wf = (name) => fs.readFileSync(path.join(REPO, ".github/workflows", name), "utf8");

/** The first job of a workflow — the one that computes and pushes. */
function firstJob(yml) {
  const lines = yml.split("\n");
  const start = lines.findIndex((l) => l === "jobs:");
  const body = [];
  let seenJob = false;
  for (const l of lines.slice(start + 1)) {
    if (/^  [A-Za-z_-]+:\s*$/.test(l)) {
      if (seenJob) break;
      seenJob = true;
    }
    body.push(l);
  }
  return body.join("\n");
}

/** Problems with the race protection of one workflow's pushing job. */
export function raceProblems(name, yml) {
  const job = firstJob(yml);
  const problems = [];
  if (!/- uses: actions\/checkout@v\d+\n\s+with:\n(\s+[a-z-]+: .*\n)*?\s+ref: main\b/.test(job)) {
    problems.push(`${name}: checkout without \`ref: main\` — a queued run computes on the commit of its trigger time`);
  }
  const lines = job.split("\n").map((l) => l.trim()).filter((l) => !l.startsWith("#"));
  const pull = lines.findIndex((l) => /^git pull --rebase\b/.test(l));
  const push = lines.findIndex((l) => /^git push\b/.test(l));
  if (push === -1) problems.push(`${name}: no git push found — the check would prove nothing`);
  else if (pull === -1 || pull > push) {
    problems.push(`${name}: git push without a git pull --rebase before it — the other channel's push rejects it`);
  }
  return problems;
}

for (const name of ["data.yml", "ratings.yml"]) {
  test(`${name}: a queued run computes on main and rebases before it pushes`, () => {
    assert.deepEqual(raceProblems(name, wf(name)), []);
  });
}

test("self-test: each half removed on its own is caught", () => {
  const ok = wf("data.yml");
  assert.deepEqual(raceProblems("ok", ok), []);
  const noRef = ok.replace(/\n\s+with:\n\s+ref: main\n/, "\n");
  assert.notEqual(noRef, ok, "the construction must actually remove the ref");
  assert.match(raceProblems("noRef", noRef).join("\n"), /ref: main/);
  const noPull = ok.replace(/\n\s+git pull --rebase origin main\n/, "\n");
  assert.notEqual(noPull, ok);
  assert.match(raceProblems("noPull", noPull).join("\n"), /pull --rebase/);
  // A pull AFTER the push protects nothing.
  const late = noPull.replace(/(\n(\s+)git push\n)/, "$1$2git pull --rebase origin main\n");
  assert.match(raceProblems("late", late).join("\n"), /pull --rebase/);
});
