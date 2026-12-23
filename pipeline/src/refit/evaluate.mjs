// The yearly check while clubelo publishes nothing (#107): the shipped
// parameters on the season they never saw, on ratings the Elo bridge carried
// forward. It fits nothing and proposes nothing — the parameters stay.
//
// Why not a refit: the fit window would have to take bridged ratings, estimates,
// among training data that so far holds only what clubelo published.
//
// Every match is judged on the ratings BEFORE it: the anchor plus the league
// results of earlier days, the pipeline's own bridge (bridgeLeague), not a copy.
//
// THE YARDSTICK. One log-loss alone says little, so the seasons of the fit
// window stand beside it, computed twice: on clubelo's ratings, and on ratings
// carried forward the same way from each club's first value of that season. The
// second is the like-for-like one. Both are in-sample — the parameters were
// fitted on them — and the report says so.

import fs from "node:fs/promises";
import path from "node:path";
import { heldOutMetrics } from "../../../packages/fit/src/procedure.mjs";
import { bridgeLeague, readBridgeConfig } from "../eloBridgeRun.mjs";
import { anchorClubIds, readCommittedSeason, seasonBase } from "../eloBridgeSeason.mjs";
import { loadTrainingSeason } from "../eloBridgeFit.mjs";
import { newestCompleteSnapshot, readIndex, readSnapshot, resolveArchiveBase } from "../snapshots.mjs";

export class EvaluationError extends Error {}

const LEAGUES = ["bl1", "bl2"];
const isPlayed = (f) => f.gh != null && f.ga != null;

/** 2026 -> "2026/27", the form the app reads back. */
export const seasonLabel = (year) => `${year}/${String((year + 1) % 100).padStart(2, "0")}`;

/** The seasons the shipped parameters were fitted on, from "2011/12–2025/26". */
export function fittedSeasons(params) {
  const m = /^(\d{4})\/\d{2}–(\d{4})\/\d{2}$/.exec(params?.provenance?.fitSeasons ?? "");
  if (!m) throw new EvaluationError("season-params.json does not name its training window (provenance.fitSeasons)");
  return { from: Number(m[1]), to: Number(m[2]) };
}

/** The newest committed season in which a match has been played. */
export async function newestStartedSeason(dataDir) {
  const years = (await fs.readdir(path.join(dataDir, "seasons"))).filter((d) => /^\d{4}$/.test(d)).map(Number);
  for (const year of years.sort((a, b) => b - a)) {
    let seasons;
    try {
      seasons = await readCommittedSeason(dataDir, year);
    } catch (e) {
      if (/does not exist/.test(e.message)) continue; // a configured season without data yet
      throw e;
    }
    if (LEAGUES.some((l) => seasons[l].fixtures.some(isPlayed))) return year;
  }
  throw new EvaluationError("no committed season has a played match");
}

/**
 * One league's matches with the bridge's ratings before each of them, in the
 * shape heldOutMetrics takes.
 */
export function bridgedMatches({ league, clubs, fixtures, anchorRatings, resultsFrom }) {
  const byDay = new Map();
  const ratingsOn = (day) => {
    if (!byDay.has(day)) {
      byDay.set(day, bridgeLeague({ league, clubs, fixtures, anchorRatings, resultsFrom, resultsBefore: day }).ratings);
    }
    return byDay.get(day);
  };
  return fixtures.map((f) => {
    const ratings = ratingsOn(String(f.kickoff).slice(0, 10));
    return {
      id: String(f.id), league, homeGoals: f.gh, awayGoals: f.ga, isGhost: f.isGhost ?? false,
      eloHome: ratings[f.homeClubId], eloAway: ratings[f.awayClubId],
    };
  });
}

/** One season of the fit window: log-loss on clubelo's ratings and on carried ones. */
function trainingSeason(season, params, dataDir) {
  const clubelo = [];
  const bridged = [];
  for (const league of LEAGUES) {
    const matches = loadTrainingSeason(league, season, dataDir); // chronological
    const anchorRatings = {};
    for (const m of matches) {
      anchorRatings[m.home] ??= m.eloHome;
      anchorRatings[m.away] ??= m.eloAway;
    }
    clubelo.push(...matches.map((m) => ({ ...m, league })));
    bridged.push(...bridgedMatches({
      league,
      clubs: Object.keys(anchorRatings).map((clubId) => ({ clubId })),
      fixtures: matches.map((m) => ({
        id: m.id, kickoff: m.kickoff, homeClubId: m.home, awayClubId: m.away,
        gh: m.homeGoals, ga: m.awayGoals, isGhost: m.isGhost,
      })),
      anchorRatings,
      resultsFrom: matches[0].kickoff.slice(0, 10),
    }));
  }
  return {
    season,
    matches: clubelo.length,
    clubelo: heldOutMetrics(clubelo, params).logLoss,
    bridged: heldOutMetrics(bridged, params).logLoss,
  };
}

/**
 * Judge the shipped parameters on a completed season after their fit window.
 *
 * @param {string} dataDir
 * @param {number|null} [season]  default: the newest season that has begun
 */
