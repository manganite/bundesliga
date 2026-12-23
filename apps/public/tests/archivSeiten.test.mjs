import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { harness } from "./harness/build.mjs";
import { throughMatchday } from "./harness/seasonStates.mjs";

// ============================================================================
//  V2b.1 §3/§4 — archive page behaviour and the two anchored honesty sentences.
//  A render test that the retrospective label and the in-sample note appear on
//  archive seasons (and not on the live one), the scenario clause is added, and
//  the Übersicht becomes the Saisonbilanz with the season's outcome.
// ============================================================================

const REPO = path.resolve(import.meta.dirname, "../../..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(REPO, p), "utf8"));
const strip = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const { Verlauf, Modellguete, Explainer, Uebersicht, TabelleUndPrognose, Spieltage, Szenarien, Ready } = await harness();

function ctxFor(year, league, isArchive) {
  const config = read(`data/seasons/${year}/config.json`);
  const season = read(`data/seasons/${year}/${league}/season.json`);
  const names = new Map(season.clubs.map((c) => [c.clubId, c.name]));
  const maybe = (rel) => (fs.existsSync(path.join(REPO, rel)) ? read(rel) : null);
  return {
    seasonId: year, league, leagueLabel: league === "bl1" ? "Bundesliga" : "2. Bundesliga",
    leagueConfig: config.leagues[league], config, season,
    outlook: maybe(`data/seasons/${year}/${league}/outlook.json`),
    timeline: maybe(`data/seasons/${year}/${league}/timeline-frozen.json`),
    timelineLive: null,
    prematch: maybe(`data/seasons/${year}/${league}/prematch.json`),
    params: read("data/season-params.json"),
    relegation: read("data/relegation.json"),
    playoff: null,
    clubs: names, nameOf: (id) => names.get(id) ?? id,
    matchday: 34, phase: "finished", carried: [], isArchive,
  };
}

test("§4.2: the retrospective label appears on an archive Verlauf, not on the live one", () => {
  const archive = strip(renderToStaticMarkup(React.createElement(Verlauf, { ctx: ctxFor(2015, "bl1", true) })));
  assert.match(archive, /Retrospektive Modellrechnung mit den heutigen Parametern \(Parameterversion track-c-part0-v1\) — nicht die damalige Vorhersage/);
  const live = strip(renderToStaticMarkup(React.createElement(Verlauf, { ctx: ctxFor(2015, "bl1", false) })));
  assert.doesNotMatch(live, /Retrospektive Modellrechnung/);
});

test("§4.2: a missing parameter version drops the clause, never shows the word undefined", async () => {
  const { retrospectiveLabel } = await import("../src/lib/archive.js");
  assert.match(retrospectiveLabel("track-c-part0-v1"), /\(Parameterversion track-c-part0-v1\)/);
  const noVersion = retrospectiveLabel(undefined);
  assert.doesNotMatch(noVersion, /undefined/);
  assert.match(noVersion, /heutigen Parametern — nicht die damalige Vorhersage/);
});

test("§4.1: the in-sample note follows the training window of the shipped parameters (#106)", async () => {
  // A fact about the season, not about its being over — the live flag does not matter.
  const archive = strip(renderToStaticMarkup(React.createElement(Modellguete, { ctx: ctxFor(2015, "bl1", true) })));
  assert.match(archive, /Trainingsfenster der heutigen Parameter — Rückblicke in diesem Fenster sind keine unabhängige Prüfung des Modells/);
  const { fitWindow, inSampleNote } = await import("../src/lib/archive.js");
  const params = read("data/season-params.json");
  assert.ok(fitWindow(params), "the shipped window must be readable, or the note vanishes silently");
  const withWindow = (fitSeasons) => ({ ...params, provenance: { ...params.provenance, fitSeasons } });
  const w = withWindow("2011/12–2025/26");
  assert.deepEqual([2010, 2011, 2025, 2026].map((y) => inSampleNote(w, y) !== null), [false, true, true, false]);
  // After the refit of 2027 the season 2026/27 has become training data.
  assert.match(inSampleNote(withWindow("2012/13–2026/27"), 2026), /^2012\/13–2026\/27 ist das Trainingsfenster/);
  assert.equal(inSampleNote(withWindow("2012/13–2026/27"), 2011), null);
});

test("§3: the scenario ratings-do-not-rewind clause gains the archive half-sentence", () => {
  const archive = strip(renderToStaticMarkup(React.createElement(Explainer, { isArchive: true })));
  assert.match(archive, /Ratings des aktuellen Datenstands \(hier: die Ratings vom Saisonende\)/);
  const live = strip(renderToStaticMarkup(React.createElement(Explainer, { isArchive: false })));
  assert.doesNotMatch(live, /Saisonende/);
});

test("§3: an archive Übersicht is the Saisonbilanz — outcome, relegation, the improbable moment", () => {
  const html = renderToStaticMarkup(React.createElement(Uebersicht, { ctx: ctxFor(2015, "bl1", true) }));
  const text = strip(html);
  assert.match(text, /Saisonbilanz/);
  // The real 2015/16 champion.
  assert.match(text, /FC Bayern München/);
  // The relegation outcome from G1 (2015/16 BL1/BL2: KSC beat HSV).
  assert.match(text, /Relegation Bundesliga \/ 2\. Bundesliga/);
  assert.match(text, /setzte sich gegen/);
  // The improbable-moment and biggest-surprise cards.
  assert.match(text, /Unwahrscheinlichster Moment/);
  assert.match(text, /auf den Titel — und war es am Ende/);
  assert.match(text, /Größte Überraschung/);
  assert.match(text, /Bit\./);
  // The broad „Klassenerhalt" catch-all (rank 1–15) is NOT listed as an outcome.
  assert.doesNotMatch(text, /Klassenerhalt/);
});

test("the Saisonbilanz also renders for BL2 (Aufstieg as the title target)", () => {
  const html = renderToStaticMarkup(React.createElement(Uebersicht, { ctx: ctxFor(2015, "bl2", true) }));
  const text = strip(html);
  assert.match(text, /Saisonbilanz — 2\. Bundesliga/);
  // 2015/16 BL2 champion was SC Freiburg.
  assert.match(text, /SC Freiburg/);
  assert.match(text, /auf den Aufstieg/);
  assert.doesNotMatch(text, /Klassenerhalt/);
});

test("the live Übersicht is NOT the Saisonbilanz", () => {
  const html = strip(renderToStaticMarkup(React.createElement(Uebersicht, { ctx: ctxFor(2015, "bl1", false) })));
  assert.doesNotMatch(html, /Saisonbilanz/);
});

// ---------------------------------------------------------------------------
//  2026/27 once it is over and 2027/28 is the newest season (#106): an archive
//  season whose forecasts were made before the matches.
// ---------------------------------------------------------------------------

/** 2026/27 as an archive season, with every match played — a constructed state. */
function finished2026(league = "bl1") {
  const base = ctxFor(2026, league, true);
  return {
    ...base,
    season: throughMatchday(base.season, 34),
    timelineLive: read(`data/seasons/2026/${league}/timeline-live.json`),
  };
}
const page = (Component, ctx) => strip(renderToStaticMarkup(React.createElement(Component, { ctx })));

test("an archive season with real forecasts is not called a retrospective model run", async () => {
  const { isRetrospective, DUEL_ARCHIVE_CAPTION } = await import("../src/lib/archive.js");
  const ctx = finished2026();
  assert.equal(isRetrospective(ctx), false);
  assert.equal(isRetrospective(ctxFor(2025, "bl1", true)), true);
  assert.equal(isRetrospective({ isArchive: true, prematch: null }), true, "no evidence, no claim");
  for (const Page of [Verlauf, TabelleUndPrognose, Spieltage, Szenarien]) {
    const html = page(Page, ctx);
    assert.doesNotMatch(html, /Retrospektive Modellrechnung|nicht nach damaliger Einschätzung/);
    assert.match(page(Page, ctxFor(2025, "bl1", true)), /Retrospektive Modellrechnung|nicht nach damaliger Einschätzung/);
  }
  for (const Page of [Spieltage, Szenarien]) {
    const html = page(Page, ctx);
    assert.match(html, /beide Klubs ≥ 10 % auf dasselbe Ziel, nach dem Rechnungsstand vor dem Spieltag\)/);
    // Those are the duel card's words; these lists show other percentages, and
    // on Szenarien the result may be the reader's own.
    assert.doesNotMatch(html, /die Prozente sind|Das Ergebnis ist das echte/);
  }
  assert.ok(DUEL_ARCHIVE_CAPTION.includes("nicht nach damaliger Einschätzung"));
});

