# Grenzfälle — Anforderungsfall-Tabelle

**Angelegt 2026-08-05** (AUDIT_FAMILIE §4). Arbeitsweise, nicht Bestandsaufnahme:
Für jede Datums- oder Zustandsgrenze im Projekt steht hier, **welche realen Fälle
sie treffen muss** — und je Fall ein Test.

Der Anlass steht in CLAUDE.md bei den Lektionen: zweimal wurde eine Bedingung
getestet, wie sie gebaut war, statt gegen die Fälle, die sie treffen muss. Beide
Male fand es erst ein fremder Blick. Eine Bedingung zu ändern heißt ab jetzt:
zuerst die Fälle auflisten, dann den Code.

## Die Regel

1. Grenze benennen (welcher Vergleich, welche Einheit — Tage? Datum? Wahrscheinlichkeit?).
2. Fälle auflisten: **darunter, genau darauf, darüber** — und für Zeitgrenzen zusätzlich
   *was passiert, wenn sich der verglichene Wert nachträglich bewegt.*
3. Je Fall ein Test. Fehlt einer, ist die Grenze nicht abgenommen.
4. Hat die Grenze mehrere Konsumenten, wird die Gleichheitskante **an jedem** geprüft.

Schritt 2 zweite Hälfte ist die eigentliche Lehre aus der Freeze-Familie: Eine
Grenze gegen einen *gespeicherten* Wert ist eine andere Grenze als eine gegen den
*aktuellen*.

## Inventar

