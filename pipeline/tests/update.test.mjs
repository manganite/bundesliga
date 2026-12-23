import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  runUpdate, attachClubIds, extractRatings, backfillDates, backfillSnapshots, BACKFILL_DELAY_MS,
} from "../src/update.mjs";
import { normaliseSeason } from "../src/sources/openligadb.mjs";
import { RatingUnavailableError, defaultFetchText, FETCH_TIMEOUT_MS } from "../src/sources/clubelo.mjs";
import { readIndex, readSnapshot, resolveArchiveBase } from "../src/snapshots.mjs";

const SEASON = 2026;
const NOW = new Date("2026-09-10T04:00:00.000Z");

const CLUBS = {
  bl1: [
    { teamId: 40, teamName: "FC Bayern München", shortName: "Bayern", elo: 2000.9, csv: "Bayern" },
    { teamId: 7, teamName: "Borussia Dortmund", shortName: "Dortmund", elo: 1834.8, csv: "Dortmund" },
    { teamId: 6, teamName: "Bayer 04 Leverkusen", shortName: "Leverkusen", elo: 1804.0, csv: "Leverkusen" },
    { teamId: 1635, teamName: "RB Leipzig", shortName: "Leipzig", elo: 1761.9, csv: "RB Leipzig" },
  ],
  bl2: [
    { teamId: 9, teamName: "FC Schalke 04", shortName: "Schalke", elo: 1519.7, csv: "Schalke" },
    { teamId: 54, teamName: "Hertha BSC", shortName: "Hertha", elo: 1461.5, csv: "Hertha" },
    { teamId: 18, teamName: "1. FC Nürnberg", shortName: "Nürnberg", elo: 1458.7, csv: "Nuernberg" },
    { teamId: 15, teamName: "Karlsruher SC", shortName: "Karlsruhe", elo: 1435.8, csv: "Karlsruhe" },
  ],
};

const ROUNDS = [
  [[0, 1], [2, 3]], [[0, 2], [3, 1]], [[0, 3], [1, 2]],
  [[1, 0], [3, 2]], [[2, 0], [1, 3]], [[3, 0], [2, 1]],
];
// Matchdays 1–3 are played by 2026-09-10; 4–6 are still ahead.
const MATCHDAY_DATE = ["2026-08-14", "2026-08-21", "2026-08-28", "2026-09-18", "2026-09-25", "2026-10-02"];

function rawMatches(league) {
  const clubs = CLUBS[league];
  const out = [];
  ROUNDS.forEach((round, r) => {
    round.forEach(([h, a], j) => {
      const played = r < 3;
      out.push({
        matchID: Number(`${league === "bl1" ? 1 : 2}${r}${j}`),
        leagueSeason: SEASON,
        leagueName: `Test ${league} ${SEASON}`,
        group: { groupOrderID: r + 1 },
        matchDateTimeUTC: `${MATCHDAY_DATE[r]}T15:30:00Z`,
        team1: clubs[h],
        team2: clubs[a],
        matchIsFinished: played,
        matchResults: played ? [{ resultTypeID: 2, pointsTeam1: 2, pointsTeam2: 0 }] : [],
      });
    });
  });
  return out;
}

/** clubelo's daily CSV needs >= 100 rows to be trusted; pad with filler. */
function dailyCsv(date, bump = 0) {
  const rows = ["Rank,Club,Country,Level,Elo,From,To"];
  for (const league of ["bl1", "bl2"]) {
    for (const c of CLUBS[league]) {
      rows.push(`1,${c.csv},GER,1,${c.elo + bump},${date},${date}`);
    }
  }
  for (let i = 0; i < 120; i++) rows.push(`${i + 50},Filler${i},ENG,1,${1500 + i},${date},${date}`);
  return rows.join("\n");
}

function clubHistoryCsv(club) {
  const rows = ["Rank,Club,Country,Level,Elo,From,To"];
  for (let i = 0; i < 80; i++) {
    const d = new Date(Date.UTC(2026, 4, 1));
    d.setUTCDate(d.getUTCDate() + i * 2);
    const from = d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 1);
    const to = d.toISOString().slice(0, 10);
    rows.push(`1,${club.csv},GER,1,${club.elo - 20 + i * 0.25},${from},${to}`);
  }
  return rows.join("\n");
}

function makeSources({ bump = 0, results = null } = {}) {
  const calls = { json: [], text: [] };
  const fetchJson = async (url) => {
    calls.json.push(url);
    if (/getmatchdata\/bl1$/.test(url)) return rawMatches("bl1").slice(0, 2);
    const m = url.match(/getmatchdata\/(bl1|bl2)\/(\d+)/);
    if (m) {
      const raw = rawMatches(m[1]);
      return results ? results(m[1], raw) : raw;
    }
    throw new Error(`unexpected json url ${url}`);
  };
  const fetchText = async (url) => {
    calls.text.push(url);
    const daily = url.match(/clubelo\.com\/(\d{4}-\d{2}-\d{2})$/);
    if (daily) return dailyCsv(daily[1], bump);
    const name = url.split("/").pop();
    const club = [...CLUBS.bl1, ...CLUBS.bl2].find((c) => c.csv.replace(/\s/g, "") === name || c.csv === name);
    if (club) return clubHistoryCsv(club);
    throw new Error(`unexpected text url ${url}`);
  };
  return { fetchJson, fetchText, calls };
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.playoff]  give the synthetic season a relegation
 *   play-off. Off by default: the pairing simulation is the expensive part of
 *   the run and only one test needs it, so the rest stay fast.
 */
async function makeDataDir({ playoff = false } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bl-pipe-"));
  await fs.mkdir(path.join(dir, "seasons", String(SEASON)), { recursive: true });
  const leagueConfig = {
    clubCount: 4,
    matchdayCount: 6,
    pointsForWin: 3,
    pointsForDraw: 1,
    tiebreakCriteria: ["goalDifference", "goalsFor", "h2hAggregate", "h2hAwayGoals", "awayGoals"],
    // Targets are season configuration (§7); the artefact step needs them.
    targets: {
      meister: { places: 1, from: 1, to: 1, label: "Meister" },
      dritter: { places: 1, from: 3, to: 3, label: "Relegationsplatz" },
      abstieg: { places: 1, from: 4, to: 4, label: "Abstieg" },
    },
    playoffPlaces: playoff ? [3] : [],
  };
  const relegationPlayoff = playoff
    ? {
      exists: true,
      between: ["bl1:3", "bl2:3"],
      legs: 2,
      lastSeasonWithAwayGoals: "2020/21",
      firstSeasonWithout: "2021/22",
      awayGoalsApply: false,
      homeOrderRule: "fewerRestDaysBeforeFirstLegHostsSecondLeg",
      playoffDates: null,
      lastLeagueMatchdayDates: null,
      lotDrawn: null,
      parameterLeague: "bl1",
      extraTime: { factor: 1 / 3, applyDixonColes: false },
      penaltyPrior: 0.5,
    }
    : { exists: false };
  await fs.writeFile(
    path.join(dir, "seasons", String(SEASON), "config.json"),
    JSON.stringify({ season: SEASON, leagues: { bl1: leagueConfig, bl2: leagueConfig }, relegationPlayoff }, null, 2),
  );
  await fs.writeFile(
    path.join(dir, "season-params.json"),
    JSON.stringify({ procedureVersion: "track-c-part0-v1", params: {} }, null, 2),
  );
  return dir;
}

const silent = () => {};

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
//  ENTKOPPLUNG (Brief 34): the results path, without clubelo.
// ---------------------------------------------------------------------------

