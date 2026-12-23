import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { harness } from "./harness/build.mjs";
import { ratingStatus } from "../../../packages/engine/src/dataState.mjs";

// ============================================================================
//  The second clock (Brief 34): how current the RATINGS behind the forecast are.
//
//  It exists because results and ratings come from different sources with
//  different outages, and one timestamp for both made an outage of one look
//  like an outage of everything. The line states a fact the committed data
//  carries — which day's ratings the forecast used — and never a claim about
//  the workflow, which the app cannot observe.
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../../..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(REPO, p), "utf8"));
const strip = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const { Ready } = await harness();
const LIVE = read("data/meta.json").season;
// The committed meta.json WITHOUT the bridge, and without the note about missing
// league matches (#85) that may follow it. Whether the bridge runs is a
// passing state of the running season (epic #83); a test that means „no
// bridge" must construct that, or it fails the day the cron commits one — the
// probe of 2026-12-23 found exactly these tests doing so.
const baseMeta = () => {
  const { ratingsBridge, ratingsUnbooked, ...rest } = read("data/meta.json");
  return rest;
};

test("today and yesterday are fresh; two days is stale", () => {
  const now = new Date("2026-08-29T18:00:00Z");
  assert.equal(ratingStatus({ ratingsEffectiveAt: "2026-08-29" }, now).fresh, true);
  // Yesterday is the ORDINARY state for part of every day: clubelo publishes
  // once a day and a run may land before that file exists. Calling it stale
  // would raise the warning daily and teach the reader to ignore it.
  assert.equal(ratingStatus({ ratingsEffectiveAt: "2026-08-28" }, now).fresh, true);
  assert.equal(ratingStatus({ ratingsEffectiveAt: "2026-08-27" }, now).fresh, false);
  assert.equal(ratingStatus({ ratingsEffectiveAt: "2026-08-27" }, now).ageDays, 2);
});

test("a fresh clock carries no warning; a stale one names the date and says results are fine", () => {
  const now = new Date("2026-08-29T18:00:00Z");
  assert.equal(ratingStatus({ ratingsEffectiveAt: "2026-08-29" }, now).warning, null);
  const stale = ratingStatus({ ratingsEffectiveAt: "2026-08-20" }, now);
  assert.match(stale.warning, /20\.08\.2026/, "the date is spelled out, never just „alt“");
  assert.match(stale.warning, /Ergebnisse und die Tabelle sind aktuell/,
    "without this half the reader distrusts the table too");
  assert.doesNotMatch(stale.warning, /Pipeline|Workflow|Fehler/,
    "the app cannot observe workflow health and must not claim to");
});

test("data without the field renders nothing rather than „unbekannt“", () => {
  assert.equal(ratingStatus({}, new Date()), null);
  assert.equal(ratingStatus({ ratingsEffectiveAt: "keine Ahnung" }, new Date()), null);
  assert.equal(ratingStatus(null, new Date()), null);
});

// ---------------------------------------------------------------------------

function renderReady(meta, { isArchive = false } = {}) {
  const league = "bl1";
  const maybe = (rel) => (fs.existsSync(path.join(REPO, rel)) ? read(rel) : null);
  return renderToStaticMarkup(React.createElement(Ready, {
    route: "methodik",
    seasonId: LIVE,
    league,
    isArchive,
    data: {
      meta,
      config: read(`data/seasons/${LIVE}/config.json`),
      season: read(`data/seasons/${LIVE}/${league}/season.json`),
      outlook: maybe(`data/seasons/${LIVE}/${league}/outlook.json`),
      timeline: maybe(`data/seasons/${LIVE}/${league}/timeline-frozen.json`),
      timelineLive: null,
      prematch: maybe(`data/seasons/${LIVE}/${league}/prematch.json`),
      params: read("data/season-params.json"),
      playoff: null,
    },
    available: ["bl1", "bl2"], onLeague: () => {},
    seasons: [2015, LIVE], season: LIVE, newestSeason: LIVE, onSeason: () => {},
  }));
}

test("the header shows the rating date, and the colour is only an accent on it", () => {
  const base = baseMeta();
  const html = renderReady({ ...base, ratingsEffectiveAt: "2026-01-02" });
  const text = strip(html);
  // The DATE is in the text either way — colour is never the sole carrier
  // (§FARBEN_UNTERTITEL), so a reader who cannot see it loses nothing.
  assert.match(text, /Ratings: 02\.01\.2026/);
  assert.match(html, /rating-age is-stale/);

  const fresh = renderReady({ ...base, ratingsEffectiveAt: new Date().toISOString().slice(0, 10) });
  assert.match(fresh, /rating-age is-fresh/);
  assert.doesNotMatch(strip(fresh), /Die Prognose rechnet mit Ratings vom/, "no warning when current");
});