| # | Grenze | Ort | Fälle | Test |
|---|---|---|---|---|
| 1 | Carry-forward-Decke: 42 Tage erlaubt, 43 nicht | `carryForward.mjs` | 42 ✓, 43 ✗, Flag länger gesetzt ändert nichts | `pipeline/tests/carryForward.test.mjs` — „the 42-day ceiling refuses regardless of the flag" |
| 2 | Pre-Match-Snapshot: **strikt** vor dem Anstoßdatum | `snapshots.mjs` `findPreMatchSnapshot` | Vortag ✓, Anstoßtag ✗, keiner davor → `null` statt Ersatz | `pipeline/tests/snapshots.test.mjs` — „strictly before the kickoff date" |
| 3 | Provenienz: `observedAt < kickoff` | `snapshots.mjs` `provenanceFor` | davor → `contemporaneous`, **exakt gleich → `backfilled`**, danach → `backfilled` | `pipeline/tests/snapshots.test.mjs:162` |
| 4 | Duell-θ: beide Klubs **≥ 10 %** | `metrics.mjs` `directDuels` | beide exakt θ ✓, einer knapp darunter ✗, an **beiden** Konsumenten (`duels`, `historicalDuels`) | `apps/public/tests/grenzfaelle.test.mjs` |
| 5 | Einfrieren eines Pre-Match-Eintrags | `preMatch.mjs` | gespielt ✓, aktueller Anstoß vergangen ✓, **verlegt und ungespielt → taut auf**, Anstoß nachträglich verschoben | `pipeline/tests/preMatch.test.mjs` (Brief 30) |
| 6 | Timeline-Punkt M: alle Spiele **1–M** gespielt | `artefacts.mjs` | Spieltag unvollständig → kein Punkt, Nachholspiel fällt → Punkte holen auf, live = retro | `pipeline/tests/timelineVollstaendigkeit.test.mjs` (Brief 31) |
| 7 | Verdrängung bei **gleichem `effectiveAt`** | `snapshots.mjs` `supersedes` | späteres `observedAt` gewinnt; **`observedAt` exakt gleich → mehr Klubs gewinnt**; auch das gleich → `snapshotId`, damit die Antwort stabil ist; an **allen drei** Konsumenten (`findPreMatchSnapshot`, `findSnapshotOn`, `findSnapshotAsOf`) und in **beiden** Einfügereihenfolgen | `pipeline/tests/duennerSnapshot.test.mjs` |
| 8 | Backfill-Termine: **echt vor** heute | `update.mjs` `backfillDates` | gestern ✓, **heute ✗** (der Tagesabruf desselben Laufs deckt ihn ab), morgen ✗ | `pipeline/tests/duennerSnapshot.test.mjs` — „never covers today" |
| 9 | Backfill-Snapshot: **alle** Klubs oder keiner | `update.mjs` `backfillSnapshots` | vollständig → archiviert, 1 von 3 → gar nichts + Termin bleibt offen, 0 von 3 → dasselbe mit eigener Begründung; danach greift der Rückgriff auf den letzten **vollständigen** früheren Snapshot | `pipeline/tests/duennerSnapshot.test.mjs` |
| 10 | Was zählt als „clubelo nicht erreichbar“ | `sources/clubelo.mjs` `RatingUnavailableError` | Transportfehler ✓ und **5xx** ✓ → Rückgriff erlaubt; **4xx** ✗ (Endpunkt verschoben, Auth neu) und **Integritätsfehler** ✗ (Header, Zeilenzahl, Datumsabdeckung) → weiterhin harter Abbruch, damit Formatdrift laut bleibt | `pipeline/tests/update.test.mjs` — „a 5xx counts as unreachable, a 4xx does not“, „a response that parses wrong is never carried over“ |
| 11 | Reichweite des Rückgriffs | `carryForward.mjs` Regel 5 | Vorabend des Spieltags → getragen; **Spieltag selbst → abgelehnt**, weil ein *geplantes* Spiel in der Lücke liegt, nicht erst ein gespieltes; danach ebenfalls abgelehnt | `pipeline/tests/update.test.mjs` — „the fallback reaches only to the next kickoff“ |
| 12 | Halbserien-Grenze: Spieltage **1–17** | Saisonkonfiguration `herbstmeisterUntilMatchday`, `simulate.mjs` (Tally), `lib/halbserie.js` (Ansichten) | Spieltag 17 gehört zur **Hinrunde**, 18 zur Rückrunde; Anker **einen Spieltag zu früh → offen**, genau darauf → entschieden, danach → weiterhin entschieden; **Nachholspiel aus Spieltag 12 bei gespieltem Spieltag 25 → Hinrunde NICHT fertig** (kumulative Vollständigkeit wie Grenze 6, hier auf die Saisondatei angewandt); fehlende Konfiguration → gar kein Herbstmeister statt geratener 17 | `packages/engine/tests/herbstmeister.test.mjs`, `apps/public/tests/halbserien.test.mjs` |
| 13 | Geteilter Platz **am Anker** | `simulate.mjs`, `lib/halbserie.js` `herbstmeisterFact` | in der Hinrunde hat kein Paar zweimal gespielt, also endet die Spielordnung nach Tordifferenz und Toren und Kriterium 6 gilt nicht — zwei gleichauf stehende Klubs sind **beide** Herbstmeister; Σ P = E[Klubs auf Platz 1] ≥ 1, nie „= 1“, und `sharedProbability` steht daneben | `packages/engine/tests/herbstmeister.test.mjs`, `pipeline/tests/herbstmeisterArtefakte.test.mjs` |
| 14 | Rating-Aktualität: **frisch bis 1 Tag** | `dataState.mjs` `ratingStatus` | heute ✓ frisch, **gestern ✓ frisch** (clubelo veröffentlicht einmal täglich, ein Lauf kann vor der Datei landen — „gestern“ als veraltet zu melden hieße täglich Alarm), vorgestern ✗ veraltet mit Warnung; fehlendes Feld → **gar keine Anzeige** statt „unbekannt“; Archivsaison → nie | `apps/public/tests/ratingUhr.test.mjs` |
| 15 | Rückfall auf das Archiv: **vollständig oder gar nicht** | `snapshots.mjs` `newestCompleteSnapshot` | neuester Snapshot, der **jeden** Klub führt, gewinnt; ein neuerer unvollständiger wird übersprungen (Lehre aus dem Fünf-Klub-Snapshot, §3 des Ausfallberichts); deckt keiner alle Klubs ab → der Lauf scheitert, statt auf einem Loch zu rechnen | `pipeline/tests/update.test.mjs` — „without any complete archived snapshot“ |
| 16 | Elo-Brücke: Ablaufdatum des Schalters | `eloBridgeRun.mjs` `bridgeDecision` | Lauf **vor** dem Datum → an, **genau am Datum → an**, danach → **aus**, und die Prognose fällt aufs Archiv zurück (der Lauf scheitert nicht — sonst blieben die Ergebnisse stehen, Brief 34). **Ab der zweiten Brückensaison gibt es diesen Rückfall nicht**: das Archiv kennt die Aufsteiger nicht, der Lauf scheitert laut und schreibt nichts, auch keine Ergebnisse. Der Schalter muss also **vor** dem Ablauf verlängert sein | `pipeline/tests/update.test.mjs` — „the switch's expiry“, `pipeline/tests/saisonwechsel.test.mjs` — „the switch expires in the new season“ |
| 17 | Elo-Brücke: „Ergebnisse ab“ (`resultsFrom`) | `eloBridgeRun.mjs` `bridgeLeague` | Spiel **am** Tag → verbucht, am Vortag → nicht; ungespielt → nie; der Beleg, dass der Anker ab diesem Tag **kein** Ligaspiel enthält, wird gegen das Archiv nachgerechnet und testet sich gegen einen konstruierten Verstoß | `pipeline/tests/eloBridge.test.mjs` — „resultsFrom“, `pipeline/tests/eloBridgeConfig.test.mjs` |
| 18 | Elo-Brücke: Anker über den **Inhalt**, nicht das Datum | `eloBridgeRun.mjs` `bridgeDecision`, `update.mjs` | gleicher Inhalts-Hash unter **neuerem Datum → Brücke bleibt an** (#85: ein neues Datum ist kein neues Rating); anderer Inhalt → Grenze 25; Anker-Inhalt nicht im Archiv → aus, byte-gleich wie ohne Brücke; Anker in einer **späteren** Saison → harter Abbruch, in einer früheren → Grenze 28 | `pipeline/tests/update.test.mjs` — „the same content under a newer date“, „an anchor whose content is not archived“ |
| 19 | Pre-Match auf der Brücke: **nur vor Anstoß** | `preMatch.mjs` `buildPreMatchDataset` | offen → `bridged` mit dem Wert der Prognose; **angestoßen oder gespielt → nie aus der Brücke gebaut** (gewöhnlicher Pfad, oder eingefroren); neues Ergebnis → nur die Einträge der beiden Klubs bewegen sich; Brücke weg → offene Einträge zurück aufs Archiv, eingefrorene `bridged`-Einträge bleiben | `pipeline/tests/preMatch.test.mjs` — „bridge: …“, `pipeline/tests/update.test.mjs` — „open fixtures get bridged pre-match entries“ |
| 20 | Brücke und **Nachholspiel** | `eloBridge.mjs` `compareMatches` | ein verlegtes Spiel aus Spieltag 2, gespielt nach Spieltag 5, wird **zu seinem Anstoß** verbucht, nicht an seinem Spieltag; maßgeblich ist die Reihenfolge je Klub | `pipeline/tests/eloBridge.test.mjs` — „a postponed match“ |
| 21 | Statuszeile und Methodik **mit Brücke** | `dataState.mjs` `ratingStatus`, `Methodik.jsx` `StepStaerke` | `ratingsBridge` vorhanden → „fortgeschrieben bis“ das spätere der beiden letzten verbuchten Spiele, **immer orange** (eine Schätzung ist nie „frisch“, auch am Tag nach einem Spiel), Satz über aktuelle Ergebnisse bleibt; noch kein verbuchtes Spiel → kein erfundenes Datum; ohne `ratingsBridge` → Grenze 14 unverändert; Archivsaison → nichts; **ab der zweiten Brückensaison** (`carried`) → „über den Saisonwechsel hinweg“ und die Herkunft des Startwerts der Aufsteiger, ohne Aufsteiger entfällt dieser Satz | `apps/public/tests/ratingUhr.test.mjs` — „bridge: …“, „Methodik step 1 …“ |
| 22 | Modellgüte: Rating **ohne frühere Ligaspiele** | `modelQuality.mjs` `missingLeagueMatches` | auf dem in `elo-bridge.json` benannten Inhalt: **erstes Saisonspiel eines Klubs → 0** (es fehlte nichts), jedes spätere → die Ligaspiele seit `resultsFrom` vor dem Anstoß, das größere der beiden Klubs; Spiel am Vortag von `resultsFrom` → zählt nicht; ungespielt → zählt nie; anderer Inhalt, `bridged` oder keine Konfiguration → 0, nichts wird behauptet. **Keine Kalenderschwelle**: im Normalbetrieb bleibt clubelos Inhalt in Länderspiel- und Winterpausen 11–18 Tage gleich, ohne dass etwas fehlt | `packages/engine/tests/modelQuality.test.mjs`, `apps/public/tests/modellguete.test.mjs` — „Modellgüte names the matches …“ |
| 23 | Ligaspiel **nicht verbucht**: Karenz und Schwelle | `ratingStall.mjs` `unbookedLeagueMatches`, `isStalled` | Spiel am Tag der Datei oder am Vortag → zählt nicht (wie spät clubelo wirklich veröffentlicht, ist nicht gemessen), **genau zwei Tage davor → zählt**; beide Klubs bewegt → verbucht, einer unverändert → nicht verbucht, Rundungsrest unter 0,001 ist keine Bewegung; **ein Spiel → kein Alarm** (2025/26: 1 von 598, Zufall), zwei → Alarm; Pause ohne Spiele → nie, egal wie lang; kein Rating von vor dem Spiel → nichts behauptet | `pipeline/tests/ratingStall.test.mjs` |
| 24 | Stillstands-Gate des Ratings-Laufs (#85) | `ratingStall.mjs` `standstillProblem`, `ratingsCli.mjs` | Inhalt gleich dem neuesten Archivstand **und** mindestens zwei fehlende Ligaspiele → rot, nichts archiviert; irgendein Wert bewegt → archiviert, das Fehlende sagt die Statuszeile; Statuszeile mit fehlenden Spielen → **nie grün**, auch am Tag der Datei; mit Brücke → deren Zeile gilt | `pipeline/tests/ratingStall.test.mjs`, `pipeline/tests/update.test.mjs` — „#85“, `apps/public/tests/ratingUhr.test.mjs` |
| 25 | Elo-Brücke: **Ende bei Rückkehr** von clubelo (#97) | `eloBridgeRun.mjs` `caughtUp`, `clubeloReturn` | ein bewegter Wert → an; **alle Klubs bewegt, aber Herbststand → an**; ohne Nachholen weitergemacht → an; vollständig in **beiden** Ligen → aus, und zwar endgültig, auch wenn danach ein schlechterer Stand kommt; Ligaspiel am Vortag → nicht gefragt; nachgeholter Tag → zählt nicht. Schwellen 12 (BL1) und 7 (BL2): jeder vollständige Stand aus 14 Saisons darunter. **Ab dem zweiten Brückenjahr 14 und 11** (`returnLimits`): Jahr 1 → die alten, Jahr 2 und später → die neuen; ein Stand aus der Vorsaison besteht am Saisonstart nie | `pipeline/tests/eloBridgeRueckkehr.test.mjs`, `pipeline/tests/update.test.mjs` — „#97“ |
| 26 | Live-Kurve **auf der Brücke** (#86) | `artefacts.mjs` `buildLiveTimeline` (`bridgedOn`), `update.mjs` | Punkt M sieht Ergebnisse bis zum letzten Spiel aus 1–M, Stichtag der Tag danach; ungebrückter Punkt → **einmal** ersetzt; gebrückter → nie wieder gerechnet, auch nicht, wenn die Brücke endet; Tag **ab** der Rückkehr von clubelo → Archiv, davor → Brücke; ohne Schalter → Grenze 6 unverändert | `pipeline/tests/timelines.test.mjs` — „bridge: …“, `pipeline/tests/update.test.mjs` — „#86“ |
| 27 | Live-Kurve: der Stand **vor** Spieltag 1 (#100) | `halbserie.js` `withSeasonStart` | Live-Kurve ab Spieltag 1 → Punkt 0 der eingefrorenen vorangestellt; hat sie einen eigenen → unverändert; eingefrorene Kurve degradiert (beginnt nach dem Saisonstart) → **kein** Startpunkt statt eines falschen; an allen drei Verbrauchern (Halbzeitbilanz, Drei-Anker-Vergleich, gespielte Duelle) | `apps/public/tests/halbserien.test.mjs` — „#100“-Abschnitt |
| 28 | Die Brücke **über die Saisongrenze** (Epic #108) | `eloBridgeSeason.mjs` `seasonBase`, `seasonCarry.mjs` | Saison des Ankers → Start auf dem Anker, byte-gleich wie zuvor; Folgesaison → alle Saisons dazwischen zu Ende gespielt und übertragen; **alte Saison unvollständig → Abbruch mit Handlungsanweisung** (nach dem Umschalten holt kein geplanter Lauf sie mehr); Saison dazwischen fehlt → Abbruch; Neuling → Mittel der Absteiger, zählt 0 verbuchte Spiele; Absteiger, der zurückkommt → wieder Neuling; der Anker muss die Klubs **seiner** Saison abdecken, nicht die der neuen; Tagesstand ohne Neulinge → kein Kandidat für die Rückkehr von clubelo in der **neuen** Saison; war clubelo schon **während der alten** vollständig zurück → die Brücke bleibt aus, auch bei gesetztem Schalter, und der Lauf scheitert laut, bis der nächste Ratings-Lauf die Aufsteiger archiviert | `pipeline/tests/saisonwechsel.test.mjs`, `pipeline/tests/seasonCarry.test.mjs` |
| 30 | Richtungs-Gate **bei laufender Brücke** | `update.mjs` (4) | verglichen werden nur archivierte clubelo-Stände; der Startwert der Brücke ist keiner. clubelo liefert wieder, ist aber nicht vollständig, und der Ergebnislauf kommt nach einem Spieltag vor dem Ratings-Lauf → die Ergebnisse gehen durch (vorher: „Sieger gefallen“, Abbruch), in der Saison des Ankers wie danach | `pipeline/tests/saisonwechsel.test.mjs` — „the direction gate …“ |
| 31 | Welche Saison welchen **Ehrlichkeitshinweis** trägt (#106) | `lib/archive.js` `inSampleNote`, `isRetrospective`, `halbserie.js` `duelTimeline` | Trainingsfenster aus `season-params.json`: erstes und letztes Jahr → Hinweis, eins davor und eins danach → keiner, nach dem Refit wandert er mit; „retrospektiv“ nur, wenn die Saison vorbei ist **und** jeder Pre-Match-Eintrag `backfilled` ist (keine Einträge → retrospektiv); 2026/27 als Archivsaison → keiner der beiden Hinweise, Duelle aus der Live-Kurve | `apps/public/tests/archivSeiten.test.mjs` |
| 29 | Eingefrorene Kurve **ohne archivierten Saisonstart** (Epic #108) | `update.mjs` (6b) | Saison des Ankers → Archiv, wie bisher; Folgesaison → der übertragene Stand, mit `frozenBridgedFrom` und dem Tag nach dem letzten Spiel der alten Saison; Spieltag 0 ist vor dem ersten Spiel da; **clubelo kehrt mitten in der Saison zurück → der Start bleibt**, sonst lägen Punkte auf verschiedenen Grundlagen; Ergebnis der alten Saison nachträglich korrigiert → neuer Start, alte Punkte verworfen; Kurve begann auf dem **Archiv** und die Brücke kommt später dazu → ebenso | `pipeline/tests/saisonwechsel.test.mjs` — „the frozen curve …“, „a result of the old season corrected …“, „a curve that began on the archive …“ |

Nummern 1–3 waren beim Anlegen der Tabelle **bereits abgedeckt** — geprüft, nicht
nachgetragen. Nummer 4 fehlte die Gleichheitskante; sie ist ergänzt. 5 und 6 sind
die beiden Grenzen, die die Freeze-Familie hervorgebracht hat. 7–9 kommen aus dem
Fund vom 2026-08-11 (`pipeline-ausfallverhalten.md` §3); bei 7 ist die
Gleichheitskante die eigentliche Grenze — sie war vorher gar keine Regel, sondern
fiel auf die Einfügereihenfolge durch. 10 und 11 kommen aus dem clubelo-Ausfall
ab 2026-08-20. Bei 11 ist die Grenze das **geplante** Spiel, nicht das gespielte —
und genau deshalb reicht der Rückgriff bis an den Spieltag heran, aber nicht
hinein. 12 und 13 kommen aus dem Halbserien-Paket: bei 12 ist die eigentliche
Grenze nicht die Zahl 17, sondern die **Vollständigkeit** — ein Nachholspiel aus
dem Dezember hält die Hinrunde im Februar offen, und wer auf „aktueller Spieltag
> 17“ prüft, liegt in genau diesem Fall falsch. 13 ist keine Datumsgrenze,
sondern eine Regelgrenze, und sie ist die Stelle, an der es am meisten juckt,
einen Sieger zu erfinden. 14 und 15 kommen aus der Entkopplung von
Ergebnissen und Ratings: bei 14 ist die Grenze bewusst **weich** (ein Tag), weil
eine tagesgenaue Quelle sonst täglich Alarm auslöst; bei 15 ist die Grenze nicht
das Alter, sondern die **Vollständigkeit** — ein alter vollständiger Snapshot ist
eine vertretbare Grundlage, ein frischer unvollständiger nicht.

## Untersucht und unauffällig (2026-08-05)

Der Sweep der Freeze-Familie hat diese Stellen geprüft und **keinen** Fund ergeben;
sie stehen hier, damit die nächste Runde nicht dieselbe Arbeit bezahlt:

- **Rating-Rekonstruktion** (`reconstruct.mjs`) — Nachholspiel-Test existiert.
- **`remainingFixtures`** — ergebnis-, nicht zeitbasiert; eine Verlegung ändert nichts.
- **Snapshot-Archiv** — append-only by design, kein Zustand, der veralten könnte.
- **Provenienz-Klassifikation** — rechnet seit dem Freeze-Fix stets mit dem
  aktuellen Anstoß.
- **App B** — kein Anstoß- oder Datumsbezug.