test("its duels come from the curve shown during the season, not from the frozen one", async () => {
  const { duelTimeline } = await import("../src/lib/halbserie.js");
  const ctx = finished2026();
  const md = ctx.timelineLive.points.at(-1).matchday;
  assert.equal(duelTimeline(ctx).points.find((p) => p.matchday === md), ctx.timelineLive.points.at(-1));
  assert.equal(duelTimeline(ctx).points[0].matchday, 0, "with its season start (#100)");
  const past = ctxFor(2025, "bl1", true);
  assert.equal(duelTimeline(past), past.timeline);
});

test("2026/27 keeps the note about incomplete ratings as an archive season (epic #108, 3.2)", () => {
  // It hangs on data/elo-bridge.json naming that season and that content. Whoever
  // writes a new anchor into that file must find another place for this fact.
  const ctx = finished2026();
  // The window is constructed: a refit moves the shipped one (Grenze 31).
  ctx.params = { ...ctx.params, provenance: { ...ctx.params.provenance, fitSeasons: "2011/12–2025/26" } };
  const html = strip(renderToStaticMarkup(React.createElement(Ready, {
    route: "modellguete", seasonId: 2026, league: "bl1", isArchive: true,
    data: {
      ...ctx, meta: read("data/meta.json"), eloBridge: read("data/elo-bridge.json"),
    },
    available: ["bl1", "bl2"], onLeague: () => {},
    seasons: [2026, 2027], season: 2026, newestSeason: 2027, onSeason: () => {},
  })));
  assert.match(html, /rechneten auf einem Rating, dem frühere Ligaspiele fehlten \(bis zu \d+ je Klub\): clubelo hat ab dem 07\.08\.2026/);
  assert.doesNotMatch(html, /Trainingsfenster der heutigen Parameter|Retrospektive/);
});

test("a frozen curve that starts on the bridge says so, on both pages that name its start", () => {
  const ctx = finished2026();
  const carried = { ...ctx, timeline: { ...ctx.timeline, frozenEffectiveAt: "2027-05-24", frozenBridgedFrom: "2026-08-07" } };
  assert.match(page(Verlauf, carried), /Diesen Startwert hat nicht clubelo veröffentlicht: Die App hat ihn seit dem 07\.08\.2026 aus den Ligaergebnissen fortgeschrieben/);
  assert.match(page(Modellguete, carried), /Saisonstart-Stärke vom 2027-05-24, von der App aus den Ligaergebnissen fortgeschrieben\./);
  assert.doesNotMatch(page(Verlauf, ctx), /Diesen Startwert/);
  assert.doesNotMatch(page(Modellguete, ctx), /von der App aus den Ligaergebnissen fortgeschrieben/);
});
