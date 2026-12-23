// ============================================================================
//  The data pipeline (§5.1). A scheduled GitHub Actions workflow running this
//  is the ONLY data path — there is no browser-side live fetch, because that
//  would contradict the committed-data contract and can produce inconsistent
//  states. Committed files are the single source.
//
//  Order matters and is not incidental:
//    fetch -> resolve clubs (fail closed) -> VERIFY -> archive -> derive -> write
//
//  Everything is computed in memory and verified BEFORE the first write, so a
//  failing gate leaves the repository untouched. On failure nothing is
//  committed and no status field is written; the workflow reports the actual
//  failure through Actions notification (§5.1 — v5 asked for both, which
//  contradict).
//
//  „Commit only on change" is honoured by comparing rendered content with what
//  is already on disk. `dataUpdatedAt` moves only when something SUBSTANTIVE
//  changed, never on a check that found nothing new.
// ============================================================================

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

import { detectCurrentSeason, fetchSeason } from "./sources/openligadb.mjs";
import { fetchDailySnapshot, indexSnapshot, fetchClubHistory, ratingOn, RatingUnavailableError } from "./sources/clubelo.mjs";
import { resolveClub } from "./clubMapping.mjs";
import {
  appendSnapshot, readIndex, readSnapshot, findPreMatchSnapshot, findSnapshotOn, findSnapshotAsOf,
  newestCompleteSnapshot,
  resolveArchiveBase,
} from "./snapshots.mjs";
import { buildPreMatchDataset, frozenRatingLabel } from "./preMatch.mjs";
import {
  buildCurrentOutlook, buildFrozenTimeline, buildLiveTimeline, targetsFromConfig, herbstmeisterAnchor,
} from "./artefacts.mjs";
import { buildPlayoffArtefact } from "./playoffArtefact.mjs";
import { verifyAll } from "./verify.mjs";
import {
  resolveMissingClubs, groupFixturesByClub, evaluateCarryForward, latestArchivedRating,
  CARRIED_PROVENANCE, dayDiff,
} from "./carryForward.mjs";
import {
  readBridgeConfig, bridgeDecision, bridgeLeague, clubeloReturn, EloBridgeError, BRIDGED_PROVENANCE,
} from "./eloBridgeRun.mjs";
import { seasonBase, anchorClubIds, readCommittedSeason } from "./eloBridgeSeason.mjs";
import { unbookedLeagueMatches, isStalled } from "./ratingStall.mjs";

export const LEAGUES = ["bl1", "bl2"];

const stable = (o) => `${JSON.stringify(o, null, 2)}\n`;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Write only when the content actually differs. Returns true if it changed. */
async function writeIfChanged(file, contents) {
  try {
    if (await fs.readFile(file, "utf8") === contents) return false;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, contents);
  return true;
}

/** Attach resolved club ids to a normalised season's fixtures. Fails closed. */
export function attachClubIds(season) {
  const clubs = new Map();
  const fixtures = season.fixtures.map((f) => {
    const home = resolveClub(f.home);
    const away = resolveClub(f.away);
    clubs.set(home.clubId, home);
    clubs.set(away.clubId, away);
    return {
      id: f.id,
      matchday: f.matchday,
      kickoff: f.kickoff,
      homeClubId: home.clubId,
      awayClubId: away.clubId,
      homeName: f.home.teamName,
      awayName: f.away.teamName,
      finished: f.finished,
      ...(f.gh !== undefined ? { gh: f.gh, ga: f.ga } : {}),
    };
  });
  return { ...season, fixtures, clubs: [...clubs.values()].sort((a, b) => a.clubId.localeCompare(b.clubId)) };
}

/**
 * Pick the ratings for our clubs out of a clubelo daily snapshot.
 *
 * Fails closed: an unresolved club fails the job and blocks the commit (§5.2).
 * A wrong match is worse than a missing one because it is silent, so this never
 * falls back to a near name, a previous value, or a league average.
 */
export function extractRatings(clubs, snapshot) {
  const byClub = indexSnapshot(snapshot);
  const ratings = {};
  const missing = [];
  for (const club of clubs) {
    const row = byClub.get(club.clubeloCsvName);
    if (!row) {
      // Structured, not a message: the carry-forward step needs the club id, and
      // the failure text is built from these at the point of failure.
      missing.push({ clubId: club.clubId, name: club.name, clubeloCsvName: club.clubeloCsvName });
      continue;
    }
    ratings[club.clubId] = row.elo;
  }
  return { ratings, missing };
}

/**
 * Mid-season bootstrap (§5.3). "Archive from V1 day one" only suffices if V1
 * ships at season start; if it ships in October, the early pre-match ratings are
 * missing. So on first run the current season is backfilled from clubelo's
 * published history.
 *
 * One snapshot per matchday, effective the day BEFORE that matchday's first
 * kickoff — the dates the pre-match rule actually asks for. Future dates are
 * skipped: clubelo cannot have published them, and inventing them would be
 * exactly the silent fabrication §5.3 forbids. Whatever cannot be backfilled
 * stays a documented gap and the app enters its degraded state.
 */