test("with fetchRatings:false the run touches clubelo NOT ONCE and still writes results", async () => {
  const dataDir = await makeDataDir();
  // First a normal run, so the archive holds a complete snapshot to fall back on.
  const seed = makeSources();
  await runUpdate({ dataDir, fetchJson: seed.fetchJson, fetchText: seed.fetchText, now: NOW, log: silent });

  // AND THEN TAKE THE BACKFILL DATES AWAY AGAIN. Without this the first version
  // of this test passed for the wrong reason: the seed run had already filled
  // every required date, so the backfill — the heaviest clubelo caller in the
  // repository — was simply never reached, and the „not once" claim went
  // untested (Codex-Befund zu PR #51). A results run must survive a gap in the
  // archive, because filling that gap is the ratings job's business.
  const dir = resolveArchiveBase(dataDir, {});
  const idx = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
  const keep = idx.snapshots.filter((sn) => sn.effectiveAt === NOW.toISOString().slice(0, 10));
  assert.ok(keep.length, "the daily snapshot survives; the backfilled history does not");
  assert.ok(keep.length < idx.snapshots.length, "there were backfilled dates to remove");
  await fs.writeFile(path.join(dir, "index.json"), JSON.stringify({ ...idx, snapshots: keep }, null, 2));

  // Now the results path. The assertion is on the CALL COUNT, not on a throwing
  // stub: `backfillSnapshots` catches a failed history fetch per club and
  // records it as a gap, so a stub that merely throws is swallowed and proves
  // nothing. „Not once" is a statement about requests made, so requests are what
  // gets counted.
  const { fetchJson } = makeSources();
  const clubeloCalls = [];
  const later = new Date("2026-09-19T04:00:00.000Z");
  const r = await runUpdate({
    dataDir,
    fetchJson,
    fetchText: async (url) => {
      clubeloCalls.push(url);
      throw new Error(`clubelo must not be contacted: ${url}`);
    },
    now: later,
    fetchRatings: false,
    log: silent,
  });
  assert.deepEqual(clubeloCalls, [], "the results path must not make a single clubelo request");
  assert.equal(r.changed, true, "results and forecast were still written");

  const meta = JSON.parse(await fs.readFile(path.join(dataDir, "meta.json"), "utf8"));
  // The forecast carries the archive's date, not today's — that is the honest
  // stamp the app shows, and it is what makes running on old ratings legitimate.
  assert.equal(meta.ratingsEffectiveAt, NOW.toISOString().slice(0, 10));
  assert.ok(meta.resultsUpdatedAt, "results have their own clock");

  const outlook = JSON.parse(
    await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "outlook.json"), "utf8"),
  );
  assert.equal(outlook.ratingsEffectiveAt, NOW.toISOString().slice(0, 10));
  const provenances = new Set(Object.values(outlook.ratingProvenance).map((p) => p.provenance));
  assert.deepEqual([...provenances], ["archived"], "not claimed as live");
});

test("the results path archives NOTHING — the archive records what clubelo published", async () => {
  const dataDir = await makeDataDir();
  const seed = makeSources();
  await runUpdate({ dataDir, fetchJson: seed.fetchJson, fetchText: seed.fetchText, now: NOW, log: silent });
  const before = await readIndex(resolveArchiveBase(dataDir, {}));

  const { fetchJson } = makeSources();
  await runUpdate({
    dataDir, fetchJson, fetchText: async () => { throw new Error("no"); },
    now: new Date("2026-09-19T04:00:00.000Z"), fetchRatings: false, log: silent,
  });
  const after = await readIndex(resolveArchiveBase(dataDir, {}));
  assert.equal(after.snapshots.length, before.snapshots.length, "no snapshot invented from a fallback");
});

test("without any complete archived snapshot the results path fails rather than forecasting on a hole", async () => {
  const dataDir = await makeDataDir();
  const { fetchJson } = makeSources();
  await assert.rejects(
    () => runUpdate({
      dataDir, fetchJson, fetchText: async () => { throw new Error("no"); },
      now: NOW, fetchRatings: false, log: silent,
    }),
    /no archived snapshot covers every club/,
  );
});

test("a first run detects the season, archives, backfills and writes", async () => {
  const dataDir = await makeDataDir();
  const { fetchJson, fetchText } = makeSources();
  const r = await runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent });

  assert.equal(r.changed, true);
  assert.equal(r.season, SEASON);
  assert.equal(r.dataUpdatedAt, NOW.toISOString());

  // The season was never hardcoded — it came from the source.
  const season = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "season.json"), "utf8"));
  assert.equal(season.season, SEASON);
  assert.equal(season.fixtures.length, 12);
  assert.equal(season.fixtures.filter((f) => f.gh !== undefined).length, 6);

  // Snapshots exist and carry both timestamps.
  const index = JSON.parse(await fs.readFile(path.join(dataDir, "ratings", "index.json"), "utf8"));
  assert.ok(index.snapshots.length > 1, "backfill plus today's snapshot");
  for (const s of index.snapshots) {
    assert.ok(s.observedAt && s.effectiveAt);
  }

  // Backfill covered the three played matchdays but not the future ones.
  assert.ok(r.backfill.dates.every((d) => d <= "2026-09-10"), "no future date may be backfilled");
  assert.ok(r.backfill.dates.length >= 3);
});

test("the pre-match dataset separates the two provenance groups", async () => {
  const dataDir = await makeDataDir();
  const { fetchJson, fetchText } = makeSources();
  await runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent });

  const pm = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "prematch.json"), "utf8"));
  assert.ok(pm.entries.length > 0);
  // Everything here was reconstructed today for matches already played, so it
  // must be backfilled — never presentable as „die damalige Prognose".
  const played = pm.entries.filter((e) => e.kickoff < NOW.toISOString());
  assert.ok(played.length > 0);
  assert.ok(
    played.every((e) => e.provenance === "backfilled"),
    "ratings reconstructed after kickoff cannot be contemporaneous",
  );
  assert.ok(pm.entries.every((e) => e.ratingSnapshotId && e.rule && e.modelVersion));
});

test("re-running with unchanged data commits nothing and leaves dataUpdatedAt alone", async () => {
  const dataDir = await makeDataDir();
  const { fetchJson, fetchText } = makeSources();
  const first = await runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent });
  assert.equal(first.changed, true);

  const before = await fs.readFile(path.join(dataDir, "meta.json"), "utf8");
  const later = new Date("2026-09-10T06:00:00.000Z");
  const second = await runUpdate({ dataDir, fetchJson, fetchText, now: later, log: silent });

  assert.equal(second.changed, false, "a check that found nothing new must not commit");
  assert.equal(second.dataUpdatedAt, first.dataUpdatedAt);
  assert.equal(await fs.readFile(path.join(dataDir, "meta.json"), "utf8"), before, "meta.json must be byte-identical");
});

test("a genuine data change moves dataUpdatedAt", async () => {
  const dataDir = await makeDataDir();
  const a = makeSources();
  await runUpdate({ dataDir, fetchJson: a.fetchJson, fetchText: a.fetchText, now: NOW, log: silent });

  // Matchday 4 is now played.
  const withMore = makeSources({
    bump: 5,
    results: (league, raw) => raw.map((m) => (m.group.groupOrderID === 4
      ? { ...m, matchIsFinished: true, matchResults: [{ resultTypeID: 2, pointsTeam1: 1, pointsTeam2: 3 }] }
      : m)),
  });
  const later = new Date("2026-09-19T04:00:00.000Z");
  const r = await runUpdate({ dataDir, fetchJson: withMore.fetchJson, fetchText: withMore.fetchText, now: later, log: silent });

  assert.equal(r.changed, true);
  assert.equal(r.dataUpdatedAt, later.toISOString());
  assert.ok(r.changes.some((c) => /fixtures\/results/.test(c)));
});

// §5.1: on failure nothing is committed and no status field is written.
test("a verification failure leaves the repository untouched", async () => {
  const dataDir = await makeDataDir();
  const broken = makeSources({ results: (league, raw) => raw.slice(0, 8) }); // truncated fetch
  await assert.rejects(
    () => runUpdate({ dataDir, fetchJson: broken.fetchJson, fetchText: broken.fetchText, now: NOW, log: silent }),
    /verification problem/,
  );

  const entries = await fs.readdir(dataDir);
  assert.ok(!entries.includes("ratings"), "no snapshot may be archived when a gate failed");
  assert.ok(!entries.includes("meta.json"), "no status field is written on failure");
});

test("an unresolvable club fails the job rather than guessing", async () => {
  const dataDir = await makeDataDir();
  const unknown = makeSources({
    results: (league, raw) => raw.map((m) => (m.matchID === 100
      ? { ...m, team1: { teamId: 99999, teamName: "SV Neuling", shortName: "Neuling" } }
      : m)),
  });
  await assert.rejects(
    () => runUpdate({ dataDir, fetchJson: unknown.fetchJson, fetchText: unknown.fetchText, now: NOW, log: silent }),
    /no clubelo mapping/,
  );
  assert.ok(!(await fs.readdir(dataDir)).includes("meta.json"));
});

