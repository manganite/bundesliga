import { useMemo, useState } from "react";
import { Card, Empty, ExpertToggle } from "../components/ui.jsx";
import Chart from "../components/Chart.jsx";
import DirekteDuelle from "../components/DirekteDuelle.jsx";
import LeagueTable from "../components/LeagueTable.jsx";
import Tabs from "../components/Tabs.jsx";
import { currentTable, orderWithinSharedRanks, scheduleStrength, pendingDuels, playedDuels, rulesFrom, targetList } from "../lib/season.js";
import Relegation from "../components/Relegation.jsx";
import { percent, integer, signedInt, rating } from "../lib/format.js";
import { remainingFixtures } from "../lib/data.js";
import { HALVES, halfBoundary, halfSeasonTable, bridgedFrom, withSeasonStart } from "../lib/halbserie.js";
import { effectiveParams } from "../../../../packages/engine/src/model.mjs";

const HEAT_STEPS = ["--heat-0", "--heat-1", "--heat-2", "--heat-3", "--heat-4", "--heat-5"];

function heatColour(p) {
  if (p <= 0) return `var(${HEAT_STEPS[0]})`;
  // Perceptual steps: most cells of an 18×18 placement matrix are tiny, so a
  // linear scale would render the whole grid as one flat colour.
  const idx = p >= 0.5 ? 5 : p >= 0.25 ? 4 : p >= 0.1 ? 3 : p >= 0.03 ? 2 : 1;
  return `var(${HEAT_STEPS[idx]})`;
}

