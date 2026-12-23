import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { validateBridgeConfig, BRIDGE_CONFIG_FILE } from "../src/eloBridgeRun.mjs";

// ============================================================================
//  The evidence behind data/elo-bridge.json (epic #83, D5; finding #85).
//
//  The file says: the anchor with this content contains no league match from
//  `resultsFrom` on. That is a claim about the committed archive and the played
//  fixtures before the anchor's last observation — both are immutable, so this
//  is a structural check, not a weather report about the running season.
//
//  „Contains" is decided the only way a league update shows: BOTH clubs moved
//  against the last complete snapshot before the match day. One club moving
//  alone is no league update (it is not zero-sum).
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../..");
const DATA = path.join(REPO, "data");
const config = validateBridgeConfig(JSON.parse(fs.readFileSync(path.join(DATA, BRIDGE_CONFIG_FILE), "utf8")));

const index = JSON.parse(fs.readFileSync(path.join(DATA, "ratings", "index.json"), "utf8")).snapshots;
const load = (id) => JSON.parse(fs.readFileSync(path.join(DATA, "ratings", "snapshots", `${id}.json`), "utf8"));

const anchorMetas = index.filter((m) => m.contentHash === config.anchorContentHash);
const lastObserved = anchorMetas.reduce((max, m) => (m.observedAt > max ? m.observedAt : max), "");
const anchorRatings = anchorMetas.length ? load(anchorMetas[0].snapshotId).ratings : null;

const fixtures = ["bl1", "bl2"].flatMap((l) =>
  JSON.parse(fs.readFileSync(path.join(DATA, "seasons", String(config.season), l, "season.json"), "utf8")).fixtures);

test("the anchor named by its content exists in the archive and covers every club of the season", () => {
  assert.ok(anchorMetas.length > 0, `no archived snapshot with content ${config.anchorContentHash}`);
  for (const fx of fixtures) {
    assert.ok(Number.isFinite(anchorRatings[fx.homeClubId]), fx.homeClubId);
    assert.ok(Number.isFinite(anchorRatings[fx.awayClubId]), fx.awayClubId);
  }
});

const complete = index
  .filter((m) => Object.keys(load(m.snapshotId).ratings).length >= 34)
  .sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt) || a.observedAt.localeCompare(b.observedAt));
const checked = fixtures.filter((fx) =>
  fx.gh != null && fx.ga != null && fx.kickoff.slice(0, 10) >= config.resultsFrom && fx.kickoff < lastObserved);

/** The matches among `matches` that `anchor` already contains: both clubs moved. */
function bookedIn(anchor, matches) {
  const booked = [];
  for (const fx of matches) {
    const pre = complete.filter((m) => m.effectiveAt < fx.kickoff.slice(0, 10)).at(-1);
    assert.ok(pre, `no complete snapshot before ${fx.id}`);
    const before = load(pre.snapshotId).ratings;
    if (anchor[fx.homeClubId] !== before[fx.homeClubId] && anchor[fx.awayClubId] !== before[fx.awayClubId]) {
      booked.push(fx.id);
    }
  }
  return booked;
}

test("no league match played after resultsFrom and before the anchor's last observation is in the anchor", () => {
  assert.ok(checked.length >= 36, `the evidence covers ${checked.length} matches, the file claims 36`);
  assert.deepEqual(bookedIn(anchorRatings, checked), [], "these league matches ARE in the anchor and would be booked twice");
});

test("self-test: an anchor that does contain a match is caught", () => {
  const fx = checked[0];
  const doctored = { ...anchorRatings, [fx.homeClubId]: anchorRatings[fx.homeClubId] + 7, [fx.awayClubId]: anchorRatings[fx.awayClubId] - 7 };
  assert.deepEqual(bookedIn(doctored, checked), [fx.id]);
  // One club moving alone is no league update and is not counted.
  const oneSided = { ...anchorRatings, [fx.homeClubId]: anchorRatings[fx.homeClubId] + 7 };
  assert.deepEqual(bookedIn(oneSided, checked), []);
});

test("resultsFrom is not after the season's first match, so no match is left out at the start", () => {
  const first = fixtures.reduce((min, fx) => (fx.kickoff < min ? fx.kickoff : min), fixtures[0].kickoff);
  assert.ok(config.resultsFrom <= first.slice(0, 10), `${config.resultsFrom} vs first kickoff ${first}`);
});