test("a club missing from the clubelo snapshot blocks the commit", async () => {
  const dataDir = await makeDataDir();
  const { fetchJson } = makeSources();
  const fetchText = async (url) => {
    if (/clubelo\.com\/\d{4}-\d{2}-\d{2}$/.test(url)) {
      return dailyCsv(url.split("/").pop()).split("\n").filter((l) => !l.startsWith("1,Bayern,")).join("\n");
    }
    return makeSources().fetchText(url);
  };
  await assert.rejects(
    () => runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent }),
    /no usable clubelo rating/,
  );
});

test("a missing season configuration stops the pipeline rather than inventing rules", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "bl-pipe-"));
  const { fetchJson, fetchText } = makeSources();
  await assert.rejects(
    () => runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent }),
    /no season configuration/,
  );
});

// ---------------------------------------------------------------------------
// units
// ---------------------------------------------------------------------------

test("attachClubIds resolves every club and keeps both names", () => {
  const s = attachClubIds(normaliseSeason("bl1", SEASON, rawMatches("bl1")));
  assert.equal(s.clubs.length, 4);
  assert.ok(s.fixtures.every((f) => f.homeClubId && f.awayClubId && f.homeName && f.awayName));
});

test("extractRatings reports missing clubs instead of substituting", () => {
  const s = attachClubIds(normaliseSeason("bl1", SEASON, rawMatches("bl1")));
  const snapshot = {
    rows: [{ club: "Bayern", elo: 2000.9 }, { club: "Dortmund", elo: 1834.8 }],
  };
  const { ratings, missing } = extractRatings(s.clubs, snapshot);
  assert.deepEqual(Object.keys(ratings).sort(), ["Bayern", "Dortmund"]);
  assert.equal(missing.length, 2);
  // Structured, so the carry-forward step can work with club ids rather than
  // parsing a message back apart.
  assert.ok(missing.every((m) => m.clubId && m.name && m.clubeloCsvName));
  assert.ok(missing.some((m) => m.clubId === "Leverkusen"));
});

test("backfill brackets each matchday and never reaches into the future", () => {
  const fixtures = [
    { matchday: 1, kickoff: "2026-08-14T15:30:00Z" },
    { matchday: 1, kickoff: "2026-08-15T15:30:00Z" },
    { matchday: 2, kickoff: "2026-08-21T15:30:00Z" },
    { matchday: 6, kickoff: "2026-10-02T15:30:00Z" },
  ];
  const dates = backfillDates(fixtures, "2026-09-10");
  assert.deepEqual(dates, [
    "2026-08-13", // day before matchday 1 — the forecast rule's pre-match date
    "2026-08-14", // kickoff dates themselves — clubelo's pre-match value
    "2026-08-15",
    "2026-08-16", // day after matchday 1 — the direction gate's post value
    "2026-08-20",
    "2026-08-21",
    "2026-08-22",
  ]);
  // Matchday 6 is entirely in the future and must contribute nothing.
  assert.ok(dates.every((d) => d <= "2026-09-10"), "a future date cannot have been published");
  assert.ok(!dates.some((d) => d.startsWith("2026-10")));
});

// v5.7 Part 2.4 — the backfill is the only path that hits clubelo dozens of
// times in a row, so it pauses between requests. Tests must never loop against
// the live API, so the delay is injectable and set to 0 here.
test("the backfill pauses between clubelo requests", async () => {
  assert.equal(BACKFILL_DELAY_MS, 750, "the politeness delay must be present and non-trivial");

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bl-delay-"));
  const stamps = [];
  const fetchText = async (url) => {
    stamps.push(Date.now());
    const club = [...CLUBS.bl1, ...CLUBS.bl2].find((c) => c.csv.replace(/\s/g, "") === url.split("/").pop());
    return clubHistoryCsv(club ?? CLUBS.bl1[0]);
  };

  const clubs = CLUBS.bl1.map((c) => ({ clubId: c.shortName, clubeloUrlName: c.csv.replace(/\s/g, "") }));
  await backfillSnapshots({
    ratingsDir: dir, clubs, dates: ["2026-06-01"], observedAt: "2026-06-01T04:00:00.000Z",
    fetchText, delayMs: 40,
  });

  assert.equal(stamps.length, clubs.length);
  for (let i = 1; i < stamps.length; i++) {
    assert.ok(stamps[i] - stamps[i - 1] >= 35, `no pause between request ${i - 1} and ${i}`);
  }
});

// v5.7 Part 2.5 — pointing the archive elsewhere is a configuration change.
test("the ratings archive can be relocated by configuration alone", async () => {
  const dataDir = await makeDataDir();
  const elsewhere = await fs.mkdtemp(path.join(os.tmpdir(), "bl-archive-"));
  const { fetchJson, fetchText } = makeSources();

  await runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent, ratingsDir: elsewhere });

  // The archive landed at the configured base, not under data/.
  assert.ok((await fs.readdir(elsewhere)).includes("index.json"));
  assert.ok(!(await fs.readdir(dataDir)).includes("ratings"));
  // And the derived data still resolved against it.
  const pm = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "prematch.json"), "utf8"));
  assert.ok(pm.entries.length > 0);
});

// ---------------------------------------------------------------------------
// v5.7 Addendum 2.6 — bounded carry-forward. Fail-closed stays the default.
// ---------------------------------------------------------------------------

/** Sources where one club has vanished from the daily CSV, as clubelo did. */
function makeSourcesWithMissingClub(missingCsvName) {
  const s = makeSources();
  const fetchText = async (url) => {
    const text = await s.fetchText(url);
    if (/clubelo\.com\/\d{4}-\d{2}-\d{2}$/.test(url)) {
      return text.split("\n").filter((l) => !l.startsWith(`1,${missingCsvName},`)).join("\n");
    }
    return text;
  };
  return { fetchJson: s.fetchJson, fetchText };
}

test("a club absent from the snapshot still fails the job without the flag", async () => {
  const dataDir = await makeDataDir();
  const { fetchJson, fetchText } = makeSourcesWithMissingClub("Bayern");
  await assert.rejects(
    () => runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent }),
    /no usable clubelo rating/,
  );
  assert.ok(!(await fs.readdir(dataDir)).includes("meta.json"), "nothing may be written");
});

test("with the flag the club is carried, marked, and the archive stays truthful", async () => {
  const dataDir = await makeDataDir();
  // First a clean run, so the archive holds a rating for every club.
  const clean = makeSources();
  await runUpdate({ dataDir, fetchJson: clean.fetchJson, fetchText: clean.fetchText, now: NOW, log: silent });

  // Now Bayern vanishes from the daily CSV, one day later.
  const later = new Date("2026-09-11T04:00:00.000Z");
  const gone = makeSourcesWithMissingClub("Bayern");
  const messages = [];
  const r = await runUpdate({
    dataDir, fetchJson: gone.fetchJson, fetchText: gone.fetchText, now: later,
    carryForwardUntil: "2026-10-31", log: (m) => messages.push(m),
  });

  assert.equal(r.carried.length, 1);
  assert.equal(r.carried[0].clubId, "Bayern");
  assert.equal(r.carried[0].effectiveAt, "2026-09-10", "the real date of the rating, not today");
  assert.equal(r.carried[0].ageDays, 1);

  // Logged loudly, so the Actions notification is a truthful record.
  assert.ok(messages.some((m) => /CARRIED FORWARD/.test(m)));

  // The outlook marks it per club; every other club stays live.
  const outlook = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "outlook.json"), "utf8"));
  assert.equal(outlook.ratingProvenance.Bayern.provenance, "carried-forward");
  assert.equal(outlook.ratingProvenance.Bayern.effectiveAt, "2026-09-10");
  assert.equal(outlook.ratingProvenance.Dortmund.provenance, "live");

  // The ARCHIVE records what clubelo actually published — no fabricated row.
  const index = JSON.parse(await fs.readFile(path.join(dataDir, "ratings", "index.json"), "utf8"));
  const todaySnap = index.snapshots.find((s) => s.effectiveAt === "2026-09-11");
  const snap = JSON.parse(await fs.readFile(
    path.join(dataDir, "ratings", "snapshots", `${todaySnap.snapshotId}.json`), "utf8",
  ));
  assert.equal(snap.ratings.Bayern, undefined, "a carried value must never enter the archive as an observation");
  assert.ok(snap.ratings.Dortmund !== undefined);
});