test("an ARCHIVE season shows no rating clock — it has no „current“ to be", () => {
  const base = baseMeta();
  const html = renderReady({ ...base, ratingsEffectiveAt: "2026-01-02" }, { isArchive: true });
  assert.doesNotMatch(html, /rating-age/);
  assert.doesNotMatch(strip(html), /Ratings: 02\.01\.2026/);
});

// ---------------------------------------------------------------------------
//  THE ELO BRIDGE (epic #83, items 3.1 and 3.2). Constructed meta/outlook, never
//  the running season: whether the bridge runs is a passing state.
// ---------------------------------------------------------------------------

const BRIDGE = {
  anchorSnapshotId: "clubelo-2026-08-31-70469cbfef058681",
  anchorEffectiveAt: "2026-08-31",
  anchorContentHash: "70469cbfef058681",
  resultsFrom: "2026-08-07",
  leagues: {
    bl1: { matches: 126, lastKickoff: "2026-12-20T16:30:00Z" },
    bl2: { matches: 144, lastKickoff: "2026-12-21T12:30:00Z" },
  },
};

test("bridge: the line names what the forecast rests on, stays orange, and keeps the half about the results", () => {
  const s = ratingStatus({ ratingsEffectiveAt: "2026-08-31", ratingsBridge: BRIDGE }, new Date("2026-12-23T10:00:00Z"));
  assert.equal(s.fresh, false, "an estimate is never shown as fresh (Brief 35 §7)");
  assert.equal(s.bridged, true);
  assert.equal(s.label, "Ratings: fortgeschrieben bis 21.12.2026", "the later of the two leagues' last booked results");
  assert.match(s.warning, /seit dem 07\.08\.2026 selbst aus den Ligaergebnissen fort/);
  assert.match(s.warning, /zuletzt 21\.12\.2026/);
  assert.match(s.warning, /geschätzten Rechenregel/);
  assert.match(s.warning, /ohne Pokal- und Europapokalspiele/);
  assert.match(s.warning, /Ergebnisse und die Tabelle sind aktuell/);
  assert.doesNotMatch(s.warning, /Pipeline|Workflow|Fehler/);
});

test("bridge without a booked match yet: no invented date", () => {
  const s = ratingStatus({ ratingsEffectiveAt: "2026-08-31", ratingsBridge: { ...BRIDGE, leagues: { bl1: { matches: 0, lastKickoff: null } } } }, new Date("2026-12-23T10:00:00Z"));
  assert.equal(s.label, "Ratings: fortgeschrieben");
  assert.doesNotMatch(s.warning, /zuletzt/);
});

test("bridge: the header carries the line, and an archive season still shows none", () => {
  const base = baseMeta();
  const html = renderReady({ ...base, ratingsEffectiveAt: "2026-08-31", ratingsBridge: BRIDGE });
  assert.match(strip(html), /Ratings: fortgeschrieben bis 21\.12\.2026/);
  assert.match(html, /rating-age is-stale/);
  assert.doesNotMatch(renderReady({ ...base, ratingsBridge: BRIDGE }, { isArchive: true }), /rating-age/);
});

function renderMethodik({ ratingsBridge, isArchive = false }) {
  const league = "bl1";
  const outlook = { ...read(`data/seasons/${LIVE}/${league}/outlook.json`) };
  delete outlook.ratingsBridge;
  if (ratingsBridge) outlook.ratingsBridge = ratingsBridge;
  return strip(renderToStaticMarkup(React.createElement(Ready, {
    route: "methodik", seasonId: LIVE, league, isArchive,
    data: {
      meta: baseMeta(),
      config: read(`data/seasons/${LIVE}/config.json`),
      season: read(`data/seasons/${LIVE}/${league}/season.json`),
      outlook,
      timeline: null, timelineLive: null,
      prematch: read(`data/seasons/${LIVE}/${league}/prematch.json`),
      params: read("data/season-params.json"),
      playoff: null,
    },
    available: ["bl1", "bl2"], onLeague: () => {},
    seasons: [2015, LIVE], season: LIVE, newestSeason: LIVE, onSeason: () => {},
  })));
}

test("Methodik step 1 explains the bridge while it runs — an estimate, league only, with the measured error", () => {
  const text = renderMethodik({ ratingsBridge: { ...BRIDGE, ...BRIDGE.leagues.bl1, leagues: undefined } });
  assert.match(text, /Zurzeit liefert clubelo keine neuen Ratings\. Die Prognose schreibt sie deshalb seit dem 07\.08\.2026 selbst aus den Ligaergebnissen fort\./);
  // The anchored wording behind „Wie gerechnet?" (rendered in the DOM by <details>).
  for (const phrase of [
    /aus clubelos früheren Daten geschätzt/,
    /Es ist nicht clubelos veröffentlichte Formel\./,
    /nach zehn Spieltagen im Mittel 5 Elo-Punkte neben clubelos Wert, ohne Fortschreibung 30/,
    /Pokal- und Europapokalspiele fehlen/,
    /Sollte clubelo wieder Ratings auf dem Stand der Ergebnisse liefern, gelten wieder diese\./,
  ]) assert.match(text, phrase);
});

