import { useMemo } from "react";
import { Card, ProbList, Empty } from "../components/ui.jsx";
import WichtigstesSpiel from "../components/WichtigstesSpiel.jsx";
import Saisonbilanz from "../components/Saisonbilanz.jsx";
import Herbstmeister, { HerbstmeisterDetail } from "../components/Herbstmeister.jsx";
import { currentTable, targetList, tension, clinched, scoredMatches, rulesFrom } from "../lib/season.js";
import { ZONE_TOKEN, zoneColor } from "../lib/zones.js";
import { performanceVsExpectation } from "../../../../packages/engine/src/metrics.mjs";
import { percent, number, weekdayDate, signed } from "../lib/format.js";
import { playedFixtures } from "../lib/data.js";
import { herbstmeisterFact, herbstmeisterForecast } from "../lib/halbserie.js";

/**
 * Übersicht (§7):
 *   Titelrennen · Abstiegskampf · Platzierungszonen · Wichtigstes kommendes Spiel ·
 *   Überflieger & Enttäuschungen · Letzter Spieltag · Spannungsindex ·
 *   Bereits entschieden
 *
 * The last two arrived with V1.2 and the artefact schema extension they need.
 * Cards with nothing to say hide entirely — before the first matchday that is
 * most of this page, and that is the correct behaviour, not a gap to fill.
 */
