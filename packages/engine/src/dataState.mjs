// ============================================================================
//  Data age and staleness (§5.1).
//
//  DATA AGE AND WORKFLOW HEALTH ARE TWO DIFFERENT QUESTIONS — one timestamp
//  cannot answer both.
//
//  Under "commit only on change", a successful check that finds nothing new
//  commits nothing, so any committed timestamp goes stale whenever there is
//  simply no football. Updating it on every check would force a commit and a
//  deployment every two hours and break that contract.
//
//  Therefore:
//   - `dataUpdatedAt` is the moment of the last SUBSTANTIVE data change. The app
//     shows it neutrally as „Datenstand: <Zeitpunkt>" and MUST NOT infer a
//     workflow failure from its age. An old value is normal during an
//     international break and all off-season.
//   - Workflow health is monitored EXCLUSIVELY through GitHub Actions failure
//     notifications. The app has no access to job status and does not pretend to.
//   - The one staleness claim the committed data can support is SCHEDULE-AWARE:
//     a fixture whose kickoff is more than the grace period in the past with no
//     result committed. That statement is true regardless of WHY the result is
//     missing — postponement, source outage, workflow failure — which is exactly
//     what makes it honest.
// ============================================================================

/** Default grace period after kickoff before a missing result is worth saying. */
export const DEFAULT_GRACE_HOURS = 6;

/** „Datenstand: <Zeitpunkt>" — neutral, with no health claim attached. */
export function formatDataUpdatedAt(dataUpdatedAt, locale = "de-DE") {
  if (!dataUpdatedAt) return "Datenstand: unbekannt";
  const d = new Date(dataUpdatedAt);
  if (Number.isNaN(d.getTime())) return "Datenstand: unbekannt";
  const formatted = d.toLocaleString(locale, {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
  return `Datenstand: ${formatted}`;
}

/**
 * Fixtures whose result is overdue.
 *
 * A fixture qualifies when its scheduled kickoff lies more than `graceHours` in
 * the past and no result is committed. Nothing here looks at `dataUpdatedAt`:
 * the age of the last data change is not evidence of anything.
 *
 * @param {Array} fixtures  each with { id, kickoff, gh?, ga?, homeName?, awayName? }
 * @param {Date|string|number} now
 * @param {number} graceHours
 */
export function overdueResults(fixtures, now = new Date(), graceHours = DEFAULT_GRACE_HOURS) {
  const nowMs = new Date(now).getTime();
  const cutoff = nowMs - graceHours * 3600 * 1000;
  return fixtures
    .filter((f) => {
      if (f.gh !== undefined && f.ga !== undefined) return false;
      const k = new Date(f.kickoff).getTime();
      return Number.isFinite(k) && k < cutoff;
    })
    .sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
}

/**
 * The header's staleness line, or null when there is nothing honest to say.
 *
 * Deliberately never mentions the workflow, the pipeline, or a failure: the
 * committed data cannot distinguish a postponement from an outage, so the
 * wording claims only what is actually observable.
 */
export function stalenessWarning(fixtures, now = new Date(), graceHours = DEFAULT_GRACE_HOURS) {
  const overdue = overdueResults(fixtures, now, graceHours);
  if (overdue.length === 0) return null;

  const first = overdue[0];
  const label = first.homeName && first.awayName
    ? `${first.homeName} – ${first.awayName}`
    : first.id;
  const text = overdue.length === 1
    ? `Ergebnis vom Spiel ${label} steht noch aus — Daten möglicherweise veraltet`
    : `Ergebnis vom Spiel ${label} und ${overdue.length - 1} weiteren steht noch aus — Daten möglicherweise veraltet`;

  return { text, fixtures: overdue, count: overdue.length, graceHours };
}

/**
 * Season phase, so the app never breaks between seasons (§5.5).
 *
 *   preSeason  — fixtures published, nothing played yet
 *   inSeason   — some but not all fixtures played
 *   finished   — every fixture played; show the completed season with a clear
 *                „Saison beendet" state until new fixtures appear
 */
export function seasonPhase(fixtures) {
  if (!fixtures.length) return "noFixtures";
  const played = fixtures.filter((f) => f.gh !== undefined && f.ga !== undefined).length;
  if (played === 0) return "preSeason";
  if (played === fixtures.length) return "finished";
  return "inSeason";
}

export const SEASON_PHASE_LABEL = {
  noFixtures: "Spielplan noch nicht veröffentlicht",
  preSeason: "Saison beginnt in Kürze — Prognose vor dem 1. Spieltag",
  inSeason: null,
  finished: "Saison beendet",
};

/**
 * Does the season-stamped configuration match the season the data is for?
 *
 * §5.5 requires a VISIBLE warning on a mismatch: European slot mapping and every
 * rule change live in one stamped file, and running last season's slots against
 * this season's table would be wrong in a way nobody would notice.
 */
export function configStampWarning(config, detectedSeason) {
  if (config?.season === undefined || config.season === null) {
    return "Saisonkonfiguration trägt keinen Saisonstempel — Regeln und Europapokalplätze sind nicht überprüfbar";
  }
  if (Number(config.season) !== Number(detectedSeason)) {
    return `Saisonkonfiguration ist für ${config.season}, die Daten sind für ${detectedSeason} — `
      + "Regeln, Plätze und Zielzonen können falsch sein";
  }
  return null;
}

/**
 * Clubs currently running on a carried-forward rating (v5.7 Addendum 2.6).
 *
 * §8 honesty requirement, not a nicety: a forecast partly built on stale inputs
 * must say so. The marker is per club, and it is SELF-CLEARING — the moment
 * clubelo lists a club again its live value is used and this returns nothing.
 */
export function carriedRatings(outlook) {
  const provenance = outlook?.ratingProvenance;
  if (!provenance) return [];
  return Object.entries(provenance)
    .filter(([, p]) => p?.provenance === "carried-forward")
    .map(([clubId, p]) => ({ clubId, effectiveAt: p.effectiveAt, ageDays: p.ageDays }))
    .sort((a, b) => a.clubId.localeCompare(b.clubId));
}

/** The per-club marker text. */
export function carriedRatingNote(entry, locale = "de-DE") {
  const d = new Date(`${entry.effectiveAt}T00:00:00Z`);
  const when = Number.isNaN(d.getTime())
    ? entry.effectiveAt
    : d.toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "UTC" });
  return `Rating vom ${when} — clubelo führt diesen Klub derzeit nicht fort.`;
}