export default function TabelleUndPrognose({ ctx }) {
  const { season, outlook, leagueConfig, nameOf, carried = [], league, leagueLabel, playoff, params } = ctx;
  const carriedByClub = new Map(carried.map((c) => [c.clubId, c]));
  const [expert, setExpert] = useState(false);

  const ranked = useMemo(() => currentTable(season, leagueConfig), [season, leagueConfig]);
  // Presentation order only, and only inside a block the table itself declares
  // indistinguishable. Before the first matchday that is the whole table.
  const table = useMemo(
    () => orderWithinSharedRanks(ranked, outlook?.points),
    [ranked, outlook],
  );
  const reordered = useMemo(
    () => table.some((r, i) => r.clubId !== ranked[i].clubId),
    [table, ranked],
  );
  const rules = rulesFrom(leagueConfig);
  const remaining = remainingFixtures(season.fixtures);
  // Zones present in this league's targets, in config order — for the stripe
  // and the legend under the projected table (§FARBEN_UNTERTITEL §2.3).
  const zoneTargets = targetList(leagueConfig);

  // The ratings the canonical artefact was computed from. Taking them from the
  // artefact rather than deriving them separately is what keeps this figure and
  // the simulation talking about the same strengths.
  const strength = useMemo(
    () => (outlook?.ratings ? scheduleStrength(season, outlook.ratings) : new Map()),
    [season, outlook],
  );

  // Restprogramm-Schwere as PRESENTATION derived from the engine's means:
  //   - the deviation from the league mean opponent rating, so 10–30-point gaps
  //     around ~1670 become legible (+12 = a harder run than average);
  //   - sorted by that severity, not alphabetically;
  //   - and HIDDEN until it carries schedule information. Before the first match
  //     every club still has its full double round, so home and away remaining
  //     counts are equal for all — the only differences left are the arithmetic
  //     of self-exclusion, not the fixture list. The card appears with the first
  //     played match (§7: nothing to say → say nothing).
  // The home advantage in Elo points, league-effective and rounded — it makes
  // the Restprogramm caption concrete and follows the annual refit automatically,
  // never hard-coded (§UEBERSICHT_HEADER_FOOTER §1).
  const homeAdv = params?.params ? Math.round(effectiveParams(params.params, { league }).HOME_ADV) : null;

  const scheduleRows = useMemo(() => {
    const rows = [...strength.entries()].map(([clubId, s]) => ({ clubId, ...s }));
    if (!rows.length) return { rows: [], informative: false };
    const informative = rows.some((r) => r.counts.home !== r.counts.away);
    const leagueMean = rows.reduce((acc, r) => acc + (r.overall ?? 0), 0) / rows.length;
    const withDeviation = rows
      .map((r) => ({ ...r, deviation: r.overall != null ? r.overall - leagueMean : null }))
      .sort((a, b) => (b.overall ?? 0) - (a.overall ?? 0));
    return { rows: withDeviation, informative };
  }, [strength]);

  // The card shows two worlds (§DUELLE_ERGEBNISSE): „Anstehend" from the outlook
  // (remaining), „Gespielt" derived per matchday from the timeline (archive:
  // frozen; live: the live one) with real results joined on.
  const pending = useMemo(() => pendingDuels(ctx), [ctx]);
  const played = useMemo(
    () => playedDuels(season, ctx.isArchive ? ctx.timeline : withSeasonStart(ctx.timelineLive, ctx.timeline), leagueConfig),
    [season, ctx.isArchive, ctx.timeline, ctx.timelineLive, leagueConfig],
  );

  // §2: Gesamt / Hinrunde / Rückrunde over the REAL table. The projected end
  // table stays „Gesamt" — a projected half-season table would be a second
  // tally, not a filtered view of this one, and the brief keeps it out on
  // purpose. The half views therefore drop the forecast columns entirely rather
  // than pairing half-season results with full-season expectations, which is
  // the reading that would quietly mislead.
  //
  // Zones go with them: a Hinrunde table has no relegation place, and a stripe
  // would assert one.
  //
  // The switch appears only once BOTH halves have played matches — the same rule
  // the preset areas follow (§ARCHIV_DUELLE): an area that would match nothing
  // is not offered. Here it is sharper than „not empty": while only the first
  // half has been played, „Gesamt" IS the Hinrunde, and offering both would put
  // two identical tables behind two different labels. The switch therefore
  // arrives with the first Rückrunde result, and before that the card is exactly
  // what it was.
  const boundary = halfBoundary(leagueConfig);
  const halves = useMemo(() => {
    if (!boundary) return null;
    const playedIn = (id) => season.fixtures.some(
      (f) => f.gh !== undefined && (id === "hin" ? f.matchday <= boundary : f.matchday > boundary),
    );
    if (!playedIn("hin") || !playedIn("rueck")) return null;
    return HALVES.map(({ id, label }) => ({
      id,
      label,
      // The explanatory line belongs to the PANEL, not to the card: a card-level
      // caption promising „erwartete Punkte und der 10–90-Bereich" would stand
      // over a half-season table that has neither column.
      content: id === "gesamt"
        ? (
          <>
            <LeagueTable
              table={table}
              nameOf={nameOf}
              zoneTargets={zoneTargets}
              points={outlook?.points}
              carriedByClub={carriedByClub}
            />
            <p className="caption">
              Erwartete Punkte und der Bereich, in dem 80 % der simulierten Saisons enden
              (10.–90. Perzentil).
            </p>
          </>
        )
        : (
          <>
            <LeagueTable
              table={halfSeasonTable(season, leagueConfig, id)}
              nameOf={nameOf}
              zoneTargets={[]}
              legend={false}
            />
            <p className="caption">
              Nur die echten Ergebnisse {id === "hin" ? `der Spieltage 1–${boundary}` : `ab dem ${boundary + 1}. Spieltag`}
              {" "}— ohne Prognose und ohne Tabellenzonen.
            </p>
          </>
        ),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundary, table, season, leagueConfig, outlook, nameOf, zoneTargets, carriedByClub]);

  const anyShared = table.some((r) => r.sharedRank);
  const sharedNote = anyShared
    ? "Klubs auf einem geteilten Tabellenplatz sind nach der Spielordnung nicht getrennt: vor absolviertem "
      + "Hin- und Rückspiel entscheiden nur Tordifferenz und Tore, und was danach gleich bleibt, teilt sich "
      + "den Platz."
      + (reordered
        ? " Innerhalb eines geteilten Platzes stehen die Klubs hier nach erwarteten Punkten — das ist die "
          + "Reihenfolge der Prognose, nicht die der Tabelle."
        : "")
    : "";

  return (
    <>
      <h2>Tabelle &amp; Prognose — {leagueLabel}</h2>
      <p className="page-intro">
        Links der Stand, rechts das simulierte Saisonende. Die Prognose stammt aus derselben
        Simulation wie jede andere Seite.
      </p>

      <div className="stack">
        <Card
          title="Tabelle und erwartetes Saisonende"
          caption={
            carried.length
              ? `Klubs mit ⚑ rechnen mit einem älteren Rating, weil clubelo sie derzeit nicht fortführt. ${sharedNote}`
              : anyShared
              ? sharedNote
              // With the switch present the forecast sentence lives in the
              // „Gesamt" panel, where the columns it describes actually are.
              : halves
              ? ""
              : "Erwartete Punkte und der Bereich, in dem 80 % der simulierten Saisons enden (10.–90. Perzentil)."
          }
          method={halves ? (
            <p className="caption" style={{ marginTop: "0.5rem" }}>
              Hinrunde sind die Spieltage 1–{boundary}, Rückrunde alles danach — dieselbe
              Spielordnung, nur über einen Ausschnitt der echten Ergebnisse. Die Prognose bleibt
              bei „Gesamt“: eine projizierte Halbserien-Tabelle wäre eine eigene Rechnung, keine
              gefilterte Ansicht dieser, und steht deshalb nicht daneben. Tabellenzonen zeigt nur
              die Gesamttabelle — eine Hinrunde kennt keinen Absteiger.
            </p>
          ) : null}
        >
          {halves ? (
            <Tabs
              tabs={halves}
              defaultId="gesamt"
              idPrefix="halbserie"
              ariaLabel="Zeitraum der Tabelle"
            />
          ) : (
            <LeagueTable
              table={table}
              nameOf={nameOf}
              zoneTargets={zoneTargets}
              points={outlook?.points}
              carriedByClub={carriedByClub}
            />
          )}
        </Card>

        {/* The placement heatmap degenerates to a diagonal once the season is
            over — every club sits on one position with certainty. §7/§V2b.1 §3:
            nothing to say, so it hides. */}
        {outlook && outlook.remainingCount !== 0 ? <Heatmap outlook={outlook} table={table} nameOf={nameOf} /> : null}

        <Relegation playoff={playoff} league={league} nameOf={nameOf} />

        <DirekteDuelle pending={pending} played={played} leagueConfig={leagueConfig} nameOf={nameOf} isArchive={ctx.isArchive} bridged={Boolean(bridgedFrom(ctx.timelineLive))} />

        <Card
          title="Restprogramm-Schwere"
          when={remaining.length > 0 && scheduleRows.informative}
          caption="Mittleres Gegner-Rating der verbleibenden Spiele, als Abweichung vom Durchschnitt: positiv = schwereres Restprogramm."
          method={
            <p className="caption" style={{ marginTop: "0.5rem" }}>
              Heim und auswärts getrennt, weil dasselbe Gegner-Rating auswärts um rund {homeAdv}{" "}
              Elo-Punkte schwerer wiegt. Der Sortierschlüssel ist das mittlere Gegner-Rating über
              alle verbleibenden Spiele; die Abweichung ist die Differenz zum Ligamittel dieser Werte.
            </p>
          }
        >
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col" className="left">Klub</th>
                  <th scope="col">Abweichung</th>
                  <th scope="col">Heim</th>
                  <th scope="col">Auswärts</th>
                  <th scope="col">Spiele</th>
                </tr>
              </thead>
              <tbody>
                {scheduleRows.rows.map((r) => (
                  <tr key={r.clubId}>
                    <th scope="row" className="left" style={{ fontWeight: 400 }}>{nameOf(r.clubId)}</th>
                    <td>{signedInt(r.deviation == null ? null : Math.round(r.deviation))}</td>
                    <td>{rating(r.home)}</td>
                    <td>{rating(r.away)}</td>
                    <td>{r.counts.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {remaining.length === 0 ? (
          <Card title="Restprogramm-Schwere">
            <Empty>
              Die Saison ist gespielt — es steht kein Restprogramm mehr aus.
            </Empty>
          </Card>
        ) : null}
      </div>

      <div className="controls">
        <ExpertToggle expert={expert} onChange={setExpert} />
      </div>
      {expert ? (
        <Card title="Simulationsdetails">
          <table className="data">
            <tbody>
              <tr><th scope="row" className="left">Läufe</th><td>{integer(outlook?.runs)}</td></tr>
              <tr><th scope="row" className="left">Batches für SE(Δ)</th><td>{integer(outlook?.batches)}</td></tr>
              <tr><th scope="row" className="left">Engine-Version</th><td>{outlook?.engineVersion}</td></tr>
              <tr><th scope="row" className="left">Simulationsprotokoll</th><td>{outlook?.simulationProtocolVersion}</td></tr>
              <tr><th scope="row" className="left">Punkte je Sieg</th><td>{rules.pointsForWin}</td></tr>
              <tr>
                <th scope="row" className="left">Tiebreak-Reihenfolge</th>
                <td className="left">{(rules.criteria ?? []).join(" → ")}</td>
              </tr>
            </tbody>
          </table>
        </Card>
      ) : null}
    </>
  );
}

/** The 18×18 placement heatmap. */
function Heatmap({ outlook, table, nameOf }) {
  const clubs = table.map((r) => r.clubId);
  const n = clubs.length;
  const cell = 26;
  const labelW = 132;
  const headerH = 26;
  const width = labelW + n * cell + 8;
  const height = headerH + n * cell + 8;

  const rows = clubs.map((clubId) => [
    nameOf(clubId),
    ...(outlook.positionDistribution[clubId] ?? []).map((p) => percent(p, 1)),
  ]);

  return (
    <Card title="Platzierungs-Heatmap">
      <div className="table-scroll">
        <Chart
          title="Platzierungswahrscheinlichkeiten je Klub"
          ariaLabel={
            `Matrix mit ${n} Klubs und ${n} Plätzen. Je dunkler eine Zelle, desto wahrscheinlicher `
            + "beendet der Klub die Saison auf diesem Platz. Die vollständigen Zahlen stehen in der Tabelle darunter."
          }
          width={width}
          height={height}
          caption="Jede Zeile ist ein Klub, jede Spalte ein Tabellenplatz. Die Zeilen summieren sich auf 100 %."
          table={{
            columns: ["Klub", ...Array.from({ length: n }, (_, i) => `Platz ${i + 1}`)],
            rows,
          }}
        >
          {clubs.map((clubId, r) => (
            <text
              key={`l-${clubId}`}
              x={labelW - 6}
              y={headerH + r * cell + cell * 0.68}
              textAnchor="end"
              className="axis-label"
            >
              {nameOf(clubId).length > 18 ? `${nameOf(clubId).slice(0, 17)}…` : nameOf(clubId)}
            </text>
          ))}
          {Array.from({ length: n }, (_, c) => (
            <text
              key={`h-${c}`}
              x={labelW + c * cell + cell / 2}
              y={headerH - 8}
              textAnchor="middle"
              className="axis-label"
            >
              {c + 1}
            </text>
          ))}
          {clubs.map((clubId, r) => (
            (outlook.positionDistribution[clubId] ?? []).map((p, c) => (
              <rect
                key={`${clubId}-${c}`}
                x={labelW + c * cell}
                y={headerH + r * cell}
                width={cell - 1.5}
                height={cell - 1.5}
                rx="2"
                fill={heatColour(p)}
              />
            ))
          ))}
        </Chart>
      </div>
      <div className="legend">
        <span><i style={{ background: "var(--heat-1)" }} /> unter 3 %</span>
        <span><i style={{ background: "var(--heat-2)" }} /> 3–10 %</span>
        <span><i style={{ background: "var(--heat-3)" }} /> 10–25 %</span>
        <span><i style={{ background: "var(--heat-4)" }} /> 25–50 %</span>
        <span><i style={{ background: "var(--heat-5)" }} /> über 50 %</span>
      </div>
    </Card>
  );
}