export async function evaluateIncumbent({ dataDir, season = null }) {
  const shipped = JSON.parse(await fs.readFile(path.join(dataDir, "season-params.json"), "utf8"));
  const window = fittedSeasons(shipped);
  const year = season ?? await newestStartedSeason(dataDir);
  if (year <= window.to) {
    throw new EvaluationError(
      `season ${seasonLabel(year)} is not after the training window ${seasonLabel(window.from)}–${seasonLabel(window.to)} — `
        + "a check on it would not be independent",
    );
  }

  const seasons = await readCommittedSeason(dataDir, year);
  for (const l of LEAGUES) {
    const open = seasons[l].fixtures.filter((f) => !isPlayed(f)).length;
    if (open || !seasons[l].fixtures.length) {
      throw new EvaluationError(`season ${seasonLabel(year)} is not over: ${open} of ${seasons[l].fixtures.length} ${l} matches have no result`);
    }
  }

  const config = await readBridgeConfig(dataDir);
  if (!config) {
    throw new EvaluationError("there is no elo-bridge.json, so there are no carried ratings to check on — decide first which ratings this check uses (#107)");
  }
  const loadSeason = (y) => readCommittedSeason(dataDir, y);
  const ratingsDir = resolveArchiveBase(dataDir);
  const index = await readIndex(ratingsDir);
  const anchor = await newestCompleteSnapshot(
    { snapshots: index.snapshots.filter((m) => m.contentHash === config.anchorContentHash) },
    await anchorClubIds({ config, season: year, seasons, loadSeason }),
    (id) => readSnapshot(ratingsDir, id),
  );
  if (!anchor) throw new EvaluationError(`no complete archived snapshot with the bridge's anchor ${config.anchorContentHash}`);
  const base = await seasonBase({ config, season: year, seasons, anchorRatings: anchor.ratings, loadSeason });

  const byLeague = Object.fromEntries(LEAGUES.map((league) => [league, bridgedMatches({
    league, clubs: seasons[league].clubs, fixtures: seasons[league].fixtures,
    anchorRatings: base.ratings, resultsFrom: base.resultsFrom,
  })]));

  return {
    season: year,
    window,
    bridge: {
      anchorSnapshotId: anchor.snapshotId, anchorContentHash: config.anchorContentHash,
      resultsFrom: config.resultsFrom, bridgeYear: base.bridgeYear,
    },
    total: heldOutMetrics([...byLeague.bl1, ...byLeague.bl2], shipped.params),
    bl1: heldOutMetrics(byLeague.bl1, shipped.params),
    bl2: heldOutMetrics(byLeague.bl2, shipped.params),
    fitted: Array.from({ length: window.to - window.from + 1 }, (_, i) =>
      trainingSeason(window.from + i, shipped.params, dataDir)),
  };
}

const num = (v, d = 4) => v.toFixed(d).replace(".", ",");

/** The report a person reads. */
export function evaluationReport(e, { commit = null } = {}) {
  const label = seasonLabel(e.season);
  const window = `${seasonLabel(e.window.from)}–${seasonLabel(e.window.to)}`;
  const worse = e.fitted.filter((f) => f.bridged > e.total.logLoss).length;
  const row = (name, m) => `| ${name} | ${m.matches} | ${num(m.logLoss)} | ${num(m.brier)} | ${num(m.rps)} | ${num(m.ece, 2)} |`;
  const further = e.bridge.bridgeYear > 1
    ? ` Es ist Jahr ${e.bridge.bridgeYear} der Fortschreibung: Startwerte sind über den Sommer übertragen, Aufsteiger aus der 3. Liga beginnen mit einem geschätzten Wert.`
    : "";
  return `Die ausgelieferten Modellparameter wurden an der Saison ${label} geprüft. **Sie bleiben unverändert**: dieser Lauf passt nichts neu an und schlägt nichts vor (#107).

## Ergebnis

| | Spiele | Log-Loss | Brier | RPS | ECE (Pp.) |
|---|---|---|---|---|---|
${row("Beide Ligen", e.total)}
${row("Bundesliga", e.bl1)}
${row("2. Bundesliga", e.bl2)}
| _Raten (je ein Drittel)_ | | ${num(Math.log(3))} | ${num(2 / 3)} | | |

Überall gilt: niedriger ist besser.

## Worauf die Zahlen beruhen

- **Die Parameter haben diese Saison nie gesehen.** Sie wurden an ${window} angepasst; es ist eine unabhängige Prüfung.
- **Die Ratings sind fortgeschrieben, nicht von clubelo veröffentlicht.** Sie beginnen beim archivierten Stand \`${e.bridge.anchorSnapshotId}\`, dem die Ligaspiele ab dem ${e.bridge.resultsFrom} fehlen, und verbuchen diese mit einer geschätzten Rechenregel. Pokal und Europapokal fehlen.${further}
- Geprüft wird deshalb beides zusammen, Modell **und** Fortschreibung. Jedes Spiel wird mit dem Stand vor seinem Anstoß bewertet.
- Es sind **nicht** die Vorhersagen, die die App während der Saison gezeigt hat. Die stehen auf der Seite Modellgüte.

## Einordnung

Log-Loss beider Ligen in den Saisons, an denen die Parameter angepasst wurden:

| Saison | mit clubelos Ratings | fortgeschrieben ab Saisonstart |
|---|---|---|
${e.fitted.map((f) => `| ${seasonLabel(f.season)} | ${num(f.clubelo)} | ${num(f.bridged)} |`).join("\n")}
| **${label}** | – | **${num(e.total.logLoss)}** |

Vergleichbar ist die rechte Spalte. Dort waren ${worse} von ${e.fitted.length} Saisons schlechter vorhersagbar als ${label}. Der Vergleich bevorzugt die früheren Saisons, denn Modell und Rechenregel wurden an ihnen angepasst; ein etwas höherer Wert in ${label} ist darum zu erwarten.

Eine einzelne Saison schwankt stark, der ECE besonders. Ein Wert außerhalb der Spanne der früheren Saisons ist ein Anlass zum Nachsehen (Daten, Fortschreibung), kein Beleg gegen das Modell.

## Zu tun

- [ ] Gelesen; bei einem Wert außerhalb der Spanne ein eigenes Issue anlegen
- [ ] Entscheiden, ob es im nächsten Sommer bei der Prüfung bleibt${commit ? `\n\nGerechnet auf Commit ${commit}.` : ""}
`;
}