test("the marker is self-clearing — once clubelo lists the club again it is live", async () => {
  const dataDir = await makeDataDir();
  const clean = makeSources();
  await runUpdate({ dataDir, fetchJson: clean.fetchJson, fetchText: clean.fetchText, now: NOW, log: silent });

  const gone = makeSourcesWithMissingClub("Bayern");
  await runUpdate({
    dataDir, fetchJson: gone.fetchJson, fetchText: gone.fetchText,
    now: new Date("2026-09-11T04:00:00.000Z"), carryForwardUntil: "2026-10-31", log: silent,
  });

  // clubelo resumes. No manual reset, no migration.
  const back = makeSources({ bump: 3 });
  const r = await runUpdate({
    dataDir, fetchJson: back.fetchJson, fetchText: back.fetchText,
    now: new Date("2026-09-12T04:00:00.000Z"), carryForwardUntil: "2026-10-31", log: silent,
  });
  assert.deepEqual(r.carried, []);
  const outlook = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "outlook.json"), "utf8"));
  assert.equal(outlook.ratingProvenance.Bayern.provenance, "live");
});

test("a club with an intervening known fixture is not carried, flag or not", async () => {
  const dataDir = await makeDataDir();
  const clean = makeSources();
  await runUpdate({ dataDir, fetchJson: clean.fetchJson, fetchText: clean.fetchText, now: NOW, log: silent });

  // Matchday 4 is on 2026-09-18; asking on the 19th puts a played fixture in
  // the gap, so the step-function argument no longer holds.
  const gone = makeSourcesWithMissingClub("Bayern");
  await assert.rejects(
    () => runUpdate({
      dataDir, fetchJson: gone.fetchJson, fetchText: gone.fetchText,
      now: new Date("2026-09-19T04:00:00.000Z"), carryForwardUntil: "2026-10-31", log: silent,
    }),
    /known fixture\(s\) fall between/,
  );
});

// ---------------------------------------------------------------------------
//  clubelo not there at all (2026-08-20 migration outage).
//
//  The operator rebuilt the website and switched the API off before bringing it
//  up on the new server. api.clubelo.com accepted TCP connections and then never
//  answered; the run hung for five minutes and died with a bare „fetch failed".
//  Because the ratings gate sits before everything, that meant NO data at all —
//  results included — for as long as the outage lasted.
//
//  The fallback routes this through the machinery a single absent club already
//  uses. What must NOT change: the default, and the loudness of anything that
//  might be format drift or a policy change after the relaunch.
// ---------------------------------------------------------------------------

/** clubelo answers for club histories but not for the daily CSV. */
function makeSourcesWithDailyFailure(makeError) {
  const s = makeSources();
  const fetchText = async (url) => {
    if (/clubelo\.com\/\d{4}-\d{2}-\d{2}$/.test(url)) throw makeError(url);
    return s.fetchText(url);
  };
  return { fetchJson: s.fetchJson, fetchText };
}

const unreachable = (url) => new RatingUnavailableError(`${url} -> unreachable: ECONNREFUSED`);

/**
 * Every club of both leagues, by id. „All clubs carried" is the whole claim of
 * the fallback, so the tests below check the exact SET — a lower bound would
 * pass while a club quietly failed to carry.
 */
const ALL_CLUB_IDS = [...CLUBS.bl1, ...CLUBS.bl2].map((c) => c.shortName).sort();
const carriedIds = (r) => r.carried.map((c) => c.clubId).sort();

test("an unreachable clubelo still fails the job without the flag", async () => {
  const dataDir = await makeDataDir();
  const { fetchJson, fetchText } = makeSourcesWithDailyFailure(unreachable);
  await assert.rejects(
    () => runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent }),
    /unreachable/,
  );
  assert.ok(!(await fs.readdir(dataDir)).includes("meta.json"), "nothing may be written");
});

test("with the flag an unreachable clubelo falls back to the archive — every club carried", async () => {
  const dataDir = await makeDataDir();
  const clean = makeSources();
  await runUpdate({ dataDir, fetchJson: clean.fetchJson, fetchText: clean.fetchText, now: NOW, log: silent });
  const indexBefore = JSON.parse(await fs.readFile(path.join(dataDir, "ratings", "index.json"), "utf8"));

  const later = new Date("2026-09-11T04:00:00.000Z");
  const down = makeSourcesWithDailyFailure(unreachable);
  const messages = [];
  const r = await runUpdate({
    dataDir, fetchJson: down.fetchJson, fetchText: down.fetchText, now: later,
    carryForwardUntil: "2026-10-31", log: (m) => messages.push(m),
  });

  // Every club of both leagues is carried, from the real date of the rating.
  assert.deepEqual(carriedIds(r), ALL_CLUB_IDS, "every club of both leagues has to be carried");
  assert.ok(r.carried.every((c) => c.effectiveAt === "2026-09-10" && c.ageDays === 1));
  assert.ok(messages.some((m) => /falling back to the archive/.test(m)));

  // Marked per club, never silently presented as current.
  const outlook = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "outlook.json"), "utf8"));
  assert.ok(Object.values(outlook.ratingProvenance).every((p) => p.provenance === "carried-forward"));

  // And the archive gains NOTHING: it records only what clubelo published.
  const indexAfter = JSON.parse(await fs.readFile(path.join(dataDir, "ratings", "index.json"), "utf8"));
  assert.equal(indexAfter.snapshots.length, indexBefore.snapshots.length,
    "a day clubelo never answered must leave no snapshot behind");
  assert.ok(!indexAfter.snapshots.some((s) => s.effectiveAt === "2026-09-11"));
  assert.ok(messages.some((m) => /nothing archived/.test(m)));
});

test("a 5xx counts as unreachable, a 4xx does not", async () => {
  const dataDir = await makeDataDir();
  const clean = makeSources();
  await runUpdate({ dataDir, fetchJson: clean.fetchJson, fetchText: clean.fetchText, now: NOW, log: silent });
  const later = new Date("2026-09-11T04:00:00.000Z");

  // 502 — the shape of the earlier August outage. Carried.
  const five = makeSourcesWithDailyFailure((url) => new RatingUnavailableError(`${url} -> HTTP 502`));
  const r = await runUpdate({
    dataDir, fetchJson: five.fetchJson, fetchText: five.fetchText, now: later,
    carryForwardUntil: "2026-10-31", log: silent,
  });
  assert.deepEqual(carriedIds(r), ALL_CLUB_IDS);

  // 404 — a moved endpoint or a new auth requirement. That is a policy change
  // and has to surface, not be papered over for up to 42 days.
  const four = makeSourcesWithDailyFailure((url) => new Error(`${url} -> HTTP 404`));
  await assert.rejects(
    () => runUpdate({
      dataDir, fetchJson: four.fetchJson, fetchText: four.fetchText, now: later,
      carryForwardUntil: "2026-10-31", log: silent,
    }),
    /HTTP 404/,
  );
});

test("a response that parses wrong is never carried over — drift must stay loud", async () => {
  const dataDir = await makeDataDir();
  const clean = makeSources();
  await runUpdate({ dataDir, fetchJson: clean.fetchJson, fetchText: clean.fetchText, now: NOW, log: silent });

  // The playbook's real worry after the relaunch: the body arrives and is not
  // what it used to be. Falling back would hide that for weeks.
  const drifted = makeSources();
  const fetchText = async (url) => (/clubelo\.com\/\d{4}-\d{2}-\d{2}$/.test(url)
    ? "Rank;Club;Country;Level;Elo;From;To\n1;Bayern;GER;1;2000;2026-09-01;2026-09-30"
    : drifted.fetchText(url));
  await assert.rejects(
    () => runUpdate({
      dataDir, fetchJson: drifted.fetchJson, fetchText, now: new Date("2026-09-11T04:00:00.000Z"),
      carryForwardUntil: "2026-10-31", log: silent,
    }),
    /unexpected header/,
  );
});