export function backfillDates(fixtures, today) {
  const shift = (iso, days) => {
    const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const span = new Map();
  for (const f of fixtures) {
    const cur = span.get(f.matchday);
    if (!cur) span.set(f.matchday, { first: f.kickoff, last: f.kickoff });
    else {
      if (f.kickoff < cur.first) cur.first = f.kickoff;
      if (f.kickoff > cur.last) cur.last = f.kickoff;
    }
  }

  const dates = new Set();
  for (const { first, last } of span.values()) {
    // The day before the matchday starts — the pre-match rating the §5.3
    // forecast rule asks for (latest snapshot STRICTLY before the kickoff).
    dates.add(shift(first, -1));
    // And the day after it ends, so the rating-direction gate has a bracket
    // tight enough to isolate a single match. Without this the gate is either
    // vacuous or confounded by European fixtures (see verify.mjs).
    dates.add(shift(last, 1));
  }
  // The kickoff dates themselves: under clubelo's dating the row covering the
  // match date is that match's pre-match value, which is what the direction
  // gate compares against (verify.mjs).
  for (const f of fixtures) dates.add(String(f.kickoff).slice(0, 10));
  // A future date cannot have been published; inventing one would be exactly the
  // silent fabrication §5.3 forbids.
  //
  // TODAY is excluded too, and that is not the same reason. The daily fetch in
  // the SAME run archives today from the daily CSV — one request, every club at
  // once, and the authority for that date. Backfilling it as well means building
  // a second snapshot for the same day out of dozens of per-club history calls,
  // which is redundant when they succeed and harmful when they do not: on
  // 2026-08-08 a partly-failed history sweep wrote a five-club snapshot for
  // today that then outranked the 34-club daily one
  // (docs/verification/pipeline-ausfallverhalten.md §3).
  return [...dates].filter((d) => d < today).sort();
}

/**
 * Politeness delay between clubelo requests in the one-time history backfill.
 *
 * The backfill is the only path that hits clubelo dozens of times in a row — one
 * full history per club. The two-hourly cron fetches a single daily CSV and needs
 * nothing. Development and tests must never loop against the live API; they run
 * against recorded fixtures.
 */
export const BACKFILL_DELAY_MS = 750;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function backfillSnapshots({
  ratingsDir, clubs, dates, observedAt, fetchText, log = () => {}, delayMs = BACKFILL_DELAY_MS,
}) {
  if (dates.length === 0) return { appended: 0, dates: [], gaps: [] };

  const histories = new Map();
  const gaps = [];
  for (const [i, club] of clubs.entries()) {
    if (i > 0 && delayMs > 0) await sleep(delayMs);
    try {
      histories.set(club.clubId, await fetchClubHistory(club.clubeloUrlName, fetchText));
    } catch (e) {
      gaps.push({ clubId: club.clubId, reason: e.message });
    }
  }

  let appended = 0;
  for (const date of dates) {
    const ratings = {};
    for (const club of clubs) {
      const hist = histories.get(club.clubId);
      if (!hist) continue;
      const row = ratingOn(hist, date);
      if (row) ratings[club.clubId] = row.elo;
    }
    // A PARTIAL snapshot is worse than none, so it is not archived at all.
    //
    // The pre-match rule picks a snapshot by DATE and then looks up whichever
    // clubs happen to play — so a hole anywhere in it can surface later, for any
    // fixture. Archiving a thin one also displaces the fallback that would
    // otherwise be correct: without it, the lookup reaches back to the last
    // COMPLETE earlier snapshot, which is exactly the step function clubelo
    // ratings are. With it, the date looks covered and the clubs it omits turn
    // into carried values or gaps.
    //
    // Leaving the date open means the next run tries again; that costs one more
    // sweep every two hours while clubelo's history endpoints are flaky, and it
    // stops as soon as they answer. Writing something wrong instead would not
    // stop at all.
    const uncovered = clubs.filter((c) => ratings[c.clubId] === undefined);
    if (uncovered.length) {
      gaps.push({
        date,
        reason: Object.keys(ratings).length === 0
          ? "no club had a published rating for this date"
          : `only ${Object.keys(ratings).length} of ${clubs.length} clubs — a partial snapshot `
            + `would displace the last complete one, so the date stays open`,
      });
      log(`backfill ${date}: ${Object.keys(ratings).length}/${clubs.length} clubs — not archived, date stays open`);
      continue;
    }
    const res = await appendSnapshot(ratingsDir, {
      source: "clubelo",
      observedAt,
      effectiveAt: date,
      ratings,
      note: "backfilled from clubelo published history — retrospective use only",
    });
    if (res.appended) appended++;
    log(`backfill ${date}: ${Object.keys(ratings).length} clubs, ${res.appended ? "archived" : res.reason}`);
  }
  return { appended, dates, gaps };
}

/**
 * Run one pipeline update.
 *
 * @param {object} opts
 * @param {string} opts.dataDir       repository `data/` directory
 * @param {Function} [opts.fetchJson] injectable for offline tests
 * @param {Function} [opts.fetchText] injectable for offline tests
 * @param {Date} [opts.now]
 */
export async function runUpdate({
  dataDir,
  fetchJson,
  fetchText,
  now = new Date(),
  seasonOverride = null,
  asOf = null,
  ratingsDir: ratingsDirOverride = null,
  carryForwardUntil = null,
  // ENTKOPPLUNG (Brief 34). `false` means: do not touch clubelo at all; compute
  // the forecast from the newest COMPLETE snapshot the archive already holds and
  // stamp the outlook with that snapshot's date.
  //
  // Why this is not the carry-forward instrument: that one fills a club MISSING
  // from an otherwise present snapshot and writes a per-club `carried-forward`
  // provenance into prematch.json — a claim about which rating applied before a
  // particular match, which is why its rule 5 refuses during a matchday. This
  // switch makes no claim about the past at all. It says „the current forecast
  // was computed with the ratings of DATE", which is a fact, and the app shows
  // that date. prematch.json is untouched by it: `findPreMatchSnapshot` already
  // reads the archive and already picks the newest snapshot strictly before each
  // kickoff, so its provenance stays correct on its own.
  fetchRatings = true,
  // THE ELO BRIDGE (epic #83). A date: until then, on the results path, the
  // forecast runs on ratings carried forward from the archived anchor over the
  // league results clubelo has not booked (eloBridgeRun.mjs). null = off,
  // exactly the behaviour without it.
  eloBridgeUntil = null,
  log = (m) => process.stderr.write(`${m}\n`),
} = {}) {
  if (eloBridgeUntil && fetchRatings) {
    throw new EloBridgeError("--elo-bridge-until belongs to the results path; it needs --no-ratings-fetch");
  }
  const observedAt = now.toISOString();
  // `asOf` lets an operator rebuild a COMPLETED season from clubelo's published
  // history — V2 groundwork, and the only way to exercise the full pipeline
  // while the current season has no usable ratings. It never affects a normal
  // run: without it, ratings are taken as of today.
  const today = asOf ?? observedAt.slice(0, 10);
  // Location is configuration (§ v5.7 Part 2.5), not an assumption.
  const ratingsDir = resolveArchiveBase(dataDir, { override: ratingsDirOverride });

  // --- 1. detect the season. Never hardcoded (§5.5). ------------------------
  // `seasonOverride` is an explicit operator action for rebuilding a past
  // season, not a hardcoded season: the scheduled workflow never passes it, so
  // the automatic detection §5.5 requires stays the only path in production.
  const detected = seasonOverride
    ? { season: Number(seasonOverride), matchday: null, leagueName: `manual override ${seasonOverride}`, detectedFrom: "operator override" }
    : await detectCurrentSeason("bl1", fetchJson);
  log(`${seasonOverride ? "season override" : "detected season"} ${detected.season} (${detected.leagueName})`);

  const configFile = path.join(dataDir, "seasons", String(detected.season), "config.json");
  let config;
  try {
    config = JSON.parse(await fs.readFile(configFile, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") {
      throw new Error(
        `no season configuration at ${configFile}. §5.5 requires a season-stamped config; ` +
          "the pipeline will not invent rules or European slots for an unknown season.",
      );
    }
    throw e;
  }
  if (Number(config.season) !== Number(detected.season)) {
    throw new Error(`season config is stamped ${config.season} but the detected season is ${detected.season}`);
  }

  // --- 2. fetch and resolve. Fails closed on an unknown club. ---------------
  const seasons = {};
  for (const league of LEAGUES) {
    seasons[league] = attachClubIds(await fetchSeason(league, detected.season, fetchJson));
    log(`${league}: ${seasons[league].fixtures.length} fixtures, ${seasons[league].clubs.length} clubs`);
  }

  const allClubs = new Map();
  for (const league of LEAGUES) for (const c of seasons[league].clubs) allClubs.set(c.clubId, c);

  // --- 3. ratings ----------------------------------------------------------
  // FETCH ECONOMY — the courtesy rule as code, not as good intentions.
  //
  // clubelo publishes at most ONE snapshot per day; this job runs twelve times
  // a day. Fetching the daily CSV every time asked the operator's server for
  // the same bytes eleven times for nothing. So: if today is already archived,
  // the ratings come out of the archive and clubelo is not contacted at all.
  //
  // This is not a cache. The archive is the committed, verified record, and
  // reading it is exactly what the carry-forward path already does. The
  // OpenLigaDB fetch above keeps its two-hour rhythm — results DO change
  // intraday, ratings do not.
  const archiveIndex = await readIndex(ratingsDir);
  const todayArchived = findSnapshotOn(archiveIndex, today, "clubelo");

  // Decided BEFORE the ratings are chosen. The bridge anchors on the newest
  // snapshot with ITS content, whatever else has been archived since: neither
  // an old content under a new date (#85) nor a new one that is still behind
  // the results (#97) may switch it off.
  let bridge = null;
  // The live timeline asks for ratings on PAST days, so it needs the bridge
  // also after clubelo is back: for every day before its return (#86).
  let timelineBridge = null;
  if (eloBridgeUntil) {
    const config = await readBridgeConfig(dataDir);
    const load = (id) => readSnapshot(ratingsDir, id);
    const loadSeason = (y) => readCommittedSeason(dataDir, y);
    // An anchor in a later season is refused below, before anything is computed.
    const usable = config && config.season <= Number(detected.season);
    const anchor = usable ? await newestCompleteSnapshot(
      { snapshots: archiveIndex.snapshots.filter((m) => m.contentHash === config.anchorContentHash) },
      await anchorClubIds({ config, season: detected.season, seasons, loadSeason }), load,
    ) : null;
    let back = { returned: null, newer: null };
    let base = null;
    if (anchor && today <= eloBridgeUntil) {
      // One question for every season the bridge has run in: did clubelo catch up
      // during it? A file is judged by the clubs of ITS season; the files of a
      // season that is over cover none of today's newcomers.
      const returnIn = async (played, from, before = null) => {
        const ids = LEAGUES.flatMap((l) => played[l].clubs.map((c) => c.clubId));
        const later = [];
        for (const m of archiveIndex.snapshots) {
          if (m.source !== "clubelo" || m.effectiveAt <= anchor.effectiveAt || m.effectiveAt > today) continue;
          if (before !== null && m.effectiveAt >= before) continue;
          const snap = await load(m.snapshotId);
          if (ids.every((c) => snap.ratings[c] !== undefined)) later.push(snap);
        }
        return clubeloReturn({
          snapshots: later, anchor: { ...anchor, ratings: from.ratings }, seasons: played,
          resultsFrom: from.resultsFrom, bridgeYear: from.bridgeYear,
        });
      };
      base = await seasonBase({
        config, season: detected.season, seasons, anchorRatings: anchor.ratings, loadSeason,
        returnedDuring: async (s) => (await returnIn(s.seasons, s.base, s.before)).returned,
      });
      back = base.returned ? { returned: base.returned, newer: null } : await returnIn(seasons, base);
      if (base.carried) {
        log(`elo bridge: season ${base.bridgeYear}, carried through ${base.carried.through}; `
          + `new: ${base.carried.newcomers.join(", ") || "nobody"} at ${base.carried.startValue?.toFixed(1) ?? "–"}`);
      }
    }
    const decision = bridgeDecision({
      until: eloBridgeUntil, today, config, season: detected.season, anchor, returned: back.returned,
    });
    log(`elo bridge: ${decision.active ? "ON" : "off"} — ${decision.reason}`);
    // Back since a season before this one: no day of this season needs the bridge.
    if (decision.active || (back.returned && !base.returned)) {
      timelineBridge = { anchor, base, config, until: back.returned?.effectiveAt ?? null };
    }
    if (decision.active) {
      bridge = { anchor, base, config, newer: back.newer };
      if (back.newer) log(`clubelo publishes again (${back.newer.effectiveAt}) but is still behind the results — not used yet`);
    }
  }

  let ratings;
  let missing;
  // The date the forecast's ratings actually carry. `today` while clubelo is
  // healthy; the archive's newest date while it is not. This is what the app
  // shows in its status line, so it is derived here once and never guessed.
  let ratingsEffectiveAt = today;

  if (bridge) {
    // Where this season's bridge starts: the anchor's own values, in a later
    // season the state carried into it. The bridged values replace them after
    // the verification (step 4b).
    ratings = { ...bridge.base.ratings };
    missing = [];
    ratingsEffectiveAt = bridge.anchor.effectiveAt;
    log(`ratings anchored on the archive (${bridge.anchor.effectiveAt}) — clubelo not contacted this run`);
  } else if (!fetchRatings && !todayArchived) {
    // RESULTS RUN WITHOUT CLUBELO (Brief 34). The newest COMPLETE snapshot in
    // the archive stands in — complete in the sense that it covers every club of
    // both leagues, because a thin snapshot is worse than an old one and that
    // lesson is already paid for (docs/verification/pipeline-ausfallverhalten.md §3).
    const snap = await newestCompleteSnapshot(
      archiveIndex, [...allClubs.keys()], (id) => readSnapshot(ratingsDir, id),
    );
    if (!snap) {
      throw new Error(
        "no archived snapshot covers every club, so there is no rating basis at all — "
          + "the forecast cannot be computed and nothing is written.",
      );
    }
    ratings = { ...snap.ratings };
    missing = [];
    ratingsEffectiveAt = snap.effectiveAt;
    log(`ratings from the archive (${snap.effectiveAt}) — clubelo not contacted this run`);
  } else if (todayArchived) {
    const snap = await readSnapshot(ratingsDir, todayArchived.snapshotId);
    ratings = { ...snap.ratings };
    // A club absent from the archived snapshot is treated exactly as a club
    // absent from a fresh CSV: fail-closed, or carried forward if the switch is
    // set. The archive is the same observation, not a weaker one.
    missing = [...allClubs.values()]
      .filter((club) => ratings[club.clubId] === undefined)
      .map((club) => ({ clubId: club.clubId, name: club.name, clubeloCsvName: club.clubeloCsvName }));
    // One line, so a run's log still accounts for every source.
    log("clubelo: Tagesstand vorhanden, kein Abruf");
  } else {
    // WHEN CLUBELO IS SIMPLY NOT THERE.
    //
    // A transport failure or a 5xx used to abort the whole run — and because the
    // ratings gate sits before everything, „no ratings" meant „no data at all",
    // results included. That is right as a DEFAULT and stays the default: without
    // --carry-forward-until this still throws (§5.2).
    //
    // With the incident flag set, the run falls back to the archive by treating
    // EVERY club as missing, which routes it through the same bounded evaluation
    // a single absent club already goes through: 42-day ceiling, no intervening
    // fixture per club, marked `carried-forward`, and never written back into the
    // archive. If any club fails that evaluation the run still fails.
    //
    // Only RatingUnavailableError qualifies. A body that parses wrong, or a 4xx,
    // may be format drift or a policy change after the operator's relaunch, and
    // both have to stay loud (see the class comment in sources/clubelo.mjs).
    let daily = null;
    try {
      daily = await fetchDailySnapshot(today, fetchText);
    } catch (e) {
      if (!(e instanceof RatingUnavailableError) || !carryForwardUntil) throw e;
      log(`clubelo unavailable (${e.message}) — falling back to the archive under --carry-forward-until`);
    }
    if (daily) {
      ({ ratings, missing } = extractRatings([...allClubs.values()], daily));
    } else {
      ratings = {};
      missing = [...allClubs.values()].map((club) => ({
        clubId: club.clubId, name: club.name, clubeloCsvName: club.clubeloCsvName,
      }));
    }
  }

  // Clubs the snapshot did not cover, whether it came from the network or the
  // archive. Fail-closed is the default: without --carry-forward-until this
  // still fails the job (§5.2, unchanged).
  // „live" only when the ratings really are today's. On the archive-fallback path
  // they are older, every club equally, and the entry says so — the app marks
  // anything that is not live.
  const ratingsAreLive = ratingsEffectiveAt === today;
  const ratingProvenance = Object.fromEntries(
    Object.keys(ratings).map((clubId) => [clubId, ratingsAreLive
      ? { provenance: "live", effectiveAt: today, ageDays: 0 }
      : { provenance: "archived", effectiveAt: ratingsEffectiveAt, ageDays: dayDiff(ratingsEffectiveAt, today) }]),
  );
  const nameOfClub = (clubId) => allClubs.get(clubId)?.name ?? clubId;
  let carried = [];
  if (missing.length) {
    const preIndex = archiveIndex;
    const allFixtures = LEAGUES.flatMap((l) => seasons[l].fixtures);
    const { carried: ok, stillMissing } = await resolveMissingClubs({
      missingClubIds: missing.map((m) => m.clubId),
      requestedDate: today,
      carryForwardUntil,
      index: preIndex,
      loadSnapshot: (id) => readSnapshot(ratingsDir, id),
      fixturesByClub: groupFixturesByClub(allFixtures),
    });
    carried = ok;

    if (stillMissing.length) {
      throw new Error(
        `${stillMissing.length} club(s) have no usable clubelo rating on ${today}:\n`
          + `${stillMissing.map((m) => `  ${nameOfClub(m.clubId)}: ${m.reason}`).join("\n")}\n`
          + "Under §5.2 the job fails and nothing is committed — a wrong rating is worse than a missing one.",
      );
    }

    // Logged loudly: the Actions notification must be a truthful record of what
    // was committed, and a forecast partly built on stale inputs has to say so.
    for (const c of carried) {
      ratings[c.clubId] = c.rating;
      ratingProvenance[c.clubId] = {
        provenance: CARRIED_PROVENANCE,
        effectiveAt: c.effectiveAt,
        ageDays: c.ageDays,
        snapshotId: c.snapshotId,
      };
      log(`CARRIED FORWARD ${nameOfClub(c.clubId)}: rating from ${c.effectiveAt}, ${c.ageDays} day(s) old`);
    }
    log(`${carried.length} club(s) running on a carried-forward rating (--carry-forward-until=${carryForwardUntil})`);
  }

  // --- 4. VERIFY before anything is written --------------------------------
  const existingIndex = await readIndex(ratingsDir);
  // Load the whole archive, not a tail: the rating-direction gate needs the
  // snapshots that actually bracket recent fixtures, and a fixed tail silently
  // makes the gate vacuous whenever the archive is sparse.
  const archived = [];
  for (const meta of existingIndex.snapshots) {
    archived.push(await readSnapshot(ratingsDir, meta.snapshotId));
  }
  const verification = {};
  for (const league of LEAGUES) {
    verification[league] = verifyAll({
      season: seasons[league],
      config: config.leagues[league],
      ratings,
      // The direction gate judges what clubelo PUBLISHED. On a bridged run
      // `ratings` is where the bridge starts, and next to a file clubelo has
      // published since it would read as a rating that fell after a win.
      snapshots: bridge ? archived : [...archived, { effectiveAt: today, ratings }],
    });
  }
  const checked = LEAGUES.reduce((a, l) => a + verification[l].ratingDirection.checked, 0);
  const skipped = LEAGUES.reduce((a, l) => a + verification[l].ratingDirection.skipped, 0);
  const unchanged = LEAGUES.reduce((a, l) => a + verification[l].ratingDirection.unchanged, 0);
  log(`verified: counts, club ratings, rating direction `
    + `(checked ${checked}, skipped ${skipped}, ${unchanged} with no published rating update)`);
  if (checked === 0 && skipped > 0) {
    // Not a failure — early in a season, or on a first run, there is simply no
    // bracketing snapshot yet. Said out loud so a vacuous gate is never mistaken
    // for a passing one.
    log("  note: the rating-direction gate had nothing to check — no snapshot pair brackets a decisive result yet");
  }

  // Which played league matches the ratings demonstrably lack (#85). Their date
  // alone cannot say it. Not asked while the bridge runs: it books them itself.
  const unbooked = bridge ? { matches: 0, since: null } : unbookedLeagueMatches({
    fixtures: LEAGUES.flatMap((l) => seasons[l].fixtures),
    snapshots: archived,
    ratings,
    effectiveAt: ratingsEffectiveAt,
  });
  const ratingsUnbooked = isStalled(unbooked) ? unbooked : null;
  if (ratingsUnbooked) log(`the ratings of ${ratingsEffectiveAt} lack at least ${unbooked.matches} league match(es) since ${unbooked.since}`);

  // --- 4b. the bridge replaces the anchor's values (epic #83) ---------------
  // Computed values, never observations: they go into the forecast and are
  // marked `bridged`, and they never reach the archive (step 5 is skipped).
  let ratingsBridge = null;
  const bridgedByLeague = {};
  if (bridge) {
    const perLeague = {};
    for (const league of LEAGUES) {
      const r = bridgeLeague({
        league,
        clubs: seasons[league].clubs,
        fixtures: seasons[league].fixtures,
        anchorRatings: bridge.base.ratings,
        resultsFrom: bridge.base.resultsFrom,
      });
      // Counted from the anchor on, through every season since.
      const booked = Object.fromEntries(Object.entries(r.matchCount).map(([c, n]) => [c, n + (bridge.base.matchCount[c] ?? 0)]));
      for (const c of seasons[league].clubs) {
        ratings[c.clubId] = r.ratings[c.clubId];
        ratingProvenance[c.clubId] = {
          provenance: BRIDGED_PROVENANCE,
          effectiveAt: bridge.anchor.effectiveAt,
          ageDays: dayDiff(bridge.anchor.effectiveAt, today),
          anchorSnapshotId: bridge.anchor.snapshotId,
          resultsFrom: bridge.config.resultsFrom,
          bridgedMatches: booked[c.clubId],
        };
      }
      perLeague[league] = { matches: r.matches, lastKickoff: r.lastKickoff };
      bridgedByLeague[league] = { ratings: r.ratings, matchCount: booked };
      log(`elo bridge ${league}: ${r.matches} league match(es) booked since ${bridge.base.resultsFrom}`);
    }
    // What the app needs to say what the forecast rests on. A pure function of
    // the inputs, so it cannot make a rerun differ.
    ratingsBridge = {
      anchorSnapshotId: bridge.anchor.snapshotId,
      anchorEffectiveAt: bridge.anchor.effectiveAt,
      anchorContentHash: bridge.anchor.contentHash,
      resultsFrom: bridge.config.resultsFrom,
      // clubelo publishes again, but not yet up to the results (#97).
      ...(bridge.newer ? { newerSnapshotAt: bridge.newer.effectiveAt } : {}),
      // Only from the bridge's second season on (epic #108).
      ...(bridge.base.carried ? { carried: bridge.base.carried } : {}),
      leagues: perLeague,
    };
  }

  // --- 5. archive. Idempotent, atomic, append-only. -------------------------
  const changes = [];
  let backfill = null;
  // Backfill is triggered by MISSING required dates, not by „first run". A late
  // relaunch is the reason: clubelo's history can become available only AFTER a
  // league's first matchday, and if the launch was degraded (no pre-season
  // snapshot) a „first run only" gate would leave that gap forever — the daily
  // snapshot archived on the degraded run makes every later run think the
  // archiving is done. So instead: whatever required date the archive still
  // lacks and clubelo could now supply, fill it. When nothing is missing — the
  // steady state — no history is fetched at all, and the courtesy rule holds.
  //
  // ON THE RESULTS PATH THIS IS SKIPPED ENTIRELY (Brief 34, Codex-Befund zu
  // PR #51). The backfill fetches one full club history per club — it is the
  // single heaviest clubelo caller in the repository. Leaving it here would have
  // made „this job never contacts clubelo" false in exactly the situation the
  // split exists for: a missing required date would drag the results job into
  // an outage and fail it. The archive is the ratings job's business, and
  // `ratingsCli.mjs` runs the same backfill on its own schedule and its own
  // channel.
  const requiredDates = fetchRatings
    ? backfillDates(seasons.bl1.fixtures.concat(seasons.bl2.fixtures), today)
    : [];
  const archivedDates = new Set(existingIndex.snapshots.map((s) => s.effectiveAt));
  const missingDates = requiredDates.filter((d) => !archivedDates.has(d));
  if (missingDates.length) {
    log(`${missingDates.length} required date(s) missing from the archive — backfilling from clubelo history`);
    backfill = await backfillSnapshots({
      ratingsDir, clubs: [...allClubs.values()], dates: missingDates, observedAt, fetchText, log,
    });
    if (backfill.appended) changes.push(`${backfill.appended} backfilled snapshot(s)`);
  }

  // The archive records what clubelo ACTUALLY published — carried values are a
  // resolution step, never a fabricated observation.
  const observedRatings = Object.fromEntries(
    Object.entries(ratings).filter(([clubId]) => ratingProvenance[clubId].provenance === "live"),
  );
  // Nothing observed means nothing to archive. Reached when every club is on a
  // carried value because clubelo was unreachable — and `appendSnapshot` would
  // throw on empty ratings, so this is a guard, not a nicety. It is also the
  // rule the archive has always had: it records what clubelo actually published.
  if (bridge || !ratingsAreLive || Object.keys(observedRatings).length === 0) {
    log("no live rating this run — nothing archived");
  } else {
    const appended = await appendSnapshot(ratingsDir, {
      source: "clubelo", observedAt, effectiveAt: today, ratings: observedRatings,
    });
    if (appended.appended) changes.push(`rating snapshot ${appended.snapshotId}`);
    else log(`snapshot unchanged: ${appended.reason}`);
  }

  // --- 6. derive the per-fixture pre-match dataset --------------------------
  const index = await readIndex(ratingsDir);
  // Every archived snapshot, keyed by id, read once. The pre-match dataset and
  // the live-rating timeline both need point-in-time ratings; loading them twice
  // would be the same files and the same bytes.
  const snapshotsById = new Map(archived.map((a) => [a.snapshotId, a]));
  for (const meta of index.snapshots) {
    if (!snapshotsById.has(meta.snapshotId)) {
      snapshotsById.set(meta.snapshotId, await readSnapshot(ratingsDir, meta.snapshotId));
    }
  }
  const fixturesByClubAll = groupFixturesByClub(LEAGUES.flatMap((l) => seasons[l].fixtures));
  const shipped = JSON.parse(await fs.readFile(path.join(dataDir, "season-params.json"), "utf8"));
  const shippedParams = shipped.params;
  for (const league of LEAGUES) {
    const file = path.join(dataDir, "seasons", String(detected.season), league, "prematch.json");
    let existing = null;
    try {
      existing = JSON.parse(await fs.readFile(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const { dataset, created, updated } = await buildPreMatchDataset({
      league,
      season: detected.season,
      fixtures: seasons[league].fixtures,
      index,
      loadSnapshot: (id) => readSnapshot(ratingsDir, id),
      existing,
      modelVersion: shipped.procedureVersion,
      createdAt: observedAt,
      // On the bridge, open fixtures take the bridged value (epic #83, 2.2).
      bridged: bridge
        ? {
          anchorSnapshotId: bridge.anchor.snapshotId,
          anchorContentHash: bridge.anchor.contentHash,
          ...bridgedByLeague[league],
        }
        : null,
      // Same bounded rule as the current ratings, evaluated per fixture: the
      // snapshot's own date is what the age is measured from.
      carryForward: carryForwardUntil
        ? async ({ clubId, snapshotEffectiveAt, fixture }) => {
          const previous = await latestArchivedRating({
            clubId, date: snapshotEffectiveAt, index, loadSnapshot: (id) => readSnapshot(ratingsDir, id),
          });
          const verdict = evaluateCarryForward({
            clubId,
            requestedDate: snapshotEffectiveAt,
            carryForwardUntil,
            previous,
            clubFixtures: (fixturesByClubAll.get(clubId) ?? []).filter((f) => f.id !== fixture.id),
          });
          return verdict.ok ? verdict : null;
        }
        : null,
    });
    if (await writeIfChanged(file, stable(dataset))) {
      // `updated` counts entries rebuilt before kickoff (PREMATCH_FENSTER). It
      // is a run diagnostic in the commit message, never a persisted field.
      changes.push(`${league} pre-match dataset (+${created}, ~${updated})`);
    }
  }

  // --- 6b. precomputed simulation artefacts (§3) ----------------------------
  // Heavy artefacts belong here, never in the browser. The canonical 20 000-run
  // outlook is what every displayed delta is measured against.
  const outlooks = {};
  for (const league of LEAGUES) {
    const s = seasons[league];
    const leagueConfig = config.leagues[league];
    const targets = targetsFromConfig(leagueConfig);
    const rules = {
      pointsForWin: leagueConfig.pointsForWin,
      pointsForDraw: leagueConfig.pointsForDraw,
      criteria: leagueConfig.tiebreakCriteria,
    };
    const dir = path.join(dataDir, "seasons", String(detected.season), league);

    const currentClubs = s.clubs.map((c) => ({ clubId: c.clubId, rating: ratings[c.clubId] }));
    const outlook = {
      ...buildCurrentOutlook({
        seasonId: `${detected.season}-${league}`,
        league, clubs: currentClubs, fixtures: s.fixtures, params: shippedParams, targets, rules,
        // §4 „Wichtigstes kommendes Spiel", from the season configuration.
        impactTargets: leagueConfig.impactTargets ?? [],
        // The half-season anchor, likewise from the configuration (§7).
        herbstmeisterUntilMatchday: herbstmeisterAnchor(leagueConfig),
      }),
      // Per club, where its rating came from. The app marks anything not live.
      ratingProvenance: Object.fromEntries(
        s.clubs.map((c) => [c.clubId, ratingProvenance[c.clubId]]),
      ),
      // The date of the ratings THIS forecast was computed with (Brief 34). The
      // app shows it; it is the whole reason the forecast may go on being
      // recomputed while clubelo is unreachable instead of freezing.
      ratingsEffectiveAt,
      // Present only while the bridge runs, so an outlook without it stays
      // byte-identical to what it was before the bridge existed.
      ...(ratingsBridge ? { ratingsBridge: { ...ratingsBridge, leagues: undefined, ...ratingsBridge.leagues[league] } } : {}),
    };
    if (await writeIfChanged(path.join(dir, "outlook.json"), stable(outlook))) {
      changes.push(`${league} current outlook`);
    }
    outlooks[league] = outlook;

    // The frozen curve needs ONE pre-season rating per club. Where it is
    // missing the feature does not fail — but it must not claim what it does
    // not have, so the artefact records the start it actually has (§5.3).
    const firstKickoff = s.fixtures.reduce((min, f) => (f.kickoff < min ? f.kickoff : min), s.fixtures[0].kickoff);
    let existingTimeline = null;
    try {
      existingTimeline = JSON.parse(await fs.readFile(path.join(dir, "timeline-frozen.json"), "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    // FROM THE BRIDGE'S SECOND SEASON ON (epic #108, item 2.3) the archive has no
    // pre-season rating for the clubs that came up. The curve then starts on
    // the state carried over the summer. Decided by the curve itself once it
    // exists: clubelo's return in the middle of a season must not put a
    // different start under points already computed.
    let carriedStart = null;
    if (existingTimeline?.frozenBridgedFrom) {
      const { frozenRatings, frozenSnapshotId, frozenEffectiveAt, frozenBridgedFrom } = existingTimeline;
      carriedStart = { ratings: frozenRatings, snapshotId: frozenSnapshotId, effectiveAt: frozenEffectiveAt, bridgedFrom: frozenBridgedFrom };
    }
    if (bridge?.base.carried) {
      const fresh = Object.fromEntries(s.clubs.map((c) => [c.clubId, bridge.base.ratings[c.clubId]]));
      // A result of the old season corrected over the summer moves the start;
      // the points computed on the former one then go. Asked of EVERY existing
      // curve, marked or not: one started on the archive must not have its start
      // replaced under points that were computed on the archive.
      if (s.clubs.some((c) => existingTimeline?.frozenRatings?.[c.clubId] !== fresh[c.clubId])) existingTimeline = null;
      carriedStart = { ratings: fresh, snapshotId: bridge.anchor.snapshotId, effectiveAt: bridge.base.asOf, bridgedFrom: bridge.config.resultsFrom };
    }
    const frozenMeta = carriedStart ?? findPreMatchSnapshot(index, firstKickoff);
    if (!frozenMeta) {
      log(`${league}: no pre-season snapshot — frozen timeline skipped, app enters its degraded state`);
    } else {
      const frozenSnap = carriedStart ?? await readSnapshot(ratingsDir, frozenMeta.snapshotId);
      const missingFrozen = s.clubs.filter((c) => frozenSnap.ratings[c.clubId] === undefined);
      if (missingFrozen.length) {
        log(`${league}: ${missingFrozen.length} club(s) lack a pre-season rating — frozen timeline skipped`);
      } else {
        const timeline = buildFrozenTimeline({
          seasonId: `${detected.season}-${league}`,
          league,
          frozenClubs: s.clubs.map((c) => ({ clubId: c.clubId, rating: frozenSnap.ratings[c.clubId] })),
          fixtures: s.fixtures,
          params: shippedParams,
          targets,
          rules,
          existing: existingTimeline,
          log,
          herbstmeisterUntilMatchday: herbstmeisterAnchor(leagueConfig),
        });
        const payload = {
          ...timeline,
          frozenSnapshotId: frozenMeta.snapshotId,
          frozenEffectiveAt: frozenMeta.effectiveAt,
          // Carried forward since that day, not published by clubelo.
          ...(carriedStart ? { frozenBridgedFrom: carriedStart.bridgedFrom } : {}),
          // The ratings the curve was computed from. The Modellgüte page needs
          // them for „Trefferquote live vs eingefroren" and must not invent a
          // second frozen rating source of its own (§10).
          frozenRatings: Object.fromEntries(s.clubs.map((c) => [c.clubId, frozenSnap.ratings[c.clubId]])),
          label: frozenRatingLabel({
            seasonStart: String(firstKickoff).slice(0, 10),
            earliestEffectiveAt: frozenMeta.effectiveAt,
          }),
          computed: undefined, // run-scoped; must not make the file differ per run
        };
        if (await writeIfChanged(path.join(dir, "timeline-frozen.json"), stable(payload))) {
          changes.push(`${league} frozen timeline (+${timeline.computed} point(s))`);
        }
      }
    }

    // --- the LIVE-rating timeline (§5.3, V1.2) -----------------------------
    // Possible only where archived point-in-time ratings exist. Points without
    // one are skipped and named, never back-extrapolated.
    let existingLive = null;
    try {
      existingLive = JSON.parse(await fs.readFile(path.join(dir, "timeline-live.json"), "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    // The index AFTER this run's snapshot was appended, not before. Reading the
    // pre-append index would leave the live timeline one run behind — and would
    // rewrite the file on every run, which breaks „commit only on change".
    const live = buildLiveTimeline({
      seasonId: `${detected.season}-${league}`,
      league,
      clubs: s.clubs,
      fixtures: s.fixtures,
      params: shippedParams,
      targets,
      rules,
      bridgedOn: (date) => {
        if (!timelineBridge || (timelineBridge.until !== null && date >= timelineBridge.until)) return null;
        const { anchor, base, config: { resultsFrom } } = timelineBridge;
        const { ratings: carriedTo } = bridgeLeague({
          league, clubs: s.clubs, fixtures: s.fixtures, anchorRatings: base.ratings, resultsFrom: base.resultsFrom, resultsBefore: date,
        });
        return { snapshotId: anchor.snapshotId, ratings: carriedTo, bridgedFrom: resultsFrom };
      },
      ratingsOn: (date) => {
        const meta = findSnapshotAsOf(index, date);
        if (!meta) return null;
        const snap = snapshotsById.get(meta.snapshotId);
        return snap ? { snapshotId: meta.snapshotId, ratings: snap.ratings } : null;
      },
      existing: existingLive,
      log,
      herbstmeisterUntilMatchday: herbstmeisterAnchor(leagueConfig),
    });
    if (live.gaps.length) {
      log(`${league}: live timeline has ${live.gaps.length} gap(s) — named in the artefact, not filled`);
    }
    const livePayload = { ...live, computed: undefined };
    if (await writeIfChanged(path.join(dir, "timeline-live.json"), stable(livePayload))) {
      changes.push(`${league} live timeline (+${live.computed} point(s))`);
    }
  }

  // --- 6c. the relegation play-off (§6) -------------------------------------
  // Deliberately AFTER both leagues: it is one simulation across the two, and
  // both league views read it from complementary sides. It is written once, at
  // the season level, so there is no per-league copy that could disagree.
  {
    const playoff = buildPlayoffArtefact({
      season: detected.season,
      playoffConfig: config.relegationPlayoff,
      outlooks,
      fixtures: { bl1: seasons.bl1.fixtures, bl2: seasons.bl2.fixtures },
      ratings,
      params: shippedParams,
      log,
    });
    const file = path.join(dataDir, "seasons", String(detected.season), "playoff.json");
    if (await writeIfChanged(file, stable(playoff))) changes.push("relegation play-off");
  }

  // --- 7. write the season data --------------------------------------------
  for (const league of LEAGUES) {
    const s = seasons[league];
    const payload = {
      schemaVersion: 1,
      league,
      season: detected.season,
      source: s.source,
      clubs: s.clubs.map((c) => ({ clubId: c.clubId, name: c.name, openLigaDbId: c.openLigaDbId })),
      fixtures: s.fixtures,
    };
    const file = path.join(dataDir, "seasons", String(detected.season), league, "season.json");
    if (await writeIfChanged(file, stable(payload))) changes.push(`${league} fixtures/results`);
  }

  // --- 8. dataUpdatedAt moves ONLY on a substantive change -----------------
  const metaFile = path.join(dataDir, "meta.json");
  let meta = { schemaVersion: 1, dataUpdatedAt: null, season: detected.season };
  try {
    meta = JSON.parse(await fs.readFile(metaFile, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }

  if (changes.length === 0) {
    log("nothing changed — no commit, and dataUpdatedAt deliberately stays put");
    return { changed: false, season: detected.season, changes: [], dataUpdatedAt: meta.dataUpdatedAt, carried };
  }

  // TWO CLOCKS (Brief 34). Results and ratings come from different sources with
  // different failure modes, and one timestamp for both is what made an outage
  // of one look like an outage of everything. `dataUpdatedAt` keeps its meaning
  // — the last substantive change of anything — and the two new fields say what
  // that change actually consisted of.
  //
  // Both stay pure functions of the inputs, or „commit only on change" breaks:
  // `resultsUpdatedAt` moves only when a result changed, `ratingsEffectiveAt` is
  // the date of the snapshot the forecast used.
  const resultsChanged = changes.some((c) => c.includes("fixtures/results"));
  meta = {
    schemaVersion: 1,
    season: detected.season,
    // The moment of the last SUBSTANTIVE change. The app shows this neutrally
    // as „Datenstand" and must not derive any workflow-health claim from it.
    dataUpdatedAt: observedAt,
    resultsUpdatedAt: resultsChanged ? observedAt : (meta.resultsUpdatedAt ?? observedAt),
    // A DATE, not a timestamp: clubelo publishes one snapshot per day, so an
    // hour here would suggest a precision the source does not have.
    ratingsEffectiveAt,
    ...(ratingsBridge ? { ratingsBridge } : {}),
    ...(ratingsUnbooked ? { ratingsUnbooked } : {}),
    dataHash: sha(LEAGUES.map((l) => stable(seasons[l].fixtures)).join("")),
    lastChanges: changes,
  };
  await writeIfChanged(metaFile, stable(meta));
  log(`changed: ${changes.join(", ")}`);

  return { changed: true, season: detected.season, changes, dataUpdatedAt: observedAt, backfill, carried };
}
