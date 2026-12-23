// ============================================================================
//  Archive-season honesty text (§V2b.1 §4). Two sentences the brief requires,
//  in ONE place so a render anchor test pins each and it cannot drift.
//
//  WHICH season gets which sentence is a fact about that season, not about its
//  being over (#106): 2026/27 will be an archive season whose forecasts were
//  made before the matches, and outside the training window.
// ============================================================================

/**
 * Was this finished season's forecast reconstructed afterwards? True where every
 * pre-match entry was filled in later. A season without entries counts as
 * reconstructed: claiming „the forecast of the time" needs evidence.
 */
export const isRetrospective = (ctx) =>
  Boolean(ctx?.isArchive) && !(ctx.prematch?.entries ?? []).some((e) => e.provenance !== "backfilled");

/** First and last starting year of the training window, or null. */
export function fitWindow(params) {
  const m = /^(\d{4})\/\d{2}–(\d{4})\/\d{2}$/.exec(params?.provenance?.fitSeasons ?? "");
  return m ? { from: Number(m[1]), to: Number(m[2]) } : null;
}

/**
 * §4.2 — the retrospective label on every historical timeline (§11). It says
 * plainly that the curve is a replay with today's parameters, not the forecast
 * that was actually made at the time; the parameter version is named so the
 * reader can see which model produced it.
 */
export const retrospectiveLabel = (paramVersion) =>
  `Retrospektive Modellrechnung mit den heutigen Parametern${paramVersion ? ` (Parameterversion ${paramVersion})` : ""} — nicht die damalige Vorhersage.`;

/**
 * §4.1 — the in-sample obligation, shown wherever a historical season's model
 * quality or accuracy is displayed. A backward look inside the training window is
 * not an independent test of the model. The window comes from the shipped
 * parameters, so a refit moves the note by itself; null outside it.
 */
export function inSampleNote(params, season) {
  const w = fitWindow(params);
  if (!w || Number(season) < w.from || Number(season) > w.to) return null;
  return `${params.provenance.fitSeasons} ist das Trainingsfenster der heutigen Parameter — Rückblicke in diesem Fenster sind keine unabhängige Prüfung des Modells.`;
}

/**
 * §ARCHIV_DUELLE §2.3 — the duel caption. On an archive season it names the §8
 * subtlety: the „both ≥ 10 % on the same goal" test rests on the RETROSPECTIVE
 * model run with today's parameters, not on the assessment made at the time. The
 * live caption is passed through unchanged.
 */
export const DUEL_ARCHIVE_CAPTION =
  "Spiele, bei denen beide Klubs vor dem Spieltag mindestens 10 % Chance auf dasselbe Ziel hatten — nach der retrospektiven Modellrechnung mit den heutigen Parametern, nicht nach damaliger Einschätzung.";

/**
 * The sentence the LIVE duel caption gains when the card also shows PLAYED duels
 * (§DUELLE_ERGEBNISSE §2): what was at stake before the matchday, beside how it
 * ended.
 */
export const DUEL_PLAYED_NOTE =
  "Gespielte Duelle sind nach dem Rechnungsstand vor ihrem jeweiligen Spieltag bestimmt; die Prozente sind die von damals, das Ergebnis das echte.";

/**
 * The same sentence where the live curve is carried forward (#86): its
 * percentages were not shown at the time, they are computed for that state.
 */
export const DUEL_PLAYED_BRIDGED_NOTE =
  "Gespielte Duelle sind nach dem Rechnungsstand vor ihrem jeweiligen Spieltag bestimmt; die Prozente sind dafür nachgerechnet, mit Ratings, die die App aus den Ligaergebnissen fortgeschrieben hat. Das Ergebnis ist das echte.";

/**
 * The caption over a fixture list that highlights duels (Spieltage, Szenarien).
 * Live: read off today's forecast. Reconstructed season: the archive caption. A
 * finished season whose forecasts were real: the state before each matchday. It
 * says nothing about percentages or results: the lists below show other ones
 * than the duel card, or the reader's own.
 */
export function duelHighlightCaption(ctx) {
  if (isRetrospective(ctx)) return DUEL_ARCHIVE_CAPTION;
  return ctx.isArchive
    ? "Hervorgehoben: direkte Duelle (beide Klubs ≥ 10 % auf dasselbe Ziel, nach dem Rechnungsstand vor dem Spieltag)."
    : "Hervorgehoben: direkte Duelle (beide Klubs ≥ 10 % auf dasselbe Ziel).";
}

/**
 * §HALBSERIEN §5 — the honesty anchor of the half-season package, required
 * verbatim wherever over/under performance is split into Hinrunde and
 * Rückrunde.
 *
 * Without it the view tells regression to the mean as a collapse in form. The
 * Rückrunde forecasts already know the Hinrunde — they run on live ratings that
 * moved with those results — so a club that overachieved in the first half and
 * then merely meets its RAISED expectation shows a smaller number here without
 * having played worse. What is measured is performance relative to the
 * expectation of the moment, never points form.
 *
 * The word „Form" is deliberately absent from every UI string of this package
 * for the same reason; a source scan enforces it.
 */
export const HALBSERIE_ERWARTUNG_NOTE =
  "Die Erwartung lernt mit: Die Rückrunden-Prognosen kennen die Hinrunde bereits (Live-Ratings). "
  + "Ein Klub, der in der Hinrunde überraschte und in der Rückrunde seine neue Erwartung erfüllt, "
  + "zeigt hier keinen Einbruch — gemessen wird Leistung relativ zur jeweils aktuellen Erwartung, "
  + "nicht Punkteform.";