test("the fallback reaches only to the next kickoff — it does not carry a matchday", async () => {
  // THE LIMIT OF THIS MECHANISM, pinned so nobody promises more than it does.
  //
  // Rule 5 of the carry-forward evaluation refuses when a KNOWN fixture falls in
  // the gap — scheduled, not merely played, because by the time the run asks, the
  // match may be over and the rating provably moved. So the fallback keeps the
  // pipeline alive right up to the next kickoff and then correctly stops: on a
  // matchday, an unreachable clubelo still fails the job.
  //
  // Results reaching the app while the ratings are stale is a DIFFERENT problem
  // and needs the two-clock separation (pipeline-ausfallverhalten.md §4, Weg B).
  const dataDir = await makeDataDir();
  const clean = makeSources();
  await runUpdate({ dataDir, fetchJson: clean.fetchJson, fetchText: clean.fetchText, now: NOW, log: silent });

  const down = makeSourcesWithDailyFailure(unreachable);
  const run = (iso) => runUpdate({
    dataDir, fetchJson: down.fetchJson, fetchText: down.fetchText,
    now: new Date(iso), carryForwardUntil: "2026-10-31", log: silent,
  });

  // Matchday 4 is 2026-09-18. The day before, the gap is still clean.
  const before = await run("2026-09-17T04:00:00.000Z");
  assert.deepEqual(carriedIds(before), ALL_CLUB_IDS, "up to the eve of a matchday the fallback carries every club");

  // On the matchday itself it refuses, and the run fails closed.
  await assert.rejects(() => run("2026-09-18T20:00:00.000Z"), /known fixture\(s\) fall between/);
});

test("an unreachable clubelo is reported with its URL and its cause", async () => {
  // Node's bare „fetch failed" names neither. Against a closed local port, so
  // this never touches the live API.
  await assert.rejects(
    () => defaultFetchText("http://127.0.0.1:1/2026-09-11", { timeoutMs: 2000 }),
    (e) => {
      assert.ok(e instanceof RatingUnavailableError, "a dead socket is an availability failure");
      assert.match(e.message, /127\.0\.0\.1:1/, "the URL has to be in the message");
      assert.match(e.message, /ECONNREFUSED|unreachable/, "and so does the cause");
      return true;
    },
  );
  assert.ok(FETCH_TIMEOUT_MS > 0 && FETCH_TIMEOUT_MS <= 60_000, "the wait must be bounded");
});

// ---------------------------------------------------------------------------
//  The relegation play-off artefact (§6) — written by the run, at season level.
// ---------------------------------------------------------------------------

test("a season without a play-off still gets an artefact that says so", async () => {
  const dataDir = await makeDataDir();
  const { fetchJson, fetchText } = makeSources();
  await runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent });

  const file = path.join(dataDir, "seasons", String(SEASON), "playoff.json");
  const playoff = JSON.parse(await fs.readFile(file, "utf8"));
  assert.equal(playoff.exists, false);
  assert.deepEqual(playoff.pairings, []);
  // An ABSENT file and a season without a play-off would be indistinguishable.
  assert.ok(playoff.reason);
});

test("the play-off artefact is written once at season level and both views agree", async () => {
  const dataDir = await makeDataDir({ playoff: true });
  const { fetchJson, fetchText } = makeSources();
  const r = await runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent });
  assert.ok(r.changes.includes("relegation play-off"));

  const seasonDir = path.join(dataDir, "seasons", String(SEASON));
  const playoff = JSON.parse(await fs.readFile(path.join(seasonDir, "playoff.json"), "utf8"));
  assert.equal(playoff.exists, true);

  // One file, not one per league: a per-league copy could drift.
  for (const league of ["bl1", "bl2"]) {
    await assert.rejects(() => fs.readFile(path.join(seasonDir, league, "playoff.json"), "utf8"));
  }

  // Four clubs per league, so every pairing is present.
  assert.equal(playoff.pairings.length, 16);
  for (const p of playoff.pairings) assert.ok(Object.is(p.pBl2Wins, 1 - p.pBl1Wins));

  // Both league views exist and compose out of those same numbers.
  const bl1Outlook = JSON.parse(await fs.readFile(path.join(seasonDir, "bl1", "outlook.json"), "utf8"));
  for (const club of bl1Outlook.clubs) {
    const v = playoff.bl1[club];
    assert.ok(v.pKlassenerhalt >= v.pSafe);
    assert.ok(v.pKlassenerhalt <= v.pSafe + v.pRelegationPlayoff + 1e-12);
  }
  for (const v of Object.values(playoff.bl2)) {
    assert.ok(v.pAufstieg >= v.pDirect);
    assert.ok(v.pAufstieg <= v.pDirect + v.pPlayoffPlace + 1e-12);
  }
});

test("an unchanged data state rewrites nothing, including the play-off", async () => {
  const dataDir = await makeDataDir({ playoff: true });
  const { fetchJson, fetchText } = makeSources();
  await runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent });
  const again = await runUpdate({ dataDir, fetchJson, fetchText, now: NOW, log: silent });
  assert.equal(again.changed, false);
  assert.ok(!again.changes.includes("relegation play-off"));
});

// ---------------------------------------------------------------------------
//  Fetch economy (Brief 6 §2): at most one clubelo request per day.
//
//  The courtesy rule the operator's permission came with — „access as sparingly
//  as possible" — is checked here rather than trusted. What is counted is the
//  actual URLs the run asked for.
// ---------------------------------------------------------------------------

const dailyCalls = (calls) => calls.text.filter((u) => /clubelo\.com\/\d{4}-\d{2}-\d{2}$/.test(u));

test("the second run of a day does not ask clubelo again, and says so", async () => {
  const dataDir = await makeDataDir();
  const s = makeSources();

  const first = [];
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: (m) => first.push(m) });
  const afterFirst = dailyCalls(s.calls).length;
  assert.ok(afterFirst >= 1, "the first run of a day must fetch the daily CSV");
  assert.ok(!first.some((m) => /kein Abruf/.test(m)));

  const second = [];
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: (m) => second.push(m) });
  assert.equal(dailyCalls(s.calls).length, afterFirst, "the second run must not fetch the daily CSV at all");
  // A run's log still accounts for every source, including the one not used.
  assert.ok(second.some((m) => m === "clubelo: Tagesstand vorhanden, kein Abruf"));
});

test("a new day fetches again — the skip is per day, not permanent", async () => {
  const dataDir = await makeDataDir();
  const s = makeSources();
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: silent });
  const afterFirstDay = dailyCalls(s.calls).length;

  const nextDay = new Date(NOW.getTime() + 24 * 3600 * 1000);
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: nextDay, log: silent });
  assert.equal(dailyCalls(s.calls).length, afterFirstDay + 1, "exactly one further request, for the new day");
});

test("twelve runs in one day cost one request, not twelve", async () => {
  const dataDir = await makeDataDir();
  const s = makeSources();
  for (let i = 0; i < 12; i++) {
    await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: silent });
  }
  assert.equal(dailyCalls(s.calls).length, 1, `${dailyCalls(s.calls).length} daily requests for one day`);
});

test("the archived ratings are the same ratings — the skip is not a degraded mode", async () => {
  const dataDir = await makeDataDir();
  const s = makeSources();
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: silent });
  const file = path.join(dataDir, "seasons", String(SEASON), "bl1", "outlook.json");
  const afterFetch = JSON.parse(await fs.readFile(file, "utf8")).ratings;

  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: silent });
  const afterSkip = JSON.parse(await fs.readFile(file, "utf8")).ratings;
  assert.deepEqual(afterSkip, afterFetch);
  for (const v of Object.values(afterSkip)) assert.ok(Number.isFinite(v));
});