test("from its second season on, both places say that the bridge crossed the summer (epic #108, 3.1)", () => {
  const carried = { through: 2026, newcomers: ["Duisburg", "Rostock"], startValue: 1429.9 };
  const now = new Date("2027-07-21T10:00:00Z");
  // Before the first match: no booked result yet, the date is that of an earlier season.
  const leagues = { bl1: { matches: 0, lastKickoff: null }, bl2: { matches: 0, lastKickoff: null } };
  const first = ratingStatus({ ratingsEffectiveAt: "2026-08-31", ratingsBridge: BRIDGE }, now).warning;
  const later = ratingStatus({ ratingsEffectiveAt: "2026-08-31", ratingsBridge: { ...BRIDGE, leagues, carried } }, now).warning;
  assert.match(later, /seit dem 07\.08\.2026 selbst aus den Ligaergebnissen fort, über den Saisonwechsel hinweg — mit/);
  const text = renderMethodik({ ratingsBridge: { ...BRIDGE, ...leagues.bl1, leagues: undefined, carried } });
  assert.match(text, /selbst aus den Ligaergebnissen fort\s*, über den Saisonwechsel hinweg\s*\./);
  assert.match(text, /13 bis 15 Elo-Punkte in der Bundesliga und 8 bis 11 in der 2\. Bundesliga\. Schlechter wurden die Vorhersagen dadurch nicht messbar\./);
  assert.match(text, /Duisburg, Rostock starten mit dem Mittelwert der Klubs, deren Plätze sie einnehmen \(1430\)/);
  const nobody = renderMethodik({ ratingsBridge: { ...BRIDGE, ...leagues.bl1, leagues: undefined, carried: { through: 2026, newcomers: [], startValue: null } } });
  assert.doesNotMatch(nobody, /Aufsteiger aus der 3\. Liga|undefined|NaN/);
  // In the anchor's own season nothing of this.
  const plain = renderMethodik({ ratingsBridge: { ...BRIDGE, ...BRIDGE.leagues.bl1, leagues: undefined } });
  for (const t of [first, plain]) assert.doesNotMatch(t, /Saisonwechsel/);
});

test("Methodik step 1 says nothing about a bridge that does not run, nor in an archive season", () => {
  assert.doesNotMatch(renderMethodik({ ratingsBridge: null }), /fortgeschrieben|Ligaergebnissen fort/);
  assert.doesNotMatch(renderMethodik({ ratingsBridge: BRIDGE, isArchive: true }), /Ligaergebnissen fort/);
});

test("ratings that lack league matches are never shown as fresh, however recent their date (#85)", () => {
  const now = new Date("2026-08-31T18:00:00Z");
  const meta = { ratingsEffectiveAt: "2026-08-31", ratingsUnbooked: { matches: 34, since: "2026-08-07" } };
  const s = ratingStatus(meta, now);
  assert.equal(ratingStatus({ ratingsEffectiveAt: "2026-08-31" }, now).fresh, true, "the date alone said fresh");
  assert.equal(s.fresh, false);
  assert.equal(s.label, "Ratings: 31.08.2026, unvollständig");
  assert.match(s.warning, /mindestens 34 Ligaspiele seit dem 07\.08\.2026 fehlen — clubelo hat sie nicht verbucht/);
  assert.match(s.warning, /Ergebnisse und die Tabelle sind aktuell/);
  // While the bridge runs, its line wins: it books those matches.
  assert.equal(ratingStatus({ ...meta, ratingsBridge: BRIDGE }, now).bridged, true);
  const html = renderReady({ ...baseMeta(), ...meta });
  assert.match(html, /rating-age is-stale/);
  assert.match(strip(html), /Ratings: 31\.08\.2026, unvollständig/);
  assert.doesNotMatch(renderReady({ ...baseMeta(), ...meta }, { isArchive: true }), /rating-age/);
});

test("bridge while clubelo publishes again but is behind: neither page says it publishes nothing (#97)", () => {
  const bridge = { ...BRIDGE, newerSnapshotAt: "2027-01-10" };
  const { warning } = ratingStatus({ ratingsEffectiveAt: "2026-08-31", ratingsBridge: bridge }, new Date("2027-01-10T10:00:00Z"));
  const text = renderMethodik({ ratingsBridge: { ...bridge, ...bridge.leagues.bl1, leagues: undefined } });
  for (const t of [warning, text]) {
    assert.match(t, /clubelo liefert wieder Ratings, sie sind aber noch nicht auf dem Stand der Ergebnisse\. Die Prognose schreibt sie/);
    assert.doesNotMatch(t, /keine neuen Ratings/);
  }
});
