import test from "node:test";
import assert from "node:assert/strict";
import { promotions, longRun, bySeason, NEWCOMER } from "../src/seasonStartStudy.mjs";
import { loadAllTraining, isClean, fitRule } from "../src/eloBridgeFit.mjs";

// The two findings a plan for 2027/28 would rest on (#77,
// docs/verification/saisonstart-ohne-clubelo.md), recomputed from the committed
// training data. Closed seasons only, so neither can drift.

const proms = promotions(fitRule(Object.values(loadAllTraining()).flatMap((ms) => ms.filter(isClean))));

test("clubelo gives every club coming up from the 3. Liga the same start value: it does not rate that league", () => {
  assert.equal(Object.keys(proms).length, 14);
  for (const [season, p] of Object.entries(proms)) {
    assert.ok(p.up.length >= 2, season);
    assert.equal(new Set(p.values).size, 1, `${season}: ${p.values.join(" ")}`);
  }
});

test("a bridge in its second year costs no measurable accuracy, frozen ratings do", () => {
  const rows = longRun(2, NEWCOMER["Mittel der Absteiger"], proms);
  const bridged = bySeason(rows, (r) => r.extra * 1000);
  const frozen = bySeason(rows, (r) => r.frozenExtra * 1000);
  assert.equal(bridged.seasons, 13);
  assert.ok(Math.abs(bridged.mean) < 2 * bridged.se, `${bridged.mean} ± ${bridged.se}`);
  assert.ok(frozen.mean > 2 * frozen.se, `${frozen.mean} ± ${frozen.se}`);
});