test("reading from the archive stays fail-closed, and honours a correction", async () => {
  const dataDir = await makeDataDir();
  const s = makeSources();
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: silent });

  const ratingsDir = path.join(dataDir, "ratings");
  const { readIndex, readSnapshot, appendSnapshot, findSnapshotOn } = await import("../src/snapshots.mjs");
  const today = NOW.toISOString().slice(0, 10);
  const current = await readSnapshot(ratingsDir, findSnapshotOn(await readIndex(ratingsDir), today).snapshotId);

  // A later observation of the SAME day that no longer carries one club. The
  // archive never edits its predecessor, so this is a correction sitting beside
  // it — and the run must read the corrected one, not the first one listed.
  const [dropped] = Object.keys(current.ratings);
  const rest = { ...current.ratings };
  delete rest[dropped];
  const correction = await appendSnapshot(ratingsDir, {
    source: "clubelo",
    observedAt: new Date(NOW.getTime() + 3600 * 1000).toISOString(),
    effectiveAt: today,
    ratings: rest,
  });
  assert.equal(correction.appended, true);
  assert.equal(findSnapshotOn(await readIndex(ratingsDir), today).snapshotId, correction.snapshotId);

  // Second run of the same day: no fetch, reads the correction — and the missing
  // club fails the job exactly as a missing club in a fresh CSV would.
  const before = dailyCalls(s.calls).length;
  await assert.rejects(
    () => runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: silent }),
    /no usable clubelo rating/,
  );
  assert.equal(dailyCalls(s.calls).length, before, "it must fail closed without asking clubelo to rescue it");
});

// ---------------------------------------------------------------------------
//  Pre-season backfill after a late relaunch (§5.3, rolled in from V2a review).
//
//  The BL2 edge: clubelo's history becomes available only AFTER a league's
//  first matchday. The frozen timeline needs a pre-season snapshot (the day
//  before matchday 1); until the history is there, the app is in the defined
//  degraded state. Once it arrives, the backfill must construct that pre-season
//  point and the frozen timeline must build from matchday 1 with `backfilled`
//  provenance — the degraded state clears with no manual step.
// ---------------------------------------------------------------------------

/** Sources whose club-history endpoint is unavailable (relaunch not yet live). */
function makeSourcesWithoutHistory() {
  const s = makeSources();
  const fetchText = async (url) => {
    if (/clubelo\.com\/\d{4}-\d{2}-\d{2}$/.test(url)) return s.fetchText(url); // daily CSV still works
    throw new Error("Site overloaded, only cached pages available"); // history down
  };
  return { fetchJson: s.fetchJson, fetchText, calls: s.calls };
}

const frozenPath = (dataDir, league) =>
  path.join(dataDir, "seasons", String(SEASON), league, "timeline-frozen.json");

test("without club history the frozen timeline is skipped — the degraded state, not a fault", async () => {
  const dataDir = await makeDataDir();
  const gone = makeSourcesWithoutHistory();
  const messages = [];
  const r = await runUpdate({ dataDir, fetchJson: gone.fetchJson, fetchText: gone.fetchText, now: NOW, log: (m) => messages.push(m) });

  // The run still succeeds and commits the current outlook.
  assert.equal(r.changed, true);
  // But there is no pre-season snapshot, so the frozen timeline is absent...
  await assert.rejects(() => fs.readFile(frozenPath(dataDir, "bl1"), "utf8"));
  // ...and the run says so plainly rather than inventing a curve.
  assert.ok(messages.some((m) => /no pre-season snapshot|frozen timeline skipped/.test(m)));
});

test("once the relaunch makes history available, the pre-season point is backfilled and the frozen timeline builds from matchday 1", async () => {
  const dataDir = await makeDataDir();

  // 1. Launch during the season with no history — degraded.
  const gone = makeSourcesWithoutHistory();
  await runUpdate({ dataDir, fetchJson: gone.fetchJson, fetchText: gone.fetchText, now: NOW, log: silent });
  await assert.rejects(() => fs.readFile(frozenPath(dataDir, "bl1"), "utf8"), "degraded before the relaunch");

  // 2. The relaunch: history is now reachable. A later run backfills it.
  const back = makeSources();
  const later = new Date("2026-09-11T04:00:00.000Z");
  const r = await runUpdate({ dataDir, fetchJson: back.fetchJson, fetchText: back.fetchText, now: later, log: silent });
  assert.ok(r.changes.some((c) => /frozen timeline/.test(c)), "the frozen timeline must now be built");

  const frozen = JSON.parse(await fs.readFile(frozenPath(dataDir, "bl1"), "utf8"));
  // It starts at the pre-season forecast (matchday 0) and covers the played days.
  assert.equal(frozen.points[0].matchday, 0, "the curve must start at the pre-season point");
  assert.ok(frozen.points.length >= 4, "matchday 0 plus the three played matchdays");
  assert.ok(Number.isFinite(frozen.frozenEffectiveAt ? 1 : NaN) || frozen.frozenEffectiveAt, "records its frozen date");

  // The pre-season snapshot it rests on is BEFORE the first kickoff, and every
  // club has a rating in it (the degraded state has genuinely cleared).
  const firstKickoff = MATCHDAY_DATE[0];
  assert.ok(frozen.frozenEffectiveAt < firstKickoff, `${frozen.frozenEffectiveAt} must precede ${firstKickoff}`);
  assert.equal(Object.keys(frozen.frozenRatings).length, CLUBS.bl1.length);
});

test("the pre-season snapshot the backfill built carries backfilled provenance, never contemporaneous", async () => {
  const dataDir = await makeDataDir();
  const back = makeSources();
  // A first run mid-season backfills the whole history including the pre-season
  // date. That snapshot was reconstructed after the fact — its use as a
  // pre-match rating for matchday 1 must be labelled backfilled (§5.3).
  await runUpdate({ dataDir, fetchJson: back.fetchJson, fetchText: back.fetchText, now: NOW, log: silent });

  const pm = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "prematch.json"), "utf8"));
  const matchday1 = pm.entries.filter((e) => e.kickoff.slice(0, 10) === MATCHDAY_DATE[0]);
  assert.ok(matchday1.length > 0);
  for (const e of matchday1) {
    assert.equal(e.provenance, "backfilled", "a rating reconstructed after the fact is never contemporaneous");
  }
});

test("in the steady state the missing-date backfill fetches NO club history", async () => {
  const dataDir = await makeDataDir();
  const s = makeSources();
  // First run backfills the whole current season from history.
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: NOW, log: silent });
  const historyCallsAfterFirst = s.calls.text.filter((u) => !/\d{4}-\d{2}-\d{2}$/.test(u)).length;
  assert.ok(historyCallsAfterFirst > 0, "the first run does backfill from history");

  // A second run the next day: nothing required is missing, so NO history is
  // fetched — the courtesy rule holds, and the gap-triggered backfill does not
  // become a per-run history sweep.
  const later = new Date("2026-09-11T04:00:00.000Z");
  const before = s.calls.text.length;
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: later, log: silent });
  const historyCallsSecond = s.calls.text.slice(before).filter((u) => !/\d{4}-\d{2}-\d{2}$/.test(u)).length;
  assert.equal(historyCallsSecond, 0, "a steady-state run must not fetch club history");
});

// The SEAM, not the date list. `backfillDates` is unit-tested to drop today
// (duennerSnapshot.test.mjs), but the reintroduction risk sits one level up, in
// runUpdate, where the required dates meet the archive and the daily append.
// Reordering those two, or widening the filter back to `<= today`, would put a
// history-built snapshot and the daily one on the same date again — which is
// exactly what happened on 2026-08-08
// (docs/verification/pipeline-ausfallverhalten.md §3).
//
// Asserted on the outcome rather than by recomputing the seam: whatever the
// internals do, today must end up with ONE snapshot, and it must be the daily
// observation. `note` is the discriminator — the backfill stamps its snapshots
// „retrospective use only", the daily append leaves it null.
test("a run never backfills its own day, however much else it has to fill", async () => {
  const dataDir = await makeDataDir();
  const s = makeSources();

  // A first run ON a kickoff date: the archive is empty, so the backfill has the
  // most to do, and today is a date it would otherwise be asked for.
  const onMatchday = new Date(`${MATCHDAY_DATE[0]}T04:00:00.000Z`);
  await runUpdate({ dataDir, fetchJson: s.fetchJson, fetchText: s.fetchText, now: onMatchday, log: silent });

  const ratingsDir = resolveArchiveBase(dataDir, {});
  const index = await readIndex(ratingsDir);
  const today = MATCHDAY_DATE[0];

  const forToday = index.snapshots.filter((m) => m.effectiveAt === today);
  assert.equal(forToday.length, 1, `today must carry exactly one snapshot, found ${forToday.length}`);

  const snap = await readSnapshot(ratingsDir, forToday[0].snapshotId);
  assert.equal(snap.note, null, "today's snapshot must be the daily observation, not a history reconstruction");

  // And nowhere in the archive is a reconstructed snapshot stamped with the day
  // the run happened — the general form of the same claim.
  for (const meta of index.snapshots) {
    const s2 = await readSnapshot(ratingsDir, meta.snapshotId);
    if (s2.note) {
      assert.notEqual(meta.effectiveAt, today, `a backfilled snapshot must never carry the run's own date`);
    }
  }

  // The backfill did run — otherwise the assertions above pass vacuously.
  assert.ok(
    index.snapshots.some((m) => m.effectiveAt < today),
    "the run should have backfilled earlier dates, or this test proves nothing",
  );
});