/**
 * How current the ratings behind the forecast are (Brief 34).
 *
 * A DATA statement, never a workflow-health claim: it says which day's ratings
 * the committed forecast used, which is a fact the committed files carry. It
 * does not and cannot say whether the pipeline is well — the standing rule
 * („Datenalter ≠ Workflow-Gesundheit") applies here as much as to `dataUpdatedAt`.
 *
 * `fresh` allows one day. clubelo publishes once per day and our run may land
 * before that day's file exists, so „yesterday" is the ordinary state for part
 * of every day; calling it stale would make the warning meaningless by crying
 * wolf daily. Two days means a publication was actually missed.
 *
 * Returns null when the data carries no rating date at all — an artefact from
 * before this field existed, which must render nothing rather than „unbekannt".
 */
export function ratingStatus(meta, now = new Date()) {
  const effectiveAt = meta?.ratingsEffectiveAt;
  if (!effectiveAt) return null;
  const day = Date.parse(`${effectiveAt}T00:00:00Z`);
  if (Number.isNaN(day)) return null;
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  const ageDays = Math.round((today - day) / 86400000);

  // THE ELO BRIDGE (epic #83, item 3.1). While it runs, the archive's date says
  // little: the anchor's content is older than its date (#85), and the forecast
  // does not rest on it alone but on the league results carried forward from
  // it. So the line names what the forecast actually rests on, stays orange
  // (it is an estimate, Brief 35 §7), and keeps the half about the results.
  const bridge = meta?.ratingsBridge;
  if (bridge?.resultsFrom) {
    const last = Object.values(bridge.leagues ?? {})
      .map((l) => (l?.lastKickoff ? String(l.lastKickoff).slice(0, 10) : null))
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;
    return {
      effectiveAt,
      ageDays,
      fresh: false,
      bridged: true,
      label: last ? `Ratings: fortgeschrieben bis ${formatDay(last)}` : "Ratings: fortgeschrieben",
      warning: (bridge.newerSnapshotAt
        ? "clubelo liefert wieder Ratings, sie sind aber noch nicht auf dem Stand der Ergebnisse. "
        : "clubelo liefert derzeit keine neuen Ratings. ")
        + "Die Prognose schreibt sie seit dem "
        + `${formatDay(bridge.resultsFrom)} selbst aus den Ligaergebnissen fort`
        // From its second season on (epic #108): that date lies in an earlier one.
        + (bridge.carried ? ", über den Saisonwechsel hinweg" : "")
        + (last ? ` (zuletzt ${formatDay(last)})` : "")
        + " — mit einer geschätzten Rechenregel und ohne Pokal- und Europapokalspiele. "
        + "Die Ergebnisse und die Tabelle sind aktuell.",
    };
  }

  // A NEW DATE IS NOT A NEW RATING (#85): the pipeline names league matches the
  // ratings demonstrably lack. Then the date says nothing about how current
  // they are, and the line is never green, however recent the date.
  const unbooked = meta?.ratingsUnbooked;
  if (unbooked?.matches > 0) {
    return {
      effectiveAt,
      ageDays,
      fresh: false,
      label: `Ratings: ${formatDay(effectiveAt)}, unvollständig`,
      warning: `Die Prognose rechnet mit Ratings vom ${formatDay(effectiveAt)}, in denen mindestens `
        + `${unbooked.matches} Ligaspiele seit dem ${formatDay(unbooked.since)} fehlen — clubelo hat sie `
        + "nicht verbucht. Die Ergebnisse und die Tabelle sind aktuell.",
    };
  }

  const fresh = ageDays <= 1;
  return {
    effectiveAt,
    ageDays,
    fresh,
    label: `Ratings: ${formatDay(effectiveAt)}`,
    // Shown only when stale — the forecast is still computed, and this says on
    // what. „Die Ergebnisse sind aktuell" is the half that stops the reader
    // from distrusting the table too.
    warning: fresh ? null
      : `Die Prognose rechnet mit Ratings vom ${formatDay(effectiveAt)} (${ageDays} Tage alt) — `
        + "clubelo liefert derzeit keine neueren. Die Ergebnisse und die Tabelle sind aktuell.",
  };
}

const formatDay = (iso, locale = "de-DE") => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
};

/** One summary line for the header, while any carried rating is in use. */
export function carriedRatingSummary(carried, nameOf = (id) => id) {
  if (!carried.length) return null;
  const names = carried.map((c) => nameOf(c.clubId)).join(", ");
  const oldest = Math.max(...carried.map((c) => c.ageDays));
  return carried.length === 1
    ? `${names} rechnet mit einem ${oldest} Tage alten Rating — clubelo führt den Klub derzeit nicht fort.`
    : `${carried.length} Klubs rechnen mit einem älteren Rating (bis zu ${oldest} Tage): ${names}. `
      + "clubelo führt sie derzeit nicht fort.";
}