export default function Uebersicht({ ctx }) {
  const { season, outlook, leagueConfig, nameOf, prematch, params, league, leagueLabel } = ctx;

  const table = useMemo(() => currentTable(season, leagueConfig), [season, leagueConfig]);
  const targets = targetList(leagueConfig);
  const byId = Object.fromEntries(targets.map((t) => [t.id, t]));

  const ranked = (targetId) => {
    if (!outlook?.probabilities?.[targetId]) return [];
    return Object.entries(outlook.probabilities[targetId])
      .map(([clubId, value]) => ({ clubId, value }))
      .sort((a, b) => b.value - a.value);
  };

  const titleTarget = byId.meister ?? byId.aufstieg;
  const dropTarget = byId.abstieg;
  // Only zones WITHOUT their own card (§UEBERSICHT_HEADER_FOOTER §2.1): the
  // title race and the drop already have Titelrennen/Abstiegskampf, so listing
  // their leaders here again would duplicate the neighbouring cards.
  const zoneCards = targets.filter(
    (t) => ZONE_TOKEN[t.id] && t.id !== titleTarget?.id && t.id !== dropTarget?.id,
  );

  // §3 — the half-season anchor rides ON the title card, never as a card of its
  // own. Which of the two states shows is decided by the DATA: once every
  // fixture up to the anchor is played the fact replaces the probability, and
  // the fact is read off the real results, not off the artefact.
  const hmFact = useMemo(() => herbstmeisterFact(season, leagueConfig), [season, leagueConfig]);
  const hmForecast = useMemo(() => herbstmeisterForecast(outlook), [outlook]);

  const titleTension = titleTarget ? tension(outlook, titleTarget) : null;
  const dropTension = dropTarget ? tension(outlook, dropTarget) : null;

  const decided = useMemo(
    () => (outlook ? clinched(season, table, leagueConfig) : []),
    [season, table, leagueConfig, outlook],
  );
  const seasonOver = ctx.phase === "finished";

  const lastMatchday = useMemo(() => {
    const played = playedFixtures(season.fixtures);
    if (!played.length) return null;
    const md = Math.max(...played.map((f) => f.matchday));
    return { matchday: md, fixtures: played.filter((f) => f.matchday === md) };
  }, [season]);

  // Über-/Unterperformance. The metric itself lives on Teams and Modellgüte;
  // this card shows only the leading names and points there (§7 placement rule).
  const performers = useMemo(() => {
    const rules = rulesFrom(leagueConfig);
    const scored = scoredMatches(season, prematch, params, league);
    const byClub = new Map();
    for (const s of scored) {
      const { homeClubId: h, awayClubId: a, gh, ga } = s.fixture;
      const push = (clubId, points, pWin, pDraw) => {
        if (!byClub.has(clubId)) byClub.set(clubId, []);
        byClub.get(clubId).push({ points, pWin, pDraw });
      };
      push(h, gh > ga ? rules.pointsForWin : gh === ga ? rules.pointsForDraw : 0, s.prediction.homeWin, s.prediction.draw);
      push(a, ga > gh ? rules.pointsForWin : gh === ga ? rules.pointsForDraw : 0, s.prediction.awayWin, s.prediction.draw);
    }
    const ranked = [...byClub.entries()]
      .map(([clubId, matches]) => ({ clubId, ...performanceVsExpectation(matches, rules) }))
      .sort((x, y) => y.perMatch - x.perMatch);
    // The two rows the card shows, built HERE. `Card`'s `when` decides whether
    // the card is rendered, but JSX children are constructed either way — so a
    // card that indexes into a possibly-empty array crashes the whole page in
    // exactly the state this release has to survive: nothing played yet.
    return ranked.length >= 2
      ? [{ role: "Überflieger", ...ranked[0] }, { role: "Enttäuschung", ...ranked[ranked.length - 1] }]
      : [];
  }, [season, prematch, params, league, leagueConfig]);

  const surprises = useMemo(() => {
    if (!lastMatchday) return [];
    const scored = scoredMatches(season, prematch, params, league);
    const ids = new Set(lastMatchday.fixtures.map((f) => f.id));
    return scored.filter((s) => ids.has(s.fixture.id)).sort((a, b) => b.surprisal - a.surprisal);
  }, [season, prematch, params, league, lastMatchday]);

  if (!outlook) {
    return (
      <Empty>
        Für diese Saison liegt noch keine Simulation vor. Die Artefakte entstehen in der
        Pipeline und werden committet — die App rechnet sie nicht selbst nach.
      </Empty>
    );
  }

  // §V2b.1 §3: for an archive season the Übersicht IS the season balance. The
  // branch is here — after every hook — so the rules of hooks hold when the
  // reader switches between a live and an archive season on the same page.
  if (ctx.isArchive) return <Saisonbilanz ctx={ctx} />;

  return (
    <>
      <h2>Übersicht — {leagueLabel}</h2>
      <p className="page-intro">
        Der Stand der Saison in Karten. Alle Wahrscheinlichkeiten stammen aus einer
        einzigen Simulation dieses Datenstands, damit keine zwei Seiten für dieselbe Zahl
        etwas Verschiedenes sagen.
      </p>

      <div className="card-columns">
        <Card
          title={titleTarget?.label === "Meister" ? "Titelrennen" : "Aufstiegsrennen"}
          when={Boolean(titleTarget) && ranked(titleTarget.id).some((e) => e.value > 0)}
          caption="Wahrscheinlichkeit, die Saison auf diesem Platz zu beenden."
          method={hmFact ? null : <HerbstmeisterDetail forecast={hmForecast} nameOf={nameOf} />}
        >
          <ProbList entries={ranked(titleTarget?.id)} nameOf={nameOf} limit={5} />
          <Herbstmeister forecast={hmForecast} fact={hmFact} nameOf={nameOf} />
        </Card>

        <WichtigstesSpiel
          outlook={outlook}
          season={season}
          leagueConfig={leagueConfig}
          nameOf={nameOf}
          limit={3}
        />

        <Card
          title="Abstiegskampf"
          when={Boolean(dropTarget) && ranked(dropTarget.id).some((e) => e.value > 0)}
          caption={`Direkter Abstieg (${dropTarget?.label}). Der Relegationsplatz wird separat ausgewiesen.`}
        >
          <ProbList entries={ranked(dropTarget?.id)} nameOf={nameOf} limit={5} />
        </Card>

        <Card
          title="Spannungsindex"
          when={Boolean(titleTension)}
          caption={`Effektive Zahl der Bewerber, exp(H). Für ${titleTarget?.label} ist der tiefste mögliche Wert 1,0 — dann ist alles entschieden.`}
          method={
            <p className="caption" style={{ marginTop: "0.5rem" }}>
              exp(H) ist die Shannon-Entropie als „Zahl gleichwertiger Bewerber" gelesen; die
              Wahrscheinlichkeiten werden vor der Entropie auf Summe 1 normalisiert.
              {dropTension
                ? ` Beim Abstieg sind es zwei Plätze: dort ist der tiefste mögliche Wert ${number(dropTension.floor, 1)} („${number(dropTension.floor, 1)} = vollständig entschieden“), nicht 1,0.`
                : ""}
            </p>
          }
        >
          <div className="table-scroll"><table className="data">
            <tbody>
              <tr>
                <th scope="row" className="left">{titleTarget?.label}</th>
                <td>{number(titleTension?.value, 1)}</td>
                <td style={{ color: "var(--text-muted)" }}>Minimum {number(titleTension?.floor, 1)}</td>
              </tr>
              {dropTension ? (
                <tr>
                  <th scope="row" className="left">effektive Zahl gefährdeter Klubs</th>
                  <td>{number(dropTension.value, 1)}</td>
                  <td style={{ color: "var(--text-muted)" }}>Minimum {number(dropTension.floor, 1)}</td>
                </tr>
              ) : null}
            </tbody>
          </table></div>
        </Card>

        <Card
          title="Platzierungszonen"
          // Four clubs under „Platz 1–4" followed by „Platz 5–6" reads like a
          // predicted table, and a club in both lists like a mistake (#53).
          subtitle="Die Chance, irgendwo in dieser Zone zu landen. Ein Klub kann in mehreren Zonen stehen."
          when={zoneCards.some((t) => ranked(t.id).some((e) => e.value > 0))}
          caption="Platzierungswahrscheinlichkeiten, keine Qualifikationen: wer tatsächlich europäisch spielt, hängt auch von Pokalsiegern ab — Daten, die diese App nicht hat."
        >
          {zoneCards.map((t) => (
            <div key={t.id} className="zone-block">
              <h4 className="zone-label"><ZoneDot targetId={t.id} /> {t.label}</h4>
              {/* As many candidates as the zone has places, at least three: a
                  four-place zone showing only three provokes „and who is 4th?".
                  Derived from the target config, so BL2 follows automatically. */}
              <ProbList entries={ranked(t.id)} nameOf={nameOf} limit={Math.max(t.places, 3)} emptyText="Noch offen." />
            </div>
          ))}
        </Card>

        <Card
          title="Überflieger & Enttäuschungen"
          when={performers.length === 2}
          caption="Punkte über bzw. unter der Erwartung aus der Prognose vor jedem Spiel, je Spiel gerechnet. Die vollständige Tabelle steht unter „Modellgüte“."
        >
          <div className="table-scroll"><table className="data">
            <tbody>
              {performers.map((r) => (
                <tr key={r.clubId}>
                  <th scope="row" className="left">{r.role}</th>
                  <td className="left">{nameOf(r.clubId)}</td>
                  <td>{signed(r.perMatch, 2)} je Spiel</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>

        <Card
          title={lastMatchday ? `Letzter Spieltag (${lastMatchday.matchday}.)` : "Letzter Spieltag"}
          when={Boolean(lastMatchday)}
          caption={
            surprises.length
              ? `Größte Überraschung: ${nameOf(surprises[0].fixture.homeClubId)} – ${nameOf(surprises[0].fixture.awayClubId)}, Überraschungswert ${number(surprises[0].surprisal, 1)} Bit.`
              : null
          }
        >
          <div className="table-scroll"><table className="data">
            <tbody>
              {lastMatchday?.fixtures.map((f) => (
                <tr key={f.id}>
                  <th scope="row" className="left" style={{ fontWeight: 400 }}>
                    {nameOf(f.homeClubId)} – {nameOf(f.awayClubId)}
                  </th>
                  <td>{f.gh}:{f.ga}</td>
                  <td style={{ color: "var(--text-muted)" }}>{weekdayDate(f.kickoff)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>

        <Card
          title="Bereits entschieden"
          when={decided.length > 0}
          caption="Nur mathematisch garantierte Aussagen, je Klub die stärkste. Bei Punktgleichheit wird der Vergleich zuungunsten des Klubs gewertet und keine Obergrenze für künftige Tore angenommen — deshalb steht „sicher“ hier etwas später, ist dafür aber wirklich sicher."
        >
          {seasonOver ? (
            <p style={{ margin: 0 }}>
              Die Saison ist gespielt — alle Plätze sind vergeben. Die Tabelle steht unter
              „Tabelle &amp; Prognose“.
            </p>
          ) : (
            <div className="table-scroll"><table className="data">
              <tbody>
                {decided.map((d) => (
                  <tr key={`${d.clubId}-${d.target.id}-${d.kind}`}>
                    <th scope="row" className="left" style={{ fontWeight: 500 }}>{nameOf(d.clubId)}</th>
                    <td className="left">
                      {d.kind === "secured"
                        ? `${d.target.label} sicher`
                        : d.viaPlayoff
                        // Not „nicht mehr möglich": the zone is gone, the season is not.
                        ? `${d.target.label} nur noch über die Relegation`
                        : `${d.target.label} nicht mehr möglich`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </Card>
      </div>
    </>
  );
}

/** A small zone-colour accent beside a label. Colour is never the only signal — the label sits right next to it. */
function ZoneDot({ targetId }) {
  const c = zoneColor(targetId);
  if (!c) return null;
  return <span className="zone-dot" style={{ background: c }} aria-hidden="true" />;
}