// ---------------------------------------------------------------------------
//  THE ELO BRIDGE on the results path (epic #83, item 2.1).
//
//  The synthetic world: matchdays 1–3 played (2026-08-14/21/28, all 2:0 home
//  wins), a complete daily snapshot archived on 2026-09-10 by the seed run.
//  The bridge configuration anchors on that snapshot's CONTENT and books from
//  2026-08-14, i.e. it treats the anchor as not containing any of the three
//  matchdays — the situation of finding #85.
// ---------------------------------------------------------------------------

const LATER = new Date("2026-09-19T04:00:00.000Z");
const noClubelo = async (url) => { throw new Error(`clubelo must not be contacted: ${url}`); };

async function seededForBridge() {
  const dataDir = await makeDataDir();
  const seed = makeSources();
  await runUpdate({ dataDir, fetchJson: seed.fetchJson, fetchText: seed.fetchText, now: NOW, log: silent });
  const dir = resolveArchiveBase(dataDir, {});
  const index = await readIndex(dir);
  const daily = index.snapshots.find((sn) => sn.effectiveAt === NOW.toISOString().slice(0, 10));
  const anchor = await readSnapshot(dir, daily.snapshotId);
  return { dataDir, anchor };
}

async function writeBridgeConfig(dataDir, anchor, over = {}) {
  await fs.writeFile(path.join(dataDir, "elo-bridge.json"), JSON.stringify({
    schemaVersion: 1, season: SEASON, anchorContentHash: anchor.contentHash, resultsFrom: "2026-08-14", ...over,
  }, null, 2));
}

const resultsRun = (dataDir, extra = {}) => runUpdate({
  dataDir, fetchJson: makeSources().fetchJson, fetchText: noClubelo, now: LATER, fetchRatings: false, log: silent, ...extra,
});

/** Every file the run writes outside the archive, keyed by relative path. */
async function written(dataDir) {
  const out = {};
  const walk = async (rel) => {
    for (const e of await fs.readdir(path.join(dataDir, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) await walk(r);
      else out[r] = await fs.readFile(path.join(dataDir, r), "utf8");
    }
  };
  await walk("seasons");
  out["meta.json"] = await fs.readFile(path.join(dataDir, "meta.json"), "utf8");
  return out;
}

async function archiveFiles(dataDir) {
  const dir = resolveArchiveBase(dataDir, {});
  return { index: await fs.readFile(path.join(dir, "index.json"), "utf8"), files: (await fs.readdir(path.join(dir, "snapshots"))).sort() };
}

test("bridge ON: every club's forecast rating is carried over the three unbooked matchdays, and marked", async () => {
  const { dataDir, anchor } = await seededForBridge();
  await writeBridgeConfig(dataDir, anchor);
  const r = await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  assert.equal(r.changed, true);

  const { bridgeLeague } = await import("../src/eloBridgeRun.mjs");
  for (const league of ["bl1", "bl2"]) {
    const season = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), league, "season.json"), "utf8"));
    const want = bridgeLeague({ league, clubs: season.clubs, fixtures: season.fixtures, anchorRatings: anchor.ratings, resultsFrom: "2026-08-14" });
    assert.equal(want.matches, 6, "three matchdays of two matches");
    const outlook = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), league, "outlook.json"), "utf8"));
    for (const c of season.clubs) {
      assert.ok(Object.is(outlook.ratings[c.clubId], want.ratings[c.clubId]), `${league} ${c.clubId}`);
      assert.notEqual(outlook.ratings[c.clubId], anchor.ratings[c.clubId], "every club played, every rating moved");
      assert.equal(outlook.ratingProvenance[c.clubId].provenance, "bridged");
      assert.equal(outlook.ratingProvenance[c.clubId].bridgedMatches, 3);
    }
    assert.equal(outlook.ratingsBridge.matches, 6);
    assert.equal(outlook.ratingsBridge.lastKickoff, "2026-08-28T15:30:00Z", "the last booked match, for the status line");
    assert.equal(outlook.ratingsBridge.resultsFrom, "2026-08-14");
    assert.equal(outlook.ratingsBridge.anchorContentHash, anchor.contentHash);
    // The archive's date stays the stamp: the bridge is a computation on it, not a newer observation.
    assert.equal(outlook.ratingsEffectiveAt, NOW.toISOString().slice(0, 10));
  }
  const meta = JSON.parse(await fs.readFile(path.join(dataDir, "meta.json"), "utf8"));
  assert.equal(meta.ratingsBridge.anchorSnapshotId, anchor.snapshotId);
  assert.deepEqual(Object.keys(meta.ratingsBridge.leagues), ["bl1", "bl2"]);
});

test("bridge ON writes nothing into the archive — counted on the files, not on a stub", async () => {
  const { dataDir, anchor } = await seededForBridge();
  await writeBridgeConfig(dataDir, anchor);
  const before = await archiveFiles(dataDir);
  await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  assert.deepEqual(await archiveFiles(dataDir), before);
});

test("without the switch the bridge configuration changes nothing, byte for byte", async () => {
  const a = await seededForBridge();
  const b = await seededForBridge();
  await writeBridgeConfig(b.dataDir, b.anchor);
  await resultsRun(a.dataDir);
  await resultsRun(b.dataDir);
  assert.deepEqual(await written(b.dataDir), await written(a.dataDir));
});

test("an anchor whose content is not archived leaves the bridge off, byte for byte", async () => {
  const a = await seededForBridge();
  const b = await seededForBridge();
  await writeBridgeConfig(b.dataDir, b.anchor, { anchorContentHash: "0000000000000000" });
  const lines = [];
  await resultsRun(a.dataDir);
  await resultsRun(b.dataDir, { eloBridgeUntil: "2027-06-30", log: (m) => lines.push(m) });
  assert.deepEqual(await written(b.dataDir), await written(a.dataDir));
  assert.ok(lines.some((m) => /elo bridge: off — no complete archived snapshot with the anchor's content/.test(m)), lines.join("\n"));
});

test("with the switch and no match since resultsFrom the forecast numbers equal those without the bridge", async () => {
  const a = await seededForBridge();
  const b = await seededForBridge();
  await writeBridgeConfig(b.dataDir, b.anchor, { resultsFrom: "2026-09-01" });
  await resultsRun(a.dataDir);
  await resultsRun(b.dataDir, { eloBridgeUntil: "2027-06-30" });
  for (const league of ["bl1", "bl2"]) {
    const read = async (d) => JSON.parse(await fs.readFile(path.join(d, "seasons", String(SEASON), league, "outlook.json"), "utf8"));
    const plain = await read(a.dataDir);
    const bridged = await read(b.dataDir);
    assert.equal(bridged.ratingsBridge.matches, 0);
    // Only the labels may differ; every number of the forecast is the same.
    const strip = ({ ratingProvenance, ratingsBridge, ...rest }) => rest;
    assert.deepEqual(strip(bridged), strip(plain));
  }
});

test("the same content under a newer date keeps the bridge on (#85: a new date is not a new rating)", async () => {
  const { dataDir, anchor } = await seededForBridge();
  await writeBridgeConfig(dataDir, anchor);
  // The ratings job archives today's snapshot — with exactly the stale content.
  const { appendSnapshot } = await import("../src/snapshots.mjs");
  await appendSnapshot(resolveArchiveBase(dataDir, {}), {
    source: "clubelo", observedAt: LATER.toISOString(), effectiveAt: LATER.toISOString().slice(0, 10), ratings: anchor.ratings,
  });
  await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  const outlook = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "outlook.json"), "utf8"));
  assert.equal(outlook.ratingsBridge?.matches, 6);
  assert.equal(outlook.ratingProvenance.Bayern.provenance, "bridged");
});

test("the switch's expiry: on the date the bridge runs, the day after it is off and the archive is used", async () => {
  for (const [until, on] of [["2026-09-20", true], ["2026-09-19", true], ["2026-09-18", false]]) {
    const { dataDir, anchor } = await seededForBridge();
    await writeBridgeConfig(dataDir, anchor);
    const lines = [];
    await resultsRun(dataDir, { eloBridgeUntil: until, log: (m) => lines.push(m) });
    const outlook = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "outlook.json"), "utf8"));
    assert.equal(outlook.ratingProvenance.Bayern.provenance, on ? "bridged" : "archived", until);
    if (!on) assert.ok(lines.some((m) => /elo bridge: off — expired/.test(m)), until);
  }
});

test("the switch without a configuration, or an anchor in a later season, fails before anything is written", async () => {
  const { dataDir, anchor } = await seededForBridge();
  const before = await written(dataDir);
  await assert.rejects(() => resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" }), /no elo-bridge\.json/);
  await writeBridgeConfig(dataDir, anchor, { season: SEASON + 1 });
  await assert.rejects(() => resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" }), /is anchored in season 2027, this run is the earlier season 2026/);
  assert.deepEqual(await written(dataDir), before);
});

test("the switch on the ratings path is refused: the bridge belongs to the results path", async () => {
  const { dataDir } = await seededForBridge();
  await assert.rejects(
    () => runUpdate({ dataDir, fetchJson: makeSources().fetchJson, fetchText: noClubelo, now: LATER, eloBridgeUntil: "2027-06-30", log: silent }),
    /needs --no-ratings-fetch/,
  );
});

test("bridge ON: open fixtures get bridged pre-match entries, and a rerun changes nothing at all (2.2)", async () => {
  const { dataDir, anchor } = await seededForBridge();
  await writeBridgeConfig(dataDir, anchor);
  await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  const pm = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "prematch.json"), "utf8"));
  const outlook = JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "outlook.json"), "utf8"));
  const open = pm.entries.filter((e) => e.kickoff > LATER.toISOString());
  const played = pm.entries.filter((e) => e.kickoff < LATER.toISOString());
  // Matchday 4 (2026-09-18) has kicked off without a result by LATER: its
  // entries stay as the seed run froze them (Grenze 19). Open are 5 and 6.
  assert.equal(open.length, 4, "matchdays 5 and 6");
  const md4 = pm.entries.filter((e) => e.kickoff.startsWith("2026-09-18"));
  assert.equal(md4.length, 2);
  assert.ok(md4.every((e) => e.provenance !== "bridged"), "kicked off before the bridge ran: never rebuilt from it");
  for (const e of open) {
    assert.equal(e.provenance, "bridged");
    assert.equal(e.bridgeAnchor, anchor.contentHash);
    assert.ok(Object.is(e.eloHome, outlook.ratings[e.homeClubId]), "the same value the forecast runs on");
  }
  assert.ok(played.every((e) => e.provenance !== "bridged"), "played matches keep the entry they were played under");

  const again = await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30", now: new Date("2026-09-19T08:00:00.000Z") });
  assert.equal(again.changed, false, "commit only on change: nothing moved, nothing is written");
});

test("results path without the bridge: league matches the archive lacks are named in meta.json (#85)", async () => {
  // The seed's daily file carries the same values on both days, matchday 3 in between.
  const dataDir = await makeDataDir();
  const seed = makeSources();
  const day = (d) => runUpdate({ dataDir, fetchJson: seed.fetchJson, fetchText: seed.fetchText, now: new Date(`${d}T04:00:00.000Z`), log: silent });
  await day("2026-08-27");
  await day("2026-09-10");
  // Only the two daily files: the synthetic club history the backfill read
  // moves every day and would make the match look booked.
  const dir = resolveArchiveBase(dataDir, {});
  const idx = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
  const daily = idx.snapshots.filter((sn) => ["2026-08-27", "2026-09-10"].includes(sn.effectiveAt));
  assert.equal(daily.length, 2);
  await fs.writeFile(path.join(dir, "index.json"), JSON.stringify({ ...idx, snapshots: daily }, null, 2));
  await resultsRun(dataDir);
  const meta = JSON.parse(await fs.readFile(path.join(dataDir, "meta.json"), "utf8"));
  assert.equal(meta.ratingsEffectiveAt, "2026-09-10");
  assert.deepEqual(meta.ratingsUnbooked, { matches: 4, since: "2026-08-28" });

  // The bridge books them itself, so there is nothing to name.
  const { snapshots } = await readIndex(resolveArchiveBase(dataDir, {}));
  await writeBridgeConfig(dataDir, snapshots.find((sn) => sn.effectiveAt === "2026-09-10"));
  await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  const bridged = JSON.parse(await fs.readFile(path.join(dataDir, "meta.json"), "utf8"));
  assert.ok(bridged.ratingsBridge);
  assert.equal(bridged.ratingsUnbooked, undefined);
});

test("clubelo publishing again ends the bridge only once it has caught up with the results (#97)", async () => {
  const { dataDir, anchor } = await seededForBridge();
  await writeBridgeConfig(dataDir, anchor);
  const { appendSnapshot } = await import("../src/snapshots.mjs");
  const archiveDaily = (day, ratings) => appendSnapshot(resolveArchiveBase(dataDir, {}), {
    source: "clubelo", observedAt: `${day}T06:23:00.000Z`, effectiveAt: day, ratings,
  });
  const outlookOf = async (league) => JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), league, "outlook.json"), "utf8"));

  // One value moved: new content, and nothing of the three matchdays in it.
  await archiveDaily("2026-09-17", { ...anchor.ratings, Bayern: anchor.ratings.Bayern + 3 });
  await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  const during = { bl1: await outlookOf("bl1"), bl2: await outlookOf("bl2") };
  assert.equal(during.bl1.ratingProvenance.Bayern.provenance, "bridged");
  assert.equal(during.bl1.ratingsBridge.anchorSnapshotId, anchor.snapshotId, "still on its own anchor");
  assert.equal(during.bl1.ratingsBridge.newerSnapshotAt, "2026-09-17", "and the page can say what is going on");

  // Now clubelo stands where the results say it should.
  await archiveDaily("2026-09-18", { ...during.bl1.ratings, ...during.bl2.ratings });
  await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  const after = await outlookOf("bl1");
  assert.equal(after.ratingProvenance.Bayern.provenance, "archived");
  assert.equal(after.ratingsEffectiveAt, "2026-09-18");
  assert.equal(after.ratingsBridge, undefined);
});

test("bridge ON: the live curve is carried forward per matchday, and survives clubelo's return (#86)", async () => {
  const { dataDir, anchor } = await seededForBridge();
  const liveOf = async () => JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), "bl1", "timeline-live.json"), "utf8")).points;
  const before = await liveOf();
  assert.deepEqual(before.map((p) => p.matchday), [1, 2, 3]);
  assert.ok(before.every((p) => p.bridgedFrom === undefined));

  await writeBridgeConfig(dataDir, anchor);
  await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  const bridged = await liveOf();
  assert.ok(bridged.every((p) => p.bridgedFrom === "2026-08-14" && p.snapshotId === anchor.snapshotId));

  const read = async (l) => JSON.parse(await fs.readFile(path.join(dataDir, "seasons", String(SEASON), l, "outlook.json"), "utf8")).ratings;
  const { appendSnapshot } = await import("../src/snapshots.mjs");
  await appendSnapshot(resolveArchiveBase(dataDir, {}), {
    source: "clubelo", observedAt: "2026-09-18T06:23:00.000Z", effectiveAt: "2026-09-18", ratings: { ...await read("bl1"), ...await read("bl2") },
  });
  await resultsRun(dataDir, { eloBridgeUntil: "2027-06-30" });
  assert.deepEqual(await liveOf(), bridged, "the past is not recomputed when clubelo returns");
});
