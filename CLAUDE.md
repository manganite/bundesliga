# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Sprache: Oberfläche und Projektdokumentation deutsch, Code und Codekommentare englisch.

## Befehle

```bash
npm test                       # alle Tests (engine, pipeline, kicktipp), offline
npm run test:engine            # nur die Engine
node --test packages/engine/tests/ranking.test.mjs          # eine Testdatei
node --test --test-name-pattern="floor" "packages/engine/tests/**/*.test.mjs"   # ein Test

npm run pipeline               # Pipeline-Lauf gegen die Live-Quellen
npm run gate:clubelo           # §11-Abdeckungsprüfung (clubelo)
npm run dev   --workspace @bundesliga/app        # App A lokal
npm run build --workspace @bundesliga/app        # App A bauen
npm run build:kicktipp                           # App B -> apps/kicktipp/dist/kicktipp.html
```

Die Testpfade brauchen Glob-Anführungszeichen; `node --test <verzeichnis>` scheitert.
Es gibt keinen Linter und keinen Build-Schritt für Engine oder Pipeline — beides ist
reines ESM ohne Transpilation.

Eine abgeschlossene Saison lässt sich vollständig neu aufbauen (V2-Vorarbeit, und der
einzige Weg, die Pipeline zu üben, solange die laufende Saison keine Ratings hat):

```bash
node pipeline/src/cli.mjs --data-dir data --season 2025 --as-of 2026-06-01
```

Der geplante Workflow übergibt diese Flags **nie**; die automatische Saisonerkennung
bleibt der einzige Produktionspfad.

Nach jeder Änderung an den Zufallsströmen prüfen, ob der Unterschied nur Streuung ist:

```bash
node pipeline/src/compareArtefacts.mjs <alteSeasonsDir> <neueSeasonsDir>
```

## Arbeitsweise: Issues und Epics (seit 2026-12-23)

Offene Arbeit, Ideen, Fragen und Befunde leben als **GitHub-Issues**; Gründe und
Verlauf einer Entscheidung stehen im Issue oder im PR, nicht in einem eigenen
Dokument. Das Vorbild ist `manganite/symcrys_rust`.

- **Größere Arbeit folgt einem Plan: einem Epic-Issue** (Label `epic`) mit Phasen,
  je Phase Punkte mit Abnahmekriterien. Das Epic tritt an die Stelle eines neuen
  Briefs. Die Briefe 1–35 unten bleiben als eingefrorenes Protokoll stehen; die
  Kette endet bei 35. Wo ein Epic einem Brief widerspricht, gilt das Epic, und es
  sagt den Widerspruch ausdrücklich.
- **Ein PR, ein Punkt.** Der PR nennt seinen Punkt des Epics (oder sein Issue) und
  dessen Kriterien und weitet den Umfang nicht. Eine Detailfrage, die Plan und
  Regeln beantworten, wird darin entschieden; eine, die sie nicht beantworten, wird
  ein eigenes Issue mit Verweis aufs Epic und wird **nicht nebenbei gelöst**.
  Arbeit außerhalb eines Plans ist ein PR zu einem Issue (`Closes #n`).
- **Eine Frage, die den Plan, eine Regel oder die Spezifikation ändern würde, hält
  den Punkt an.** Sie geht mit Optionen und Empfehlung an den Maintainer; Punkte,
  die nicht davon abhängen, laufen weiter. Die Antwort steht danach im Epic, und
  als Regel in dieser Datei, wo sie eine wird. Die Diskussion bleibt im Issue.
- **Ein Issue sagt im Titel, was ist oder was fehlt** — keine Kategorie, kein
  „Idee:". Der Text: der Befund mit Beleg, der Bezug (Brief, Regel, Verifikation),
  ein Vorschlag, was mit dem Maintainer zu klären ist, und wo es gefunden wurde.
- **Zurückgestellt heißt: ein offenes Issue mit seiner Auslösebedingung**, nicht
  ein Satz in einem Dokument, den niemand wieder liest.
- **`betrieb`-Issues sind etwas anderes:** die Zustandsmerker der Workflows. Sie
  werden vom Melder geöffnet und geschlossen, nie von Hand.

| Was | Wo |
|---|---|
| Spezifikation bis einschließlich Brief 35 | `docs/briefs/` (eingefroren) |
| Plan einer größeren Arbeit, ihre Phasen und Entscheidungen | ihr Epic-Issue |
| Offene Arbeit, Ideen, Fragen, Zurückgestelltes | Issues |
| Gründe und Verlauf von Entscheidungen | Issues und PRs |
| Verifizierte Befunde mit Quelle und Datum | `docs/verification/` |
| Regeln und Fallen, die bleiben; der Projektzustand | diese Datei |
| Der Zustand eines Workflows | sein `betrieb`-Issue |

## Der Brief ist die Spezifikation — aber verifizierte Primärquellen schlagen ihn

Die Vorgaben bis 2026-12-23 liegen in [docs/briefs/](docs/briefs/), mit einem
Index, der die Reihenfolge erklärt — aus den Dateinamen ist sie nicht ablesbar.
Seitdem kommen Pläne als Epic-Issues (oben). **Die jeweils spätere schlägt die
frühere:**

1. `BUNDESLIGA_APPS_BRIEF_V5.6_FINAL.md` — die Grundvorgabe.
2. `V5.7_ERRATUM_AND_V1_FIXES.md` — korrigiert §6 gegen die Spielordnung, ordnet die
   Engine-Korrekturen an (Protokoll 2) und trennt README von Entwicklerdoku.
3. `V5.7_ADDENDUM_CLUBELO.md` — der begrenzte Rating-Übertrag als befristeter Schalter
   und die Datumsprüfung der Tages-CSV.
4. `FIT_EXTRACTION_BRIEF.md` — die Fitprozedur zieht nach `packages/fit`; das
   Reproduktionstor ist die Abnahme, und die Summationsreihenfolge zu ändern ist
   ab jetzt eine Prozess-B-Änderung.
5. `PRE_V1.1_CLEANUP_BRIEF.md` — setzt die Cron-Flag und trägt zwei Zusätze für den
   V1.1-Umfang.
6. `CLUBELO_FOLLOWTHROUGH_BRIEF.md` — nach der Erlaubnis des clubelo-Betreibers:
   Trainingsdaten committet, Reproduktionstor in CI, ein Abruf pro Tag, App B in CI.
7. `V2A_SZENARIEN_BRIEF.md` — nur die Szenarien-Hälfte von V2; die Historie (V2b)
   ist ausdrücklich zurückgestellt, mit definierter Auslösebedingung am Ende.
8. `SZENARIEN_UX_BRIEF.md` — reine Präsentation plus eine Spezifikationsänderung:
   §10 wird **verfeinert, nicht gebrochen** — *analytische* Interaktion (Eingaben,
   die Prognosen ändern) bleibt exklusiv auf Szenarien; die neue Methodik-Seite
   trägt genau ein *illustratives* Widget (die Beispielsaison), das nichts
   analysiert und nichts ändert.
9. `SZENARIEN_TABS_TEXTE_BRIEF.md` — Ergebnistabelle in Tabs je Ziel, plus wörtliche
   Textrevisionen und **eine Inhaltskorrektur** in Methodik Schritt 1: der Satz
   „ein Favorit gewinnt darum nicht in jedem Durchlauf" hängte den Spielausgang
   fälschlich an `RATING_SIGMA` (Unsicherheit über die *Stärke*, nicht Spielzufall,
   §3) — die Ursache steht jetzt in Schritt 2 bei der Torziehung.
10. `SCORELINE_KONVENTION_BRIEF.md` — hebt die „keine Engine-Änderung"-Klausel für
    **genau eine** reine Anzeige-Hilfsfunktion auf: `favouriteScoreline`. Das
    angezeigte „wahrscheinlichste Ergebnis" ist ab jetzt das Modalergebnis
    *innerhalb der wahrscheinlichsten Tendenz*, nicht das globale Modalergebnis.
11. `TEXTMASS_DUELLE_BRIEF.md` — reine Präsentation: ein Textmaß-Token
    `--measure-text` (~88ch) als einzige Quelle für Fließtextbreite, reine
    Textkarten ziehen sich darauf zusammen; „Direkte Duelle" bekommt Tabs je Ziel
    über dieselbe geteilte `Tabs`-Komponente wie die Szenario-Ergebnistabelle.
12. `ZAHLENFORMAT_BRIEF.md` — reine Präsentation: `percent()` mit fester
    Nachkommastelle, ein Vorzeichen-Pfad (`pp`/`points`/`signed`) statt
    handgerollter, `rating()` ohne Tausenderpunkt, und die Restprogramm-Schwere
    als Abweichung vom Ligamittel — vor dem 1. Spieltag verborgen.
13. `UEBERSICHT_HEADER_FOOTER_BRIEF.md` — Präsentation mit zwei Amendments, die
    **Kontrollen entfernen**: die Läufe-Auswahl im Header entfällt (alle Seiten
    zeigen das kanonische 20 000er-Artefakt), und das Was-wäre-wenn rechnet fest
    mit 2 000 Läufen. Dazu Platzierungszonen-Umbau, entzerrtes „Wichtigstes
    Spiel" mit §10-Toggle, dreizeiliger Footer mit Version+Build-Stempel.
14. `FARBEN_UNTERTITEL_BRIEF.md` — Addendum zu 13: der Header-Untertitel ist
    entschieden, und ein Farbsystem als Tokens kommt dazu (Ausgang/Vorzeichen/
    Zonen), Farbe nie alleiniger Bedeutungsträger.
15. `ZONEN_LAYOUT_RELEASES_BRIEF.md` — Präsentation + Repo-Hygiene: Zonen-Karte
    zeigt `max(Zonenplätze, 3)`, Übersicht als Spaltenlayout, „Wie gerechnet?"
    wird geteilte Komponente und **stehende Regel**, und die Version wird Tag +
    Release (ebenfalls stehende Regel).
16. `PRESETS_FREIGEBEN_DUELLE_BRIEF.md` — ein neues Primitiv (Freigeben:
    gespielte Spiele im Was-wäre-wenn, real/freigegeben/festgesetzt, „statt real"
    klein), eine Preset-Leiste (Bereich × Rezept + „Anwenden", fünf Rezepte,
    Stapel-Semantik), eine seitenübergreifende Duell-Hervorhebung aus einer
    Quelle. **Genau ein neuer Engine-Helper** (`regionModal`, §2.3);
    `favouriteScoreline` delegiert darauf. Das Freigeben ist eine
    Datenstands-Transformation in der UI-Schicht — kein Engine-Eingriff, die
    Schlüssel bleiben datenstandsunabhängig, CRN gilt unverändert.
17. `SZENARIO_TABELLE_BRIEF.md` — Szenario-Schlusstabelle über den Veränderungs-
    Tabs, „Anwenden & rechnen", und eine geteilte `LeagueTable` für drei
    Konsumenten. **Keine neue Engine-Berechnung**: Realspalten via `rankTable`
    auf dem transformierten Datenstand, erw. Pkt/Band aus dem Szenariolauf, der
    Worker reicht `points`/`basePoints` nur durch. Der Positions-Indikator
    vergleicht gegen die **gepaarte 2 000-Läufe-Basis** (CRN), nie das Artefakt.
    Läuft vor 2.2.0; das Release umfasst dann Brief 16 + 17.
18. `SZENARIO_TABELLE_ABSCHLUSS_BRIEF.md` — Abschluss von 17: der Positions-
    Indikator zieht ans **rechte** Tabellenende (Kopf „Δ Platz"), weil er neben
    der #-Spalte als Rangänderung fehlgelesen wurde; er misst die Verschiebung in
    der erw.-Punkte-Reihenfolge. Vereinfachter Verankerungssatz. Danach **Release
    2.2.0** (Bump = Tag + Release im selben Gang, Brief 16 + 17). Keine Engine-/
    Pipeline-/Datenänderung.
19. `V2B1_HISTORISCHE_SAISONS_BRIEF.md` — historische Saisons 2011/12–2025/26 als
    zweite globale Dimension (Saison), gebaut **ausschließlich aus den committeten
    Fit-Trainingsdaten** + G1-Relegationsdaten. **Null clubelo-Anfragen** — der
    V2b-Trigger bleibt für pre-2011 (V2b.2) bestehen. Großer, mehrphasiger Brief
    (Gates → Rekonstruktion/Artefakte → Saison-Dimension → Seitenverhalten →
    Release 2.3.0); wird in Phasen-PRs ausgeliefert. **Abweichung, dokumentiert:**
    G1 lieferte über OpenLigaDB nur 2024/25+2025/26 (BL1/BL2); die „nur
    OpenLigaDB"-Zusage wurde bewusst zu „kein clubelo; OpenLigaDB + zitierte
    Wikipedia-Saisonseiten" erweitert (Nutzerfreigabe; Beleg je Eintrag).
20. `FIX_ARCHIV_SZENARIEN_PROMPT.md` — kleiner Fix vor 2.3.0: der
    `remaining.length === 0`-Frühausstieg in `Szenarien.jsx` (Brief-16-Altlast)
    entfällt ersatzlos; eine voll gespielte (Archiv-)Saison rendert die normale
    Spieltagsliste (alle Spiele **real**, Freigeben/Festsetzen, Presets).
    Einziger Leerzustand: keine Fixtures. Spieltags-Vorwahl „nächster offener,
    sonst der **letzte**". Neu: ein **Seitenebenen**-Rendertest (der alte 2014er
    prüfte unter dem Wächter und blieb grün, während die Seite abriegelte).
21. `ARCHIV_DUELLE_PROMPT.md` — kleiner Fix vor 2.3.0: (a) Bereichsregel — ein
    Preset-Bereich, der null Spiele träfe, wird nicht angeboten (regelt „offene"
    im Archiv und „gespielte" vor Spieltag 1); voll gespielt → „Alle Spiele".
    (b) **Historische Duelle**: `historicalDuels(season, timeline, …)` leitet je
    Spieltag M über den Timeline-Punkt M−1 aus derselben `directDuels`-θ-Regel ab
    — eine Implementierung, zwei Datenquellen (live `duels`, archiv
    `historicalDuels`, gebündelt in `seasonDuels`/`duelTargetsForCtx`). Archiv-
    Caption verankert; Live-Verhalten unverändert.
22. `DUELLE_ERGEBNISSE_PROMPT.md` — kleiner Fix vor 2.3.0: die Duelle-Karte zeigt
    je Ziel-Tab **zwei Abschnitte** — „Anstehend" (aus dem Outlook, min(P)-Sort)
    und „Gespielt" (`playedDuels`: Timeline-Ableitung + Ergebnis-Join, Heim
    zuerst). Leere Abschnitte verbergen sich (Vorsaison nur Anstehend, Saisonende
    nur Gespielt); Tab-Zähler = Summe. Live-Caption um einen Satz ergänzt
    (Prozente von damals, Ergebnis echt), verankert. Kein Engine-Eingriff — reiner
    Daten-Join.
23. `CHART_AUSBAU_BRIEF.md` — größeres UI-Polishing der Diagramme (Referenz WM-App).
    **Erlaubte Engine-Ergänzungen, abschließend**: zwei reine, getestete
    Aggregationen über vorhandene Werte — `zonePartition(targetProb, zones)` (§2.1,
    disjunkte Zonen-Partition, Summe-1) und `cumulativeSeries(scored, metric)`
    (§4.2, kumulative Gütereihe, letzter Punkt ≡ Gesamt); keine Simulation,
    Pipeline oder Artefaktänderung. §0 geteilte Infrastruktur (`ChartTooltip`,
    `ChartLegend`, `ChartInteractive`) als Ein-Implementierungs-Nachweis;
    Zonenverteilung statt Titelchance-Linie; Kalibrierung/Güte-Zeitreihen mit
    Achsen, Legenden, Tooltips. Danach **Release 2.3.0** über V2b.1 + die drei
    Nachfixe (20–22) + diesen Brief.
24. `CODEX_REVIEW_FIXES_BRIEF.md` — sechs Befunde eines unabhängigen Codex-Reviews
    (Quelle in `docs/reviews/2026-07-26-codex.md`). §1 **Interaktions-Testschicht**
    (jsdom + `react-dom/client` + echte Events, ergänzt die SSR-Harness) als
    Enabler; §2 **Remount-Key** `key={seasonId}-{league}` bindet Seiten-Lokalzustand
    an den Datensatz (Hoch); §3 **Tabs** voll tastaturbedienbar (ARIA-Muster);
    §4 `getOptionalJson` **fail-loud** (nur 404 → null, sonst sichtbarer
    Fehlerzustand); §5 README-Kausalfix + **repo-weiter** RATING_SIGMA-Scan mit
    Selbsttest; §6 Doku-Zustand nur in CLAUDE.md, Brief-Index vervollständigt,
    Übersichtstext zahlenfrei. Danach **Release 2.3.2**.
25. `KICKTIPP_PARSER_FIX_BRIEF.md` — App B: struktureller Parser gegen das echte
    Kicktipp-Markup statt der Zahl-je-Zelle-Heuristik (Wettquoten nur aus dem
    `quoten`-Block, Punkteregel getrennt, Nur-Modell-Modus, Fail-closed je Zeile,
    „Das habe ich verstanden"-Panel, text/html-Paste). Committete Fixture als
    Referenz; Register um Kicktipp-Namensformen (BL1 aus der Fixture; **BL2 im
    Folge-PR** aus dem öffentlichen Spielplan nachgetragen — alle 36 verifiziert).
    Reiner App-B-Fix, kein Release-Bump nötig (App B wird nie deployt).
26. `KICKTIPP_TRANSPARENZ_BRIEF.md` — App B: Rechenweg je Spiel („Wie gerechnet?"-
    Aufklapper: Markt-% mit Marge, Modell-%, Abweichung ≥ 10 Pp., Erwartungswert-
    Zerlegung Tendenz+Differenz+exakt = `expectedPoints` bitgleich) und ein
    **Grundlage-Umschalter Markt/Modell** (Modell-Basis = `buildMarketMatrix(odds:
    null)`, der bestehende Fallback). Reines Surfacing, keine Optimierungs-/
    Scoring-Änderung; verankerte Ehrlichkeits-Caption. §2/§3 gelandet; §1
    (Spieltag-1-Quotenfix) folgt als eigener Brief (27). Kein Release-Bump.
27. `KICKTIPP_MD1_QUOTENFIX_BRIEF.md` — Ergänzung zu 26 (Gate G1 erfüllt): App B
    parst jetzt **beide** Quotenblock-Varianten mit einer Extraktion. md1 rendert
    die Quoten als **Oddset-Anker** mit den Klassen `quoteheim`, `quoteremis`,
    `quotegast` (ohne Bindestrich) statt der Spans mit `quote-heim`, `quote-remis`,
    `quote-gast` (md2) und stellt den **Gast in col1s Stack**
    (`data-from="2"`, col2 leer). Fix: Quoten primär über `quote-label` (1/X/2,
    in beiden Varianten stabil), Klassenschreibweise nur Fallback; Gast
    spiegelbildlich zu Heim aus `stackElement[data-from="2"]`. md1-Fixture
    committet; Zeilen-Fehlersichtbarkeit für gemischte Spieltage. Kein
    Release-Bump.
28. `KICKTIPP_QUELLENLABEL_PROMPT.md` — App B, drei kleine Teile: (1) „entrandet"
    raus aus allen Nutzertexten → „ohne Marge" plus Erklärsatz (Jargon-Quellscan);
    (2) **Quotenquelle benennen** über die Marge (`oddsSourceLabel`, Schwelle
    `BOOKMAKER_MARGIN_THRESHOLD` = 2 %): Buchmacherquoten vs. margenfreie
    rechnerische Quoten („vermutlich aus dem Tippverhalten"); (3) **Wächter**: die
    Rechenweg-Darstellung wandert in `render.mjs` (DOM-testbar), ein jsdom-Test
    beweist, dass die Modell-Zeile die `odds:null`-Werte zeigt, nicht die
    Marktprozente (Referenz Augsburg–Schalke: Markt 44,0/25,5/30,5 vs. Modell
    56,6/23,9/19,5), plus Selbsttest gegen die Fehlverdrahtung. Keine
    Optimierungs-/Scoring-Änderung, kein Release-Bump.
29. `PREMATCH_FENSTER_BRIEF.md` — Pipeline-Defektfix: Pre-Match-Einträge werden
    **bis zum Anstoß neu berechnet** und erst **ab Anstoß** eingefroren.
    `write-once` war die richtige Regel, nur zu früh angewandt: Einträge
    entstanden beim ersten Lauf für *jedes* Fixture der Saison und froren dort
    ein — alle 612 Einträge der Saison 2026/27 hingen am Snapshot vom
    2026-07-23, bis Mai 2027. Zwei Fallen sind Spezifikation, nicht Fußnote: die
    **Substanz-Regel** (nur Snapshot-ID/Elo/Provenienz/carriedFrom bewegen die
    Datei, sonst committet der Cron alle zwei Stunden eine inhaltsgleiche Datei)
    und die **Anstoßgrenze am Laufzeitpunkt** statt an der Uhr. Der Briefkopf
    dokumentiert bewusst den **verworfenen** Weg: ein Anlege-Fenster hätte App A
    gebrochen, weil `prematch.json` zwei Jobs hat — Provenienz-Protokoll *und*
    einzige Quelle der Einzelspiel-Vorhersagen. Release 2.3.3.
30. `NACHHOLSPIEL_FREEZE_BRIEF.md` — zwei Befunde des Codex-Audits vom
    2026-08-05 zu Brief 29 (`docs/reviews/2026-08-05-codex.md`). §1 **hoch**:
    die Einfrierbedingung las auch den *gespeicherten* Anstoß und fror ein
    verlegtes Spiel damit auf dem Datum ein, von dem es weggeschoben wurde —
    was einfriert, ist ab jetzt **das Ergebnis oder der aktuelle Anstoß**,
    `prior.kickoff` fällt raus, `kickoff` kommt in die Substanz-Liste. §2
    **niedrig**: Lockfile-Gleichlauf als stehende Regel plus Wächter, weil
    `npm ci` die Drift stillschweigend akzeptiert. §3 Kenntnisnahme: Tag
    `v2.3.3` enthält die ungeheilten Julidaten — Tags konservieren den Moment,
    nicht umgetaggt. Release 2.3.4.
31. `AUDIT_FAMILIE_BRIEF.md` — interner Sweep nach weiteren Fällen der
    Freeze-Familie (`docs/reviews/2026-08-05-interner-sweep.md`). **Ein Fund mit
    drei Gesichtern:** Timeline-Punkte cachten die Prämisse „ein abgeschlossener
    Spieltag kann sich nicht ändern", prüften dafür aber nur, ob *irgendein
    späterer* Spieltag begonnen hatte. Ein Spieltag mit verlegtem Spiel ging mit
    8 von 9 Ergebnissen in den Cache; der Live-Stichtag hing vom
    Berechnungszeitpunkt ab; retro und live gebaute Timelines bekamen
    **verschiedene Bedeutung bei gleichem Artefakttyp**, womit die
    Determinismus-Zusage fiel. Fix: **kumulative Vollständigkeit** — Punkt M
    entsteht, sobald alle Spiele der Spieltage 1–M gespielt sind. Dazu die
    Grenzfall-Methode (`docs/verification/grenzfaelle.md`) und die
    Bestandsprüfung (`docs/verification/timeline-vollstaendigkeit.md`, 31
    Timelines, deckungsgleich). Release 2.3.5.
32. `ERSCHEINUNGSBILD_MARKE_PROMPT.md` — reine Präsentation, App A: das
    Balkenmotiv des OG-Bildes wird eine **Bildfamilie**. Die Marke steht links
    neben dem h1 über die geteilte `SiteBrand` (eine Implementierung für **beide**
    Header-Varianten, Titel und Untertitel wandern mit), ist dekorativ
    (`alt=""` + `aria-hidden`) und trägt ihre Hex-Werte im **SVG-Asset** — der
    Token-Scan gilt für `.jsx`, Assets sind Bilder, keine Themefarben.
    `og-image.png` wird README-Banner über den Badges (relativer Pfad, damit
    Forks nicht auf die Live-Seite zeigen). §3 war Nutzerentscheidung: **ja**,
    das Favicon wechselt auf dasselbe Motiv (Balken in Weiß auf flachem
    `#1f5fd0`, kein Verlauf — bei 16 px trägt er nicht). Kein Engine-,
    Pipeline- oder Datenbezug. Release 2.3.6.
33. `HALBSERIEN_BRIEF.md` — erste Substanzänderung seit der Kernphase plus
    App-Ausbau. **Engine:** ein Herbstmeister-Tally, das je Lauf die Tabelle nach
    dem Anker-Spieltag mit dem DFL-Ranker bestimmt — es LIEST nur gezogene
    Ergebnisse, zieht nichts, und alle bestehenden Artefaktzahlen sind über den
    `ENGINE_VERSION`-Bump (1 → 2) hinweg **bitidentisch** (nachgewiesen im Test
    und an den regenerierten Artefakten). **§7b (Nutzerentscheidung 28.08.):**
    der Anker gilt in **beiden** Ligen. **App:** Halbserien-Umschalter für die
    reale Tabelle, Bilanz je Halbserie auf Teams, Halbserien-Marker in den
    Diagrammen, Herbstmeister-Zeile auf der Titelrennen-Karte und als Fakt in
    der Archiv-Saisonbilanz, Halbzeitbilanz auf Modellgüte (Güte je Halbserie,
    Überraschungen der Hinrunde, Anker-Vergleich, Entwicklung je Klub) und der
    Drei-Anker-Vergleich auf Verlauf. Historien-Artefakte 2011–2025 einmalig
    regeneriert. Release 2.4.0.
34. `ENTKOPPLUNG_ERGEBNISSE_RATINGS_BRIEF.md` — Nutzeranlass: drei mehrtägige
    clubelo-Ausfälle in einer Saison hielten jedes Mal auch die **Ligaergebnisse**
    aus der App, obwohl die Ergebnisquelle gesund war. Der Schnitt verläuft nicht
    zwischen „Ergebnisse" und „Elo", sondern zwischen drei Artefaktklassen:
    Ergebnisse hängen an clubelo gar nicht; die Prognose darf mit dem neuesten
    **vollständigen** archivierten Snapshot rechnen, wenn sie das Datum zeigt;
    `prematch.json` bleibt unangetastet, weil es ohnehin aus dem Archiv liest und
    damit von selbst korrekt ist. Zwei Workflows mit getrennten
    `betrieb`-Kanälen, zwei Uhren in `meta.json`, Rating-Aktualität im Header.
    **Weg A aus `pipeline-ausfallverhalten.md` §4 bleibt verworfen** — die
    Statuszeile ist die Bedingung, unter der das Entkoppeln überhaupt erlaubt
    ist. Release 2.5.0.
35. `ELO_BRUECKE_BRIEF.md` — **Entschieden 2026-10-30** (Schalter mit Ablauf, H fest,
    alte Einträge unangetastet, Modellgüte trennt nach Snapshot-Alter).
    clubelo schweigt seit dem 2026-08-31 ohne absehbares Ende. Eine Brücke
    schreibt die Ratings aus den OpenLigaDB-Ligaergebnissen fort: clubelos
    Update-Regel ist aus 4142 sauberen Ligaspielen **geschätzt** (nicht die
    veröffentlichte Formel), und im rückwirkenden Test liegt der Fehler der
    Elo-Differenz nach 10 Spieltagen bei 5 statt 30 (eingefroren). Brückenwerte
    sind Rechenwerte, **nie im Archiv**, eigene Provenienz `bridged`; kehrt
    clubelo zurück, wird dessen Snapshot von selbst neuer Anker. Pokal und Europa
    bleiben draußen (Gegner-Ratings fehlen bzw. zwei offene Gates). Messung:
    `docs/verification/elo-bruecke.md`, reproduzierbar über
    `pipeline/src/eloBridgeStudy.mjs`. Release 2.6.0.

Die Briefe selbst werden **nicht bearbeitet**: sie sind das Protokoll dessen, was
wann entschieden wurde, auch dort, wo es sich später als falsch erwies.

Wo eine verifizierte Primärquelle allen widerspricht, gilt die Quelle. §11 macht
mehrere Prüfungen zur Vorbedingung, und **zwei davon haben ergeben, dass der Brief
falsch lag** — das Erratum hat sie inzwischen in die Spezifikation zurückgeführt.
Die Befunde stehen mit Quelle und Datum in [docs/verification/](docs/verification/).
Wer nur v5.6 liest, baut die Fehler wieder ein:

- **Tiebreak-Reihenfolge (§6 war falsch).** Die DFL-Spielordnung kennt keine Stufe
  „Punkte im direkten Vergleich"; Kriterium 3 ist das *Gesamtergebnis* aus Hin- und
  Rückspiel, Kriterium 4 separat die Auswärtstore im direkten Vergleich. Zusätzlich
  fehlten dem Brief die In-Saison-Regeln ganz: vor absolviertem Rückspiel zählen nur
  Tordifferenz und Tore, Unauflösbares steht auf **geteiltem Tabellenplatz**
  (`sharedRank`), und Kriterium 6 gilt während der Saison nicht.
- **clubelo bewertet alle Wettbewerbe**, die Spielpläne hier nur die Liga. Prüffenster,
  die breiter als ±2 Tage sind, melden deshalb Scheinfehler.

Kein Wert und keine Regel wird geraten. Wo eine Quelle etwas nicht hergibt, steht das
als dokumentierte Lücke — nicht als plausibler Ersatzwert.

## Architektur

`packages/engine` ist die einzige Quelle der Wahrheit für Modell, Ligaregeln und jede
Metrik. Beide Apps konsumieren sie; keine implementiert etwas davon neu.

```
packages/engine/src/
  rng.mjs        counter-based Uniforms (kein Stream-Zustand) + AS241
  model.mjs      Poisson + Dixon-Coles, additive BL2-Deltas, kanonische Reihenfolge
  ranking.mjs    DFL-Ranker nach verifizierter Spielordnung, inkl. geteilter Plätze
  metrics.mjs    alle §4-Metriken
  simulate.mjs   Monte-Carlo, CRN, per-Batch-Frequenzen, Herbstmeister-Tally
  dataState.mjs  Datenstand, Veraltungswarnung, Saisonphase (App A konsumiert das)
```

Die Kicktipp-Logik liegt **absichtlich nicht** in der Engine (`apps/kicktipp/src/`):
App A darf laut §10 nichts Tipp-Bezogenes enthalten. App B importiert die Engine nur
für das Modell und bündelt sie in ihre eine HTML-Datei.

### Simulationsvertrag (§3) — die Stellen, die man nicht anfassen darf

- **Zwei Schlüssel, nie einer.** Artefakt-Key `(dataHash, runCount, engineVersion)`
  entscheidet, *welches* Artefakt man sieht. Der Zufalls-Key ist davon unabhängig und
  enthält `runCount` bewusst **nicht** — mehr Läufe müssen die Stichprobe *verlängern*,
  nicht neu ziehen.
- **Kein Stream-Sampler.** Ein mutabler RNG-Zustand verbraucht datenabhängig viele
  Variaten, desynchronisiert die Ströme und zerstört die CRN-Aufhebung. Das V1-
  Abnahmekriterium schließt ihn ausdrücklich aus.
- **Kanonische Scoreline-Reihenfolge: nach Gesamttoren, dann Heimtore.** Nicht
  row-major — gemessen, nicht gewählt (Zahlen stehen in `model.mjs`). Eine Änderung
  bricht CRN gegen jedes bestehende Artefakt und verlangt einen Bump von
  `SIMULATION_PROTOCOL_VERSION` (steht aktuell auf **2**).
- **Ein Protokoll-Bump ändert JEDEN Schlüssel**, weil die Version in jeden Schlüssel
  gehasht wird. Zwei Artefakte unter verschiedenen Protokollversionen sind damit
  **unabhängige** Stichproben, keine gepaarten — die gepaarte SE-Formel aus §3 gilt
  dort nicht. `pipeline/src/compareArtefacts.mjs` rechnet richtig und begründet es.
- **Jede Ziehung hat ihren eigenen `drawKind`.** Kein Wiederverwenden eines fremden
  Schlüssels mit verbogenem Laufindex; Kollisionen werden beim Setup geprüft.
- **`SE(Δ) = SD(Δ_b)/√B`.** Die Division durch √B ist tragend; ohne sie ist der
  Rauschboden bei B = 20 rund 4,5-fach zu groß.

### Pipeline (`pipeline/src/`)

Reihenfolge ist nicht beiläufig:
`fetch → Klubs auflösen (fail closed) → verifizieren → archivieren → ableiten → schreiben`

Alles wird im Speicher berechnet und **vor** dem ersten Schreiben geprüft, damit ein
gescheitertes Gate das Repository unberührt lässt.

- **`clubMapping.mjs` scheitert laut.** Ein unaufgelöster Klub blockiert den Commit.
  clubelo führt zwei Namensformen (URL ohne Leerzeichen, CSV-Feld mit) und antwortet auf
  einen falschen Namen mit **HTTP 200 und leerem Body** — deshalb `hasRealHistory()`.
  Die Eins-zu-eins-Bedingung liegt auf der Klubidentität, nicht auf der OpenLigaDB-`teamId`
  (Würzburger Kickers hat zwei).
- **`snapshots.mjs`**: unveränderlich, idempotent, atomar angehängt, nie verschoben.
  `observedAt` und `effectiveAt`, bewusst **kein** globales `phase`-Feld.
- **`preMatch.mjs`**: pro Partie der verwendete Snapshot, die Regel und die
  `provenance`. `contemporaneous` nur bei `observedAt` vor Anstoß; Einträge sind
  **write-once**, damit ein solcher Eintrag später nicht zu `backfilled` verfällt.
  Die Prognoseregel nimmt den Snapshot *strikt vor* dem Anstoßdatum, das Richtungs-Gate
  in `verify.mjs` die Zeile *des Spieltags* — diese Asymmetrie ist beabsichtigt und in
  beiden Dateien begründet.
- **„Commit only on change"**: `dataUpdatedAt` bewegt sich nur bei substantieller
  Änderung. Persistierte Dateien müssen reine Funktionen ihrer Eingaben sein — eine
  Laufstatistik darin erzwingt bei jedem Lauf (alle 15 Minuten) einen Commit und
  ein Deployment.
- **Datenalter ≠ Workflow-Gesundheit.** Die App leitet aus `dataUpdatedAt` keine
  Aussage über den Workflow ab; die einzige ehrliche Veraltungswarnung ist
  spielplanbasiert.
- **Wo das Rating-Archiv liegt, ist Konfiguration**, nicht Annahme: Voreinstellung
  `data/ratings/`, überschreibbar über `BUNDESLIGA_RATINGS_DIR` oder den Parameter
  `ratingsDir`. clubelo hat keine Lizenz veröffentlicht; ein Umzug in ein privates
  Repo muss Konfiguration bleiben, nie ein Refactoring.
- **Der Backfill pausiert 750 ms** zwischen clubelo-Anfragen. Entwicklung und Tests
  laufen nie gegen die Live-API.
- **Rating-Übertrag ist ein Schalter, kein Automatismus** (`carryForward.mjs`).
  Ohne `--carry-forward-until` scheitert ein fehlender Klub weiterhin den Lauf.
  Harte Decke 42 Tage, auch wenn der Schalter länger gesetzt ist; `effectiveAt`
  wird nie umgeschrieben; der Provenance-Wert `carried-forward` steht neben
  `contemporaneous` und `backfilled` und darf in Modellgüte-Zahlen nicht mit
  ihnen vermischt werden. Ein übertragener Wert kommt **nie** ins Archiv — dort
  steht nur, was clubelo tatsächlich veröffentlicht hat.
- **Die Tages-CSV wird gegen das angefragte Datum geprüft.** clubelo liefert bei
  Überlast zwischengespeicherte Seiten, die strukturell einwandfrei sind und einen
  anderen Tag beschreiben; ≥ 90 % der Zeilen müssen das Datum abdecken.

### App A (`apps/public/`)

Liest ausschließlich committete Artefakte; **kein** Browser-Fetch von Ergebnissen oder
Ratings. Der Web Worker rechnet nur die *Ansicht* neu, wenn der Nutzer die Laufzahl
ändert — Spieltagsdifferenzen bleiben immer auf dem kanonischen 20 000-Lauf-Artefakt.
Schwere Artefakte entstehen in `pipeline/src/artefacts.mjs`, nie im Browser.

`components/Chart.jsx` erzwingt den Barrierefreiheitsvertrag aus §10 zentral
(`role="img"`, datengetriebenes `aria-label`, `title`/`desc`, versteckte Datentabelle) —
`table` ist Pflichtparameter, nicht optional.

### App B (`apps/kicktipp/`)

Eine selbstständige HTML-Datei, **nie deployt, nie verlinkt**; der Deploy-Workflow
veröffentlicht ausschließlich `apps/public`. Eingefügtes ist nicht vertrauenswürdig:
`DOMParser`, nur validierte typisierte Felder kommen zurück, alles andere wird
**verworfen statt bereinigt angezeigt**. Ein Test durchsucht den Quelltext nach
`innerHTML`, `outerHTML`, `insertAdjacentHTML` und `document.write`.

Der Parser ist **strukturell, nicht positionsbasiert** (KICKTIPP_PARSER_FIX): je
`tr.datarow` liest er Heim aus `stackElement[data-from="1"]`, Gast aus
`stackElement[data-from="2"]` (sonst col2-Text), die **Wettquoten NUR aus dem
`.tippabgabe-quoten`-Block** und die Punkteregel aus `stackElement[data-from="3"]`,
Spiel-ID aus `spieltippForms[<id>]`. **Kicktipp rendert den Quotenblock in zwei
Varianten** (KICKTIPP_MD1_QUOTENFIX): Spans mit den Klassen `quote-heim`,
`quote-remis`, `quote-gast` (md2, margenfrei) ODER Oddset-Anker mit `quoteheim`,
`quoteremis`, `quotegast` — ohne Bindestrich (md1, ~5 % Overround,
den `impliedProbabilities` entfernt). Deshalb ist der **primäre Schlüssel das
`quote-label` (1/X/2)** — in beiden Varianten stabil —, die Klassenschreibweise
(beide Formen) nur Fallback. In md1 stehen **beide Klubs in col1s Stack**
(data-from 1 und 2), col2 ist leer; darum wird `stackElement` zeilenweit gesucht.
Die alte Eine-Zahl-je-Zelle-Heuristik ist ersatzlos weg — sie war die Quelle der
Gefahr, die Punkteregel „3 - 9 - 9" als Wettquoten zu lesen; die Struktur trennt
beides. Fehlt der Quotenblock: **Nur-Modell-Modus** (odds null, Zeilen-Hinweis
„nicht gefunden — Nur-Modell-Modus", Grundlage: Modell — gemischte Spieltage erste
Klasse). Fail-closed je Zeile; die maßgeblichen Referenzen sind
`tests/fixtures/tippabgabe-2026-md1.html` (Oddset-Variante) und `…-md2.html`
(Span-Variante) — beide parsen mit **einer** Extraktion. Klub-
Register trägt die **Kicktipp-Namensform** als dritte Spalte, **alle 36
verifiziert** (BL1 aus der Fixture, BL2 aus dem öffentlichen Kicktipp-Spielplan
1. Spieltag 2026/27 — ein einmaliger manueller Abruf, die manual-paste-only-Regel
der App bleibt unberührt). Ein Test hält fest, dass jeder aktuelle BL1/BL2-Klub
eine Form trägt; unbekannte Namen bleiben fail-closed, nie geraten. `inline.mjs`
ersetzt per **Funktions**-Replacer (minifiertes JS kann `$&` enthalten — ein
String-Replacer spleißt sonst das Asset-Tag zurück).

Punkteschema ist **best-of, max 11**: Quote 3–9 plus genau *ein* Bonus (Sieg: +2 exakt
oder +1 Tordifferenz; Remis: nur +2 exakt, kein Tordifferenz-Rang). Scoreline-Form durch
**Region-Umgewichtung, nicht λ-Fitting** — die Marktränder stimmen dadurch exakt by
construction.

**Rechenweg-Transparenz (KICKTIPP_TRANSPARENZ §2/§3), reines Surfacing — keine
Optimierungs-/Scoring-Änderung.** `rechenweg.mjs` (rein, getestet) liefert je Spiel:
Markt-% via `impliedProbabilities` mit sichtbarer Marge (= `overround`), Modell-%,
Abweichungsmarkierung (≥ 10 Pp.), und die Erwartungswert-Zerlegung je Tendenz
(Tendenz + Differenz + exakt) — die Summe ist **bitgleich** `expectedPoints`
(Identitätstest). Der **Grundlage-Umschalter Markt/Modell** rechnet dieselbe
Optimierung auf einer anderen Matrix; die **Modell-Basis IST `buildMarketMatrix({…,
odds: null})`** (der bestehende Quoten-Fallback), damit der Modell-Modus ihn
bitgleich reproduziert statt einer zweiten, leicht anderen Modellrechnung. Bei
`odds: null` fallen beide Basen zusammen. Verankerte Caption: margenfreie
Marktquoten sind langfristig die bessere Einzelspiel-Schätzung, Modell-Abweichungen
sind interessant, nicht automatisch besser. Der **Spieltag-1-Quotenfix** (§1, jetzt
als eigener Brief KICKTIPP_MD1_QUOTENFIX gelandet) steht oben beim Parser.

## Aktueller Zustand

**Wer den Projektzustand ändert, aktualisiert diese Sektion im selben Commit.**

- **Saison 2026/27 läuft seit dem 2026-08-07.** Wie viel gespielt ist, steht in
  den Daten (`data/seasons/2026/`), nicht hier: ein Spielstand in dieser Datei
  veraltet jede Woche. Daneben liegen die abgeschlossenen Saisons ab 2011/12.
- **Die Carry-forward-Episode ist beendet (2026-08-11).** Damals fehlten vier
  Klubs in clubelos Tagesdatei; seit dem Tagessnapshot vom 2026-08-09 führt das
  Archiv wieder alle 36 (Wolfsburg und Kaiserslautern ab 2026-08-05, Bayern und
  Stuttgart ab 2026-08-09). **Kein Klub läuft mehr auf einem übertragenen Rating**; die
  Flag `--carry-forward-until` ist aus `data.yml` **entfernt**. Der
  Ausfall seit dem 2026-08-31 ist ein anderer Fall und hat ein anderes
  Instrument, die Elo-Brücke (unten). Historische
  `carried-forward`-Einträge in `bl2/prematch.json` (4 Stück) bleiben stehen:
  sie sind eingefrorenes Protokoll dessen, womit damals gerechnet wurde, kein
  aktueller Zustand.
- **Pre-Match-Einträge werden bis zum Anstoß neu berechnet, ab Anstoß eingefroren**
  (Brief 29, Defektfix). Drei Stellen, an denen es leicht wieder kaputtgeht:
  - **`prematch.json` hat zwei Jobs.** Es ist das Provenienz-Protokoll der
    Modellgüte **und** die einzige Quelle der Einzelspiel-Vorhersagen —
    `predictFixture` liefert ohne Eintrag `null`, womit Spieltags-Tendenzen, die
    Szenarien-Vorbelegung samt aller Presets und `forecastCompletedSeason`
    ausfallen. Einträge für *künftige* Fixtures sind daher kein Ballast, den man
    wegoptimiert; `apps/public/tests/prematchFenster.test.mjs` hält das gegen die
    committete Saison fest.
  - **Die Substanz-Regel ist der Churn-Schutz.** Ein neu berechneter Eintrag wird
    nur geschrieben, wenn Snapshot-ID, Elo, Provenienz, `carriedFrom` oder
    `modelVersion` sich ändern — `createdAt` allein tickt nie. Ohne sie committet
    und deployt der Cron bei jedem Lauf eine inhaltsgleiche Datei.
  - **Die Anstoßgrenze ist der Laufzeitpunkt** (`createdAt`/`observedAt`), nie
    `Date.now()`; ein unlesbarer Wert scheitert laut. Sonst wird ein
    `--as-of`-Neuaufbau nichtdeterministisch.
  - **Ein Timeline-Punkt braucht ALLE Spiele bis zu seinem Spieltag** (Brief 31).
    `completeThroughMatchday` in `artefacts.mjs` ist das Tor für beide Kurven:
    Punkt M entsteht, sobald die Spieltage 1–M lückenlos gespielt sind. Damit
    wird die Cache-Zusage („ein abgeschlossener Punkt ändert sich nicht") wahr
    statt behauptet, und ein live gewachsener Verlauf ist bitgleich der
    retroaktiv gebaute. Sichtbarer Preis, beabsichtigt: eine Verlegung
    **pausiert die Kurve**, mehrere Punkte holen danach auf einmal auf; die
    Verlauf-Caption sagt es (`pausedTimelineMatchday`, rendert nur im Fall). Der
    Live-Stichtag folgt dem letzten Anstoß **bis M**, nicht dem des Spieltags M
    allein — sonst lägen die Ratings vor einem Ergebnis, das der Punkt enthält.
  - **Was einfriert, ist das Ergebnis oder der *aktuelle* Anstoß** (Brief 30,
    Codex-Audit). Der gespeicherte Anstoß darf die Bedingung nicht mitbestimmen:
    ein auf später verlegtes Spiel fröre sonst auf dem Datum ein, von dem es
    weggeschoben wurde. Ein verlegtes, ungespieltes Spiel taut auf und rechnet
    bis zum neuen Anstoß weiter; ein gespieltes bleibt eingefroren, auch wenn
    sein Anstoß in den Quelldaten nachträglich wandert. Darum steht `kickoff`
    auch in der Substanz-Liste.
- Die Fitprozedur liegt seit der Extraktion in `packages/fit` und reproduziert die
  ausgelieferten Parameter **bitgleich** (`docs/FIT_EXTRACTION.md`). `LAB_REPO_TOKEN`
  ist entfallen; erlaubt ist nur noch `GITHUB_TOKEN`.
- **Die clubelo-Lizenzfrage ist beantwortet (2026-07-23).** Der Betreiber erlaubt
  sowohl das geplante Abrufmuster als auch die öffentliche Weitergabe abgeleiteter
  Ratings; Wortlaut beider Seiten in `docs/verification/clubelo.md`. Folgen: die
  Trainings-Elo-Werte sind committet, das **Reproduktionstor läuft in CI**, der
  Vorab-Abbruch in `refit.yml` ist weg, und **nichts wird mehr übersprungen** —
  `.github/workflows/expected-skips.json` steht auf 0 und wird geprüft.
  Die Höflichkeitsregel bleibt und ist jetzt Code: **der Tagesabruf entfällt, wenn
  der heutige Stand schon im Archiv liegt** — eine clubelo-Anfrage pro Tag statt
  zwölf. Das Diagnose-Playbook für einen roten Ratings-Lauf steht in
  `docs/verification/clubelo.md`.
- **Die Summationsreihenfolge der Likelihood ist Teil der Prozedur.** Nelder-Mead ist
  ableitungsfrei und verstärkt eine Differenz von 1e-14 bis in die zweite Stelle: die
  Trainingsdaten anders zu sortieren verschob `HOME_ADV_GHOST` um 2,2. Die Reihenfolge
  ist in `packages/fit/src/data.mjs` festgenagelt; sie zu ändern ist Prozess B.
- **V1.1 steht.** Beide Ligen liegen hinter einem Umschalter, die Relegation ist
  paarungsspezifisch berechnet, und die Vorsaison-Tabelle ist innerhalb des geteilten
  Tabellenplatzes nach erwarteten Punkten sortiert. Die drei Stellen, an denen das
  leicht kaputtgeht:
  - `packages/engine/src/playoff.mjs` orientiert jede Paarung **kanonisch** (Klub-IDs
    sortiert). Dadurch gilt `P(j schlägt i) = 1 − P(i schlägt j)` **bitgleich**, nicht
    nur im Rahmen des Monte-Carlo-Fehlers — beide Ligaansichten lesen wirklich dieselbe
    Simulation. Wer die Argumentreihenfolge in die Schlüssel zurückholt, zerstört das
    lautlos.
  - `data/seasons/<jahr>/playoff.json` ist **saisonweit, nicht je Liga**. Eine Kopie je
    Liga könnte auseinanderlaufen.
  - `playoffPlaces` in der Ligakonfiguration ist Pflicht. Fehlt es, behauptet die
    Clinch-Logik „Klassenerhalt nicht mehr möglich", sobald Platz 15 unerreichbar ist —
    und das ist eine **Garantie**, die falsch wäre, solange Platz 16 noch geht.
    `pipeline/tests/seasonConfig.test.mjs` hält das fest.
- **Der Cron stößt den Deploy selbst an (2026-08-08, Defektfix).** `deploy.yml`
  lauscht auf `push` mit `paths: data/**`, und die Bedingung war erfüllt — der
  Trigger feuerte trotzdem nie: **ein Push mit dem `GITHUB_TOKEN` löst keine
  weiteren Workflows aus** (GitHubs Rekursionsschutz). Da `prebuild` die
  committeten Daten in den Build hineinkopiert (kein Browser-Fetch, §5.1), hing
  der ausgelieferte Stand am letzten *menschlichen* Push: am 2026-08-08 zeigte
  die App noch den Stand vom 2026-08-05 und damit das BL2-Eröffnungsspiel
  (Bochum–Hertha, 2026-08-07) als ungespielt, obwohl das Ergebnis seit dem
  Commit um 20:29 UTC im Repo lag. `data.yml` ruft jetzt nach einem
  tatsächlich gepushten Commit `gh workflow run deploy.yml` (Berechtigung
  `actions: write`). „Commit only on change" bleibt damit „deploy only on
  change". Die Falle ist allgemein: **jeder Trigger, der auf einem
  Cron-Commit steht, ist tot** — ein Pfadfilter in `deploy.yml` reicht nie.
  `pipeline/tests/deployTrigger.test.mjs` bewacht die vier Glieder der Kette
  (Dispatch vorhanden, `actions: write`, `workflow_dispatch` in `deploy.yml`,
  Gatterung auf den gepushten Commit) und testet sich gegen jedes einzeln
  gebrochene Glied — darunter genau die Regression „Pfadfilter genügt".
- **Ein wartender Lauf rechnet auf `main`, nicht auf seinem Auslöse-Commit
  (2026-12-23, #93).** Die `concurrency`-Gruppen reihen Läufe hintereinander,
  aber `actions/checkout` holt ohne `ref` den Commit des **Auslösezeitpunkts**:
  der zweite Lauf rechnete auf einem Stand, den der erste schon überholt
  hatte, und sein Push wurde abgewiesen. Zwei Hälften, beide in `data.yml` und
  `ratings.yml`: `ref: main` beim Checkout (derselbe Workflow) und
  `git pull --rebase` vor dem Push (der andere Workflow oder ein Mensch
  dazwischen). Das Rebase ist nur sicher, weil die beiden Jobs disjunkte Pfade
  committen — wer das aufweicht, macht aus einem lauten Konflikt einen stillen.
  `pipeline/tests/workflowWettlauf.test.mjs` bewacht beide Hälften und testet
  sich gegen jede einzeln entfernte.
- **`ratings.yml` läuft nur einmal am Tag, solange clubelo ausfällt
  (2026-12-23, #95).** Jeder rote Lauf kommentiert das `betrieb`-Issue; der
  stündliche Takt hat dem Maintainer so über 1000 Benachrichtigungen geschickt.
  Zurück auf stündlich, sobald clubelo wieder neuen Inhalt liefert.
- **Rot meldet sich als Issue, und das Issue ist der Zustandsmerker
  (2026-08-11).** Zweimal in einer Woche hing die Auslieferung, und beide Male
  fiel es einem Menschen auf, nicht der Kette — Fehlschlag-Mails
  bot-gestarteter Läufe erreichen den Betreiber nicht zuverlässig. Beide
  Workflows haben jetzt einen `melden`-Job (`if: always()`), der über
  `.github/scripts/betrieb-melden.sh` **ein** Issue je Workflow führt: Label
  `betrieb`, Identität über eine unsichtbare Marke im Body (nicht über den
  Titel), Dauerrot kommentiert statt zu eröffnen. Drei Stellen, an denen es
  leicht wieder kaputtgeht:
  - **Die grüne Hälfte ist nicht Kosmetik.** Das Issue schließt sich beim
    nächsten grünen Lauf selbst — ohne das sammeln sich offene Issues an und
    trainieren den Betreiber, sie zu ignorieren. Derselbe selbstheilende
    Gedanke wie bei der Carry-forward-Anzeige.
  - **`needs` deckt in `deploy.yml` alle drei Jobs ab, nicht nur `deploy`.**
    Der Ausfall vom 2026-08-09 bis 08-11 saß im `test`-Job; `build` und
    `deploy` wurden übersprungen, und ein Melder am `deploy`-Job allein hätte
    genau durch diesen Ausfall geschwiegen. Der Wächter prüft das eigens.
  - **Abgebrochen ist weder rot noch grün.** `deploy.yml` fährt
    `cancel-in-progress: true` auf der Pages-Gruppe, Abbrüche sind dort
    Normalbetrieb (zwei Datencommits kurz hintereinander). Darum `if:` auf
    `failure` bzw. auf „weder failure noch cancelled", nie `success()`.
  Der Ketten-Wächter prüft zusätzlich beide Melde-Pfade und `issues: write` je
  Workflow und testet sich gegen die stille Entfernung jeder Hälfte.
- **Ein dünner Snapshot ist schlechter als gar keiner (2026-08-12, Defektfix).**
  Gemessen am 2026-08-11: drei Sonntagsspiele des 1. BL2-Spieltags rechneten auf
  einem **Fünf-Klub-Snapshot**, während ein 34-Klub-Snapshot desselben Datums
  daneben im Archiv lag (`docs/verification/pipeline-ausfallverhalten.md` §3).
  Ursache war eine Kollision im selben Lauf: `runUpdate` legte den
  Backfill-Snapshot **vor** dem Tagessnapshot an, beide mit identischem
  `observedAt`, womit die Verdrängungsregel sie nicht trennen konnte und die
  **Einfügereihenfolge** entschied. Drei Stellen, an denen es leicht wieder
  kaputtgeht:
  - **Der Backfill fasst den heutigen Tag nicht an** (`backfillDates`:
    `d < today`). Der Tagesabruf desselben Laufs ist für heute die Autorität —
    eine Anfrage, alle Klubs. Wer `<= today` zurückholt, baut die Kollision
    wieder ein.
  - **Ein Backfill-Snapshot entsteht vollständig oder gar nicht.** Fehlt ein
    Klub, wird **nichts** archiviert und der Termin bleibt offen; damit greift
    der Rückgriff auf den letzten vollständigen früheren Snapshot, also die
    Treppenfunktion. Die Abdeckung geht über **alle** Klubs, nicht nur die des
    Spieltags: `findPreMatchSnapshot` wählt nach Datum und schlägt erst danach
    Klubs nach, ein Loch trifft also später irgendein Fixture. Preis: ein
    offener Termin lässt jeden weiteren Ratings-Lauf erneut versuchen, bis
    clubelo antwortet.
  - **`supersedes` ist die eine Verdrängungsregel** für alle drei Lookups
    (`findPreMatchSnapshot`, `findSnapshotOn`, `findSnapshotAsOf`). Späteres
    `observedAt`, dann mehr Klubs, dann höhere `snapshotId`. Eine Auswahlregel,
    deren Antwort von der Einfügereihenfolge abhängt, ist für sich schon ein
    Determinismus-Defekt — auch wenn die Ursache weg ist.
  Die vier `carried-forward`-Einträge in `bl2/prematch.json` bleiben stehen und
  sind **nicht** die Carry-forward-Regel bei der Arbeit, sondern das Protokoll
  der Pipeline, die ihren eigenen dünnen Snapshot kompensierte. Grenzen 7–9 in
  `grenzfaelle.md`, Regression in `pipeline/tests/duennerSnapshot.test.mjs`.
- **clubelo schweigt seit dem 2026-08-31, inhaltlich schon seit Saisonbeginn
  (Stand 2026-12-23).** `ratings.yml` ist seitdem rot (#60, #68); seit dem
  2026-10-30 ist die API nicht erreichbar, der Betreiber antwortet nicht. Und
  schon davor hat clubelo ab dem 09.08. täglich neu datierte Snapshots mit
  **unverändertem Inhalt** geliefert (#85): keines der 36 Ligaspiele bis zum
  31.08. ist im Archiv verbucht. Folgen, die man kennen muss:
  - **Ein neues Datum ist kein neues Rating.** Wer ein Rating-Alter misst,
    misst das Datum der Datei, nicht ihren Inhalt. Die Statuszeile hat im
    August deshalb „frisch“ gemeldet. Seit #85 zählt `ratingStall.mjs`, welche
    gespielten Ligaspiele einem Rating **nachweislich fehlen** (eines der beiden
    Klub-Ratings ist danach unverändert), ab zwei Spielen und mit einem Tag
    Karenz. Zwei Verbraucher: `meta.ratingsUnbooked` macht die Statuszeile
    orange, und der Ratings-Lauf wird **rot und archiviert nichts**, wenn sich
    gar kein Wert bewegt hat. Bewusst keine Tagesschwelle: in Länderspiel- und
    Winterpausen bewegt sich 11–18 Tage nichts, ohne dass etwas fehlt. Für
    „ist clubelo zurück?“ taugt die Zählung **nicht**: sie ist eine
    Untergrenze (siehe die Brücke unten).
  - **252 von 270 gespielten Partien** der Saison (BL1 117/126, BL2 135/144)
    rechneten auf einem Rating, dem frühere Ligaspiele fehlten, bis zu 15 je
    Klub; vollständig waren nur die Auftaktspiele. Modellgüte nennt das seit
    2.5.1 und trennt beide Gruppen (`missingLeagueMatches`, Epic #83 D3). Die
    Einträge selbst bleiben `contemporaneous` und werden nicht umgeschrieben.
  - **Die Antwort ist die Elo-Brücke, Epic #83** (aus Brief 35). Sie läuft
    seit 2.6.0 (2026-12-23); die Stellen, an denen sie kaputtgeht, stehen im
    nächsten Punkt.

- **Die Elo-Brücke läuft (2.6.0, Epic #83).** `data.yml` trägt
  `--elo-bridge-until 2027-06-30`; die Prognose rechnet auf Ratings, die vom
  archivierten Anker über die Ligaergebnisse fortgeschrieben sind
  (`pipeline/src/eloBridge*.mjs`, Messung in `docs/verification/elo-bruecke.md`).
  Acht Stellen, an denen es leicht wieder kaputtgeht:
  - **Der Anker heißt über seinen Inhalt, nicht über sein Datum** (D5, #85).
    `data/elo-bridge.json` nennt den Inhalts-Hash und „Ergebnisse ab“; ein Test
    rechnet den Beleg gegen das Archiv nach und testet sich gegen einen
    konstruierten Verstoß. Wer „ab dem Ankerdatum“ verbucht, verliert hier 36
    Spiele. Sie sucht ihren Anker über diesen Hash, was auch immer danach
    archiviert wird.
  - **Neuer Inhalt beendet sie nicht, erst ein vollständiger Stand** (#97).
    Maßstab ist die Brücke selbst: `caughtUp` vergleicht den Tagesstand mit
    ihr, je Liga (Schwellen 12 und 7 Elo, gemessen an 14 Saisons,
    `elo-bruecke.md` §9; ein Test rechnet sie nach). „Hat sich seit August
    bewegt“ beweist nichts über Dezember. Der erste vollständige Tagesstand
    beendet sie **endgültig**, auch über den Sommer hinweg, sonst spränge die Prognose zwischen zwei
    Grundlagen; nachgeholte Tage zählen nicht, und am Tag nach einem Ligaspiel
    wird nicht gefragt. Rechnet clubelo nach der Rückkehr anders, bleibt sie an
    — dann entscheidet der Maintainer und nimmt den Schalter heraus.
  - **Brückenwerte kommen nie ins Archiv**, und das Richtungs-Gate prüft nur
    archivierte Stände von clubelo, nie den Startwert der Brücke daneben. Der Wächter zählt Dateien.
  - **Eine Implementierung für Studie und Pipeline.** `eloBridgeStudy.mjs` bucht
    über `bridgeRatings`; ein Quellwächter verbietet eine zweite Kopie der Regel,
    und K, a und H je Liga werden aus den Trainingsdaten nachgerechnet.
  - **`Math.exp`, nie `**`** — siehe die Falle unten. Ein Wächter verbietet
    `**` und `Math.pow` im Brücken-Code.
  - **Der Schalter ist ein Vorfallsinstrument** wie `--carry-forward-until`: mit
    Ablauf, und nach dem Vorfall wieder raus. Nach dem Ablauf schaltet die
    Brücke sich ab, statt den Lauf rot zu machen (sonst stünden die Ergebnisse
    wieder still, Brief 34). Ein Wächter prüft die Workflow-Zeile strukturell, nie
    gegen „heute“.
  - **`bridged` ist die vierte Provenienz.** `groupByProvenance` wirft bei einer
    unbekannten, absichtlich; ohne den Eintrag in `PROVENANCE_ORDER` wäre
    Modellgüte beim ersten gespielten `bridged`-Spiel abgestürzt. Gebrückte
    Pre-Match-Einträge entstehen nur vor Anstoß (Grenze 19).
  - **Die Live-Kurve rechnet je Punkt auf der Brücke** (#86, `bridgedOn` in
    `buildLiveTimeline`): Ratings bis zum Tag nach dem letzten Spiel dieses
    Punktes, markiert mit `bridgedFrom`. Ein fertiger Punkt ändert sich
    weiterhin nicht, mit genau einer Ausnahme in genau einer Richtung:
    ungebrückt auf veraltetem Inhalt → einmal ersetzt. Zurück geht es nie, auch
    nicht bei der Rückkehr von clubelo. Die Texte sagen dann nicht mehr „die
    Ratings, die damals galten“ — es ist eine Nachrechnung.
  Offen dazu: #78 (Pokal).
- **Der Wechsel in die Saison 2027/28 ohne clubelo ist geplant: Epic #108.**
  Entschieden ist, dass die Brücke über die Saisongrenze läuft und Aufsteiger aus
  der 3. Liga mit dem Mittel der Absteiger starten (Messung:
  `saisonstart-ohne-clubelo.md`). Der Kern steht und ist
  verdrahtet: `elo-bridge.json` nennt weiter nur den **einen** Anker und wird beim
  Wechsel **nicht umgeschrieben**; `eloBridgeSeason.mjs` spielt die Saisons
  dazwischen aus den committeten Ergebnissen zu Ende und überträgt den Stand. Eine
  unvollständige alte Saison bricht ab und sagt, wie man sie von Hand
  nachholt. Die eingefrorene Kurve startet auf dem übertragenen Stand
  (`frozenBridgedFrom`). `rehearseSeasonChange.mjs` übt den Wechsel in einem
  Testverzeichnis: `--from 2025` am echten Sommer 2026, `--from 2026` mit einer
  erfundenen Saison 2027/28, **in der danach die Testsuite laufen muss** (rot
  darf nur der Kicktipp-Namenstest sein: erfundene Aufsteiger haben keinen). Die Texte
  sind vorbereitet (`ratingsBridge.carried`, `frozenBridgedFrom`), und
  `elo-bridge.json` trägt weiter die Kennzeichnung der Spiele von 2026/27 mit
  unvollständigem Rating — ein Test hält das. Offen ist der Wechsel selbst
  (Phase 4). Feste Fristen:
  Saisonkonfiguration 2027 vor dem Umschalten von OpenLigaDB (sonst alle 15
  Minuten ein roter Lauf), der Schalter vor dem 2027-06-30 (**in der neuen Saison
  gibt es ohne ihn keinen Rückfall aufs Archiv**, auch die Ergebnisse stünden),
  am 2027-07-15 läuft die Modellprüfung.
- **Der geplante Sommerlauf passt nichts an, er prüft** (#107). `refit.yml` bewertet
  die ausgelieferten Parameter an der abgeschlossenen Saison, auf fortgeschriebenen
  Ratings, und meldet sich als Issue. Brückenwerte kommen **nie in die
  Trainingsdaten**. Ein Refit läuft nur von Hand mit `window` oder `folds`.
- **Die Live-Kurve im Artefakt beginnt bei Spieltag 1, nicht bei 0** (#100). Wer
  den Stand vor dem 1. Spieltag braucht, nimmt `withSeasonStart` (`halbserie.js`),
  das den Punkt 0 der eingefrorenen Kurve voranstellt. Ohne ihn fehlen
  Anker-Vergleiche und die Duelle des 1. Spieltags **still**. Die Tests hatten
  der Kurve einen Punkt 0 angedichtet und blieben grün: eine konstruierte
  Eingabe muss die Gestalt haben, die die Pipeline wirklich schreibt.

- **Die clubelo-Migrationslücke ist beendet (2026-08-20 bis 2026-08-26,
  `docs/verification/clubelo.md`).** Der Betreiber hatte die Website neu
  aufgesetzt und die API abgeschaltet, bevor sie auf dem neuen Server stand
  (belegt über seine Postings auf X, ohne Terminzusage); der Socket nahm die
  Verbindung an und schwieg — kein 502, sondern gar keine Antwort. Vom
  2026-08-26 bis zum 2026-08-31 antwortete clubelo wieder mit allen 36 Klubs, der
  Cron hat es von selbst aufgefangen, und die Flag ist wieder aus `data.yml`
  **entfernt**. Danach begann der nächste Ausfall (oben). Der
  Rückgriff bleibt als Instrument bestehen; drei Stellen, an denen er leicht
  kaputtgeht:
  - **Erreichbarkeit ≠ Integrität.** Nur `RatingUnavailableError`
    (Transportfehler, 5xx) darf aufs Archiv zurückgreifen. Ein 4xx oder eine
    falsch geparste Antwort **muss** weiter laut scheitern: nach einem Relaunch
    kann beides Formatdrift oder eine Policy-Änderung sein, und die 42 Tage
    Rückgriff würden sie verdecken.
  - **Der Rückgriff reicht bis zum Vorabend des Spieltags, nicht hinein.**
    Regel 5 der Carry-forward-Bewertung lehnt ab, sobald ein **geplantes** Spiel
    in der Lücke liegt — nicht erst ein gespieltes. Am Spieltag scheitert der
    Lauf wieder fail-closed. Wer mehr verspricht, hat die Regel nicht gelesen;
    „Ergebnisse trotz alter Ratings" ist Weg B, nicht dies hier.
  - **Ein Lauf ohne Live-Rating archiviert nichts.** `appendSnapshot` wirft bei
    leeren Ratings, und das Archiv soll ohnehin nur enthalten, was clubelo
    veröffentlicht hat. Der Guard steht vor dem Aufruf, nicht darin.
  Dazu: `defaultFetchText` nennt jetzt URL und Ursache (vorher bloß Node's
  `fetch failed`) und wartet **30 s** statt undicis 300 — ein hängender Socket
  hat je Lauf fünf Minuten verbrannt. Grenzen 10–11 in `grenzfaelle.md`.
- **`--carry-forward-until` ist das Vorfalls-Instrument, kein Dauerzustand.**
  Je Vorfall neu gesetzt, mit begründetem Ablaufdatum, und **nach dem Vorfall
  wieder entfernt** — sonst steht ein abgelaufener Rest im Workflow, den der
  nächste Leser für Normalbetrieb hält. Aus `data.yml` entfernt am 2026-08-11,
  nachdem clubelo wieder alle 36 Klubs führte; nachgewiesen verhaltensneutral
  (Pre-Match-Datensatz beider Ligen mit und ohne Flag bitgleich, und bitgleich
  dem committeten). Die **42-Tage-Decke bleibt** — sie ist Code-Konstante in
  `carryForward.mjs`, nicht Teil der Flag. Begründung in
  `docs/verification/clubelo.md`.
- **CI: `test.yml` ist das Tor.** Läuft auf jedem Push und jedem Pull Request ohne
  Pfadfilter; der Deploy ruft dieselbe Datei per `workflow_call` als Vorbedingung
  auf, statt `npm test` erneut zu buchstabieren — eine Definition von „grün", die
  nicht auseinanderlaufen kann. Ein zweiter Schritt prüft die Zahl der
  übersprungenen Tests gegen `.github/workflows/expected-skips.json`; sie steht
  auf **0**, seit die Trainingsdaten committet sind. Muss sie sich ändern, dann
  dort, mit einer Zeile in `_history`, und in `docs/DEVELOPMENT.md`.
- **Codex-Review-Fixes stehen (2.3.2).** Vier Stellen, an denen es leicht wieder
  kaputtgeht:
  - **Zwei Testharnesses, klare Rollen.** Die SSR-Harness
    (`tests/harness/build.mjs`, `renderToStaticMarkup`) prüft Markup; die neue
    **Interaktionsschicht** (`tests/harness/interact.mjs`, jsdom +
    `react-dom/client` + echte Events + `React.act`) prüft Zustandswechsel,
    Fokus, Worker. Sie importiert React **vor** dem Vite-Build, weil `build()`
    `NODE_ENV=production` setzt und Reacts Prod-Build `act` weglässt. Der
    Szenario-Worker wird über sein exportiertes `handleMessage` synchron
    getrieben — jsdom hat keinen `Worker`.
  - **Seiten-Lokalzustand ist an den Datensatz gebunden.** `App.jsx` rendert die
    Seite mit `key={seasonId}-{league}`; ein Kontextwechsel **remountet** und
    verwirft Klubwahl, Spieltag, Verlauf-Ziel, Spiel-Zeugnis und alle
    Szenario-Overrides. Wer den Key entfernt, lässt ein 2014er-Szenario unter
    2026/27 weiterleben.
  - **`getOptionalJson` ist fail-loud.** Nur HTTP 404 → `null`; Netzfehler, 5xx
    und ungültiges JSON werfen und erreichen den sichtbaren Fehlerzustand. Ein
    beschädigtes `outlook.json` darf nie wieder als „Simulation liegt noch nicht
    vor" erscheinen. `getJson` (Pflichtdateien) wirft ohnehin.
  - **Der RATING_SIGMA-Kausalscan ist repo-weit.** `tests/causalScan.test.mjs`
    verbietet „Favorit … darum/weil … RATING_SIGMA/Streuung" in App-Quellen +
    README + Top-Level-`docs/` (nicht in den Briefen/Reviews/CLAUDE.md, die das
    falsche Muster als Protokoll zitieren) und testet sich selbst gegen einen
    konstruierten Verstoß. **Projektzustand lebt nur hier** in „Aktueller
    Zustand"; `DEVELOPMENT.md` verweist, hält keine eigene Statusliste. Bis
    Brief 35 galt: neuer Brief = Ketteneintrag **und** `docs/briefs/README.md`-Zeile
    im selben Commit. Seitdem kommen Pläne als Epic-Issues.
- **V1.2 steht.** Modellgüte-Seite, Live-Rating-Timeline mit der Frozen/Live-
  Gegenüberstellung, und „Wichtigstes kommendes Spiel" auf Übersicht und Spieltage.
  Vier Stellen, an denen das leicht kaputtgeht:
  - **Drei Provenienzen, nie stillschweigend gepoolt.** `modelQuality.mjs` gibt zu
    jeder gemischten Zahl eine `note` zurück; eine Ansicht, die die Zahl zeigt und
    die Note wegwirft, ist genau der Fehler, den §5.3 verbietet. Die Provenienz
    wird **je Klub** aufgelöst — 64 der 66 übertragenen Einträge betreffen nur
    einen der beiden Klubs.
  - **Der Rekombinationstest läuft in `simulateSeason` selbst**, vor dem Schreiben.
    Er ist exakt, nicht tolerant: jeder Lauf fällt in genau einen Ausgang. Schlägt
    er fehl, ist das Tallying falsch — keine Toleranz nachziehen.
  - **Die Live-Timeline liest den Index NACH dem Anhängen des Tagessnapshots.**
    Davor gelesen hinkt sie einen Lauf hinterher und schreibt bei jedem Lauf neu,
    was „commit only on change" bricht.
  - **`Card`s `when` schützt die Kinder nicht.** JSX-Kinder werden gebaut, bevor
    `Card` entscheidet — eine Karte, die in ein womöglich leeres Array greift,
    stürzt genau im leeren Zustand ab, den diese Version aushalten muss.
- **Die Karte „Rating-Verzögerung" aus §7 heißt jetzt „Rating-Aktualität".** Der
  alte Name versprach die Messung, dass das Elo träge folgt; die findet nicht
  statt, und §9 ordnet genau diese Behauptung als „reasoning, not measurement"
  ein. Definition und Begründung: `docs/METRIC_ADDENDA.md`.
- **V2a steht.** Die Szenarien-Seite ist die einzige mit interaktiven Werkzeugen
  (§10): Was-wäre-wenn, Beispielsaison, und der Solver „Was muss passieren?". Vier
  Stellen, an denen es leicht kaputtgeht:
  - **Der Solver garantiert konservativ, nie knapp.** Ein erschöpfendes Orakel auf
    kleinen Ligen zählt jede mögliche Vervollständigung durch und prüft, dass die
    Garantie **nie verletzt** wird — geprüft wird Solidität, nicht Minimalität. Die
    Property-Tests decken größere Ligen ab. Wer die Garantie „schärfer" macht,
    riskiert eine falsche Garantie; das ist §7 ausdrücklich verboten.
  - **Jede ausgegebene Hilfe-Kombination trägt ein maschinenprüfbares Zertifikat
    und ist teilminimal.** Die UI prüft das Zertifikat **selbst nach**, bevor sie
    es zeigt (`verifyHelpCertificate(result.__state, combo)`). Vollständigkeit der
    Suche wird nirgends behauptet oder getestet.
  - **Der Solver ist bei > 5 Spieltagen ganz abwesend**, nicht ausgegraut, nicht
    angeteast (§7). Beim Auguststart bleibt er monatelang unsichtbar — das ist
    richtig; die Tests sind sein Existenzbeweis. Keine Debug-Hintertür.
  - **Beispielsaison ist bitgleich ein Lauf der vollen Simulation** (`drawSeasonRun`
    baut dieselben Schlüssel). „Lauf #17 von 20 000" ist eine echte, reproduzierbare
    Stichprobe, keine frische Ziehung. `runCount` geht in keinen Schlüssel (§3).
- **Der Backfill-Trigger ist lückenbasiert, nicht „erster Lauf".** Nach einem
  degradierten Start (clubelo noch nicht erreichbar, kein Vorsaison-Snapshot) würde
  ein „nur beim ersten Lauf"-Tor den Vorsaison-Punkt für immer offen lassen — der am
  degradierten Lauf archivierte Tages-Snapshot lässt jeden späteren Lauf glauben, es
  sei fertig. Deshalb: was das Archiv an Pflichtterminen vermisst und clubelo jetzt
  liefern könnte, wird nachgeholt; fehlt nichts, wird keine Historie abgerufen. Das
  ist die BL2-Relaunch-Kante aus dem V2a-Brief.
- **§10 ist verfeinert (SZENARIEN_UX):** die Grenze läuft zwischen *analytischer*
  und *illustrativer* Interaktion, nicht zwischen Seiten. Was-wäre-wenn und der
  Solver (Eingaben, die Prognosen ändern) bleiben auf Szenarien; die Beispielsaison
  (zeigt nur, ändert nichts) sitzt auf Methodik. Der Quellwächter prüft auf
  `analyseRequirement`/`kind: "whatif"` außerhalb Szenarien, nicht mehr auf jedes
  interaktive Element. Die geteilte Vorhersage-Darstellung (`FixturePrediction`)
  steht an genau einer Stelle — What-if-„Simuliert" und Methodik-Schritt 2 zeigen
  dieselbe Komponente, nie eine zweite Kopie.
- **„Wie gerechnet?" ist eine Regel, nicht ein Einzelfall.** Jede Karten-Caption
  mit mehr als zwei Sätzen teilt sich in 1–2 sichtbare Sätze (die Antwort in
  Nutzersprache) plus den Methodikteil hinter der geteilten `Disclosure`
  (`components/Disclosure.jsx`, via `Card`s `method`-Prop). Nur `Disclosure.jsx`
  schreibt das rohe `<details>`; ein Quellwächter verbietet ein zweites. Kein
  per Test verankerter §4/§8-Wortlaut entfällt — er wandert höchstens hinter den
  Toggle, und `<details>` rendert ihn im DOM, sodass die Anker greifen. Neue
  Karten befolgen die Regel von Geburt an.
- **Ein Versions-Bump ist Tag + Release im selben Arbeitsgang.** `apps/public/
  package.json` wird je Release-Brief gebumpt (aktuell **2.6.5**, Release über
  V2b.1 + die Nachfixe 20–22 + den Chart-Ausbau; 2.3.1 = Achsentitel-Fix +
  Verlauf-Auswahl invertiert; 2.3.2 = Codex-Review-Fixes; 2.3.3 =
  Pre-Match-Defektfix, Brief 29; 2.3.4 = Nachholspiel-Freeze + Lockfile-Wächter,
  Brief 30; 2.3.5 = Timeline-Vollständigkeit, Brief 31; 2.3.6 = Bildfamilie,
  Brief 32; 2.4.0 = Halbserien-Paket, Brief 33 — Minor, weil es Funktion
  hinzufügt und das Artefaktschema erweitert; 2.5.0 = Entkopplung von Ergebnissen
  und Ratings, Brief 34; 2.5.1 = Modellgüte trennt Spiele, deren Rating frühere
  Ligaspiele fehlten, Epic #83 Punkt 3.3; 2.6.0 = Elo-Brücke im Betrieb, Epic #83;
  2.6.1 = die Brücke endet erst mit einem vollständigen clubelo-Stand, #97; 2.6.2 = die Live-Rating-Kurve ist
  fortgeschrieben, #86; 2.6.3 = die Live-Kurve hat einen Saisonstart, #100; 2.6.4 = die Zonen-Karte erklärt sich, #53;
  2.6.5 = die Texte tragen über den Saisonwechsel, Epic #108 Phase 3), dann ein Git-Tag
  `v<version>` und ein GitHub-Release mit 2–6 Zeilen deutschen Notes aus dem
  zugehörigen Brief bzw. Fix.
  **Jede deployte, nutzersichtbare Änderung erhöht mindestens die Patch-Version
  im selben PR; reine Doku-/CI-Änderungen nicht.** Damit ist „Footer behauptet
  X, deployt ist X+ε" strukturell ausgeschlossen, nicht fallweise entschieden.
  Ältere Stände werden **nicht** rückwirkend getaggt; die Historie beginnt bei
  2.1.0. Die Footer-Version (`__APP_VERSION__` aus `apps/public/package.json` via
  Vite-`define`) verlinkt auf `…/releases/tag/v<version>`.
  **Der Bump schließt den Lockfile-Gleichlauf im selben Commit ein**
  (`npm install --package-lock-only`): `npm ci` akzeptiert eine veraltete
  Workspace-Version in `package-lock.json` **stillschweigend** — kein Warnhinweis,
  kein falscher Build, nur ein dauerhaft falscher Eintrag.
  `pipeline/tests/lockfileVersion.test.mjs` bewacht das und testet sich gegen
  eine konstruierte Drift.
- **Chart-Infrastruktur ist geteilt und einfach-implementiert (CHART_AUSBAU §0).**
  `ChartTooltip` ist der einzige Schreiber von `.chart-tooltip`, `ChartLegend` der
  einzige von `.chart-legend`, `ChartInteractive` (`useActivePoint` + `HitAreas`)
  die einzige Zeiger/Touch/Tastatur-Schicht; ein Quellwächter verbietet zweite
  Schreiber, ein zweiter verbietet `<Chart>` ohne beschriftete Achse. Die
  fokussierbaren Hit-Rects tragen ihre Zusammenfassung als `aria-label` (Inhalt
  ohne Hover) und einen sichtbaren `:focus-visible`-Ring — nie `outline:none`.
  Neues neutrales Token `--zone-mid` fürs Mittelfeld-Band. Die zwei erlaubten
  Engine-Aggregationen (`zonePartition`, `cumulativeSeries`) sind rein und
  getestet; `nonCarriedScored` hält übertragene Ratings aus den Gütekurven wie
  aus den Gesamtwerten.
- **Die Übersicht ist ein Spaltenlayout (`card-columns`), kein Reihen-Grid.**
  Multi-Column stapelt Karten lückenlos (ein Grid richtet jede Reihe an der
  höchsten Karte aus). Die Leseordnung ist die Quellreihenfolge: Titelrennen →
  Wichtigstes Spiel → Abstiegskampf → Spannungsindex → Platzierungszonen, dann
  der Rest. Mobile ist eine Spalte in derselben Ordnung.
- **Keine Läufe-Auswahl mehr; alle Seiten lesen das kanonische 20 000er-Artefakt.**
  Der Header-Selector und die tote `useSimulation`/`simWorker`-Kette sind entfernt
  (Amendment B13 §2.4: real nie genutzt, „eine Simulation je Datenstand" wird ohne
  ihn wörtlicher). Der Web Worker dient nur noch den Szenarien
  (`scenarioWorker`/`useScenario`). Das Was-wäre-wenn rechnet fest mit **2 000
  Läufen** (B=20); die ersten 2 000 sind per Schlüsseldesign ein Präfix der
  kanonischen 20 000 (`runCount` in keinem Schlüssel, §3), der 3× größere
  Rauschboden steht in der Caption. Die Beispielsaison bleibt „von 20 000".
- **Farbe ist ein System aus Tokens, nie Sprenkel.** `--outcome-*` (welcher
  Ausgang, nie gut/schlecht), `--perf-*` (nur wo mehr=besser objektiv gilt —
  Leistung vs. Erwartung; **nicht** Szenarien-Deltas oder Wichtigstes Spiel, wo
  ein „+" auf Abstieg schlecht wäre), `--zone-*` (Tabellenzonen) und `--series-*`
  (Chart-Kurven). Ein Quellscan verbietet jedes Hex in Komponenten; Farbe steht
  immer neben dem Text, nie als alleiniges Signal. Die geteilten Komponenten
  (`FixturePrediction`, `WichtigstesSpiel`) tragen die Farbregel an einer Stelle.
- **Der Footer ist dreizeilig; die Parameter-Provenienz sitzt auf Methodik
  Schritt 4**, nicht im Footer (dort war sie Rauschen). Version aus `package.json`
  (gepflegt je Release-Brief, aktuell 2.6.5) plus Build-Stempel via Vite-`define`.
- **„Wahrscheinlichstes Ergebnis" heißt: innerhalb der wahrscheinlichsten Tendenz.**
  Das globale Modalergebnis ist fast immer ein Remis (Remis bündeln ihre Masse auf
  wenige Ergebnisse, Siege verteilen sie), was neben „Heimsieg 57 %" wie ein
  Widerspruch aussieht. `favouriteScoreline` in `model.mjs` ist die eine erlaubte
  Anzeige-Hilfsfunktion; Ties lösen sich über die kanonische Scoreline-Ordnung,
  keine neue Konvention. Anzeige und „Festsetzen"-Vorbelegung nutzen dieselbe
  Funktion über `FixturePrediction` — kein zweiter Anzeigepfad.
- **Die Rendertest-Harness baut je Prozess in ein eigenes `.out/p<pid>`.** node:test
  fährt Testdateien parallel; ein gemeinsames Ausgabeverzeichnis lässt zwei Vite-
  Builds einander mitten im Schreiben überschreiben — ein Wettlauf, der als
  sporadischer Fehlschlag auftaucht, sobald genug Dateien die Harness nutzen.
- **Tabs sind eine geteilte Komponente (`components/Tabs.jsx`), nicht zwei.** Die
  Was-wäre-wenn-Ergebnistabelle und „Direkte Duelle" konsumieren sie beide; nur
  `Tabs.jsx` schreibt die Rollen `tablist`/`tab`/`tabpanel`. Ein Quellwächter
  verbietet ein zweites `role="tablist"` anderswo. Vorwahl je Ort ist der
  interessanteste Tab (größter Effekt bzw. brisantestes Duell), damit die
  Schlagzeile ohne Klick sichtbar ist.
- **Prozentpunkte und Vorzeichen kommen aus format.js, nirgends handgerollt.**
  `pp(delta)` ist der eine signierte Pp-Pfad (echtes „−"), `points(value)` der
  unsignierte für Beträge (ECE, Verschiebung), `signed`/`signedInt` für Zahlen,
  `rating()` für Elo **ohne** Tausenderpunkt. Ein Quellscan verbietet das Literal
  „ Pp." und `? "+" :`-Vorzeichenpräfixe außerhalb format.js. `percent()` zeigt
  eine feste Nachkommastelle; die Randwert-Politik (0 %/100 % nur bei echt 0/1,
  sonst <0,1 %/>99,9 %) bleibt.
- **Restprogramm-Schwere ist Präsentation über den Engine-Mitteln.** Primär die
  Abweichung vom Ligamittel der Gegner (10–30-Punkte-Unterschiede um ~1670 sonst
  unlesbar), nach Schwere sortiert. **Vor dem 1. Spieltag verborgen**: solange
  jeder Klub Heim- und Auswärts-Restmenge gleich hat, trägt die Karte keine
  Spielplaninformation (nur Selbstausschluss-Arithmetik) — sie erscheint mit dem
  ersten gespielten Spiel.
- **Fließtextbreite kommt aus genau einem Token, `--measure-text` (~88ch).** Kein
  Fließtext-Element trägt eine eigene `max-width`; ein Quellscan erzwingt das.
  Reine Textkarten (`<Card textOnly>`) ziehen sich aufs Maß plus Padding zusammen,
  damit Text- und Kartenrand zusammenfallen — Karten mit Tabelle, Chart oder dem
  Beispielsaison-Raster behalten die volle Breite.
- **Kein Satz erklärt einen verlorenen Favoritensieg mit `RATING_SIGMA`.** Die
  Streuung bildet Unsicherheit über die *Stärke* ab, nicht den Spielzufall (§3
  wörtlich). Warum ein Favorit ein Spiel verliert, gehört zur Torziehung
  (Methodik Schritt 2), nicht zur Streuung (Schritt 1). Ein Test verankert den
  korrigierten Wortlaut, damit der falsche Kausalsatz nicht zurückkehrt.
- **Was-wäre-wenn rechnet nicht automatisch.** Eingaben (`overrides`) und der
  zuletzt gerechnete Stand (`committed`) sind getrennt; nur „Szenario rechnen"
  überträgt. Ein offenes Spiel zeigt seinen Zustand (`FixturePrediction`), nie ein
  0:0-Feld, das als Annahme gelesen würde; „Festsetzen" füllt mit dem
  wahrscheinlichsten Ergebnis vor. Das veraltete Ergebnis wird gedimmt, nicht
  versteckt.
- **Brief 16 steht (Presets · Freigeben · Duelle).** Vier Stellen, an denen es
  leicht kaputtgeht:
  - **Freigeben ist eine reine Datenstands-Transformation, kein Engine-Eingriff.**
    `scenarioFixtures(fixtures, overrides)` (in `lib/season.js`) baut die
    `modifiedFixtures` in der UI-Schicht: `released` → **beide** Tore entfernt,
    `fixed` → beide gesetzt, sonst unverändert. Die Fixture-Schlüssel bleiben
    datenstandsunabhängig, also gilt CRN gegen die unveränderte Basis weiter; ein
    Test zeigt, dass ein freigegebener Nachbar keinen anderen Spielausgang im
    selben Lauf verschiebt. Wer je nur *ein* Tor setzt, weckt den Halbdefiniert-
    Guard — deshalb immer beide.
  - **Genau ein neuer Engine-Export: `regionModal(dist, region)`.** Modalergebnis
    innerhalb einer benannten Region (`homeWin`/`draw`/`awayWin`), Ties über die
    kanonische Scoreline-Ordnung. `favouriteScoreline` delegiert darauf — **eine**
    Implementierung, per Test nachgewiesen. Kein zweiter Helper (kein
    `tendencyMasses` o. Ä.): die Massen liefert `predictMatch(...).tendency`.
  - **Die Preset-Logik ist rein und stapelt.** `computePreset(...)` in
    `lib/season.js` überschreibt nur den gewählten Bereich und trägt die übrigen
    Overrides unverändert durch; die Meldungszeile zählt festgesetzt/freigegeben/
    zurückgesetzt/unverändert. „Nur Überraschungen" = Modalergebnis der
    **unwahrscheinlichsten** Tendenz (kann das Remis sein), „Verein gewinnt alles"
    = Modalergebnis in der Siegregion *dieses* Klubs, „Verein verliert alles"
    (Nach-Brief-Ergänzung) spiegelbildlich die Niederlagenregion — beide über
    dieselbe `clubWins`/`clubLoses`-Verzweigung. „Zurücksetzen" (`reset`, früher
    „Neu auswürfeln" — irreführend, weil kein Zufall) macht den Bereich wieder
    simuliert; „Zufallsergebnis" (`random`, Nach-Brief-Ergänzung) würfelt
    **Elo-frei** je Team aus derselben neutralen Poisson (`rng` injizierbar →
    rein/testbar). Ein Spiel ohne eindeutiges Rezeptergebnis bleibt unberührt.
    **Auswahlstruktur (Nach-Brief-Umbau):** Verein ist ein eigenes **erstes
    Menü** („Alle Vereine" + Klubs) und ein *intersektierender Filter* über den
    Bereich — kein Bereich mehr. Der Bereich kennt daher kein „Verein" mehr
    (open/played/matchday/duels). `clubWins`/`clubLoses` erscheinen nur bei
    gewähltem Verein und nutzen genau diesen; ein zweites Vereinsmenü entfällt.
    `computePreset` bekommt `club` als Filter (null = alle).
  - **Duell-Hervorhebung aus einer Quelle.** `duelTargetsByFixture` (über die
    θ-Liste `duels()`) speist sowohl die Was-wäre-wenn-Liste als auch Spieltage;
    `DuelChip` ist die eine geteilte Komponente (höchstes Ziel im Chip, alle im
    `title`). Keine zweite Duell-Berechnung fürs Markieren.
- **Brief 17 steht (Szenario-Schlusstabelle · Anwenden & rechnen · LeagueTable).**
  Vier Stellen, an denen es leicht kaputtgeht:
  - **Eine `LeagueTable`, drei Konsumenten** (`components/LeagueTable.jsx`):
    Spieltage (nur Realspalten inkl. Tore/Diff), Tabelle & Prognose (+ erw. Pkt
    und 10–90-Band), Szenario-Schlusstabelle (+ Indikatorspalte). Zonenstreifen,
    Legende, geteilte Plätze und die ⚑-Flagge leben **einmal** dort; ein
    Quellwächter hält den Standings-Header (`>erw. Pkt<`) auf genau eine Stelle.
    Die Zeilen kommen bereits geordnet herein (Konsument wendet
    `orderWithinSharedRanks` an); der Zonenstreifen richtet sich nach der
    **Anzeigeposition**.
  - **Kein neues Engine-Rechnen.** Realspalten via `currentTable` auf
    `forecastCompletedSeason(...)`: eine **volle Schlusstabelle** — festgesetzt
    und gespielt zählen real, offene Spiele werden mit dem wahrscheinlichsten
    Ergebnis (`predictFixture(...).favourite.scoreline`) aufgefüllt (sonst wäre
    die Vorsaison-Tabelle fast nur Nullen — Nutzerkorrektur nach dem Brief).
    Deterministische Vervollständigung; die probabilistische Wahrheit bleibt in
    erw. Pkt/Band aus dem Szenariolauf. Der Worker reicht `points`/`basePoints`
    nur **durch**; ein Test zeigt: bei unverändertem Datenstand und gleicher
    Laufzahl ist `sim.points` bitgleich zu `outlook.points`.
    `forecastCompletedSeason` setzt auf `scenarioSeason` (fixed → gespielt,
    released → offen) auf und füllt danach die offenen Spiele.
  - **Der Indikator ist CRN-ehrlich.** `expectedShiftIndicator(points,
    basePoints)` vergleicht die Erwartungs-Reihenfolge des Szenariolaufs gegen
    die **gepaarte 2 000-Läufe-Basis** desselben Laufs — **nie** gegen das
    20 000er-Artefakt, sonst stünde Stichprobenrauschen als Pfeil in der Tabelle.
    Vor dem ersten Rechnen: Artefakt-Standardwerte, **keine** Indikatorspalte.
  - **Vorzeichenfarbe ist hier erlaubt — und nur hier.** Der Positions-Indikator
    („↑2"/„↓1"/„·" als Text plus Intensität plus `perfColor`) sitzt in
    `LeagueTable`, weil Aufsteigen für den Klub eindeutig gut ist. Das
    Delta-Färbeverbot der Wahrscheinlichkeits-Tabs (`Szenarien.jsx` trägt kein
    `perfColor`/`outcomeColor`) gilt unverändert; der Quellscan bewacht das.
  - **„Anwenden & rechnen" rechnet, Einzeländerungen nicht.** Der Preset-Button
    füllt UND startet den Lauf (`onApply` setzt `committed`); eine manuelle
    Änderung danach berührt nur `overrides`, dimmt und wartet auf „Szenario
    rechnen" — die No-Autorun-Regel aus dem UX-Brief bleibt.
- **V2b.1 (Historie ab 2011/12) steht seit 2.3.0 — ohne clubelo.** Brief 19 baut die
  Saisons 2011/12–2025/26 **allein aus den committeten Fit-Trainingsdaten**
  (`data/training/results/` + `data/ratings/training-elo/`, Pre-Match-Elo je Spiel)
  plus den G1-Relegationsdaten. Der clubelo-Trigger bleibt **unangetastet** und gilt
  weiter für **V2b.2 (vor 2011)**: clubelo-Relaunch live; Namensform-Wiederverifikation
  aller 36 Klubs bestanden; eigener Plan (#80). Keine clubelo-Historienabrufe.
  - **Phase 1 (Gates) gelandet:** Klub-Register `data/clubs.json` (51 Klubs, fail-closed
    via `pipeline/src/clubRegister.mjs`); Relegationsrecord `data/relegation.json`
    (15 Saisons ×2 Grenzen, streng validiert via `pipeline/src/relegation.mjs`,
    OpenLigaDB-verankert für 2024/25+2025/26); G2 in `docs/verification/dfl-spielordnung.md`
    (Tiebreak-Kette wird Saisonkonfiguration, keine unbelegte Konstanz-Behauptung
    für 2011–2018).
  - **Phase 2 (Rekonstruktion + Artefakte) gelandet:** `pipeline/src/reconstruct.mjs`
    (Treppenfunktion, Matchday-Label statt Kalender), `pipeline/src/buildHistorical.mjs`
    (+ CLI) erzeugt den vollen Dateisatz je Saison aus Training + Rekonstruktion,
    deterministisch, `buildCurrentOutlook`/`buildFrozenTimeline` wiederverwendet.
    **Historien-Artefakte 2011/12–2024/25 committet** (`data/seasons/2011..2024`);
    2025/26 bleibt der Live-Pipeline-Stand (bessere Provenienz). Champions-Guard-Test
    prüft jede committete Saison gegen den echten Meister. Regeneration ist bitgleich
    (2015 zeigte beim Voll-Batch keinen Diff). **Nur committen, nie im Cron.**
  - **Phase 3 (Saison-Dimension) gelandet:** Die Saison ist die zweite globale
    Dimension in `App.jsx` (State `season`, `null` = neueste; Wähler `SeasonSwitch`
    als Dropdown neben dem Liga-Toggle). Eine Archiv-Saison (≠ neueste) trägt die
    Markierung („· Archiv" am Wähler und in der Überschrift, „Abgeschlossene Saison"
    statt Datenstand); `ctx.isArchive` steht den Seiten zur Verfügung. **Live-Elemente
    rendern im Archiv nie** — Staleness, Config-Stempel, Carry-forward, „Saison beginnt
    in Kürze" sind hinter `isArchive` ausgeblendet; ein Rendertest zählt sie auf und
    beweist das Gate beidseitig.
  - **Phase 4 (Seitenverhalten + Ehrlichkeit) gelandet:** Übersicht wird im Archiv
    zur **Saisonbilanz** (`components/Saisonbilanz.jsx`: Ausgang/Zonen, Relegation
    aus `data/relegation.json`, unwahrscheinlichster Moment = Meister an seinem
    Titel-Tief, größte Überraschung = Surprisal-Max). Zwei verankerte
    Ehrlichkeitssätze in `lib/archive.js`: Retrospektiv-Label (Verlauf, §4.2) und
    In-sample-Pflicht (Modellgüte, §4.1) — beide hängen an der **Saison**, nicht an
    „ist Archiv“ (#106): am Trainingsfenster aus `season-params.json` bzw. daran, ob
    alle Pre-Match-Einträge `backfilled` sind; der Szenarien-Explainer bekommt den
    Archiv-Halbsatz „(hier: die Ratings vom Saisonende)". Heatmap verbirgt sich im
    Endzustand (`remainingCount === 0`). Annotationsstruktur: `config.annotation`
    (leer = rendert nichts, §5). `relegation.json` wird jetzt synchronisiert und in
    `ctx.relegation` geladen.
  - **Release 2.3.0 vereint V2b.1, die drei Nachfixe (FIX_ARCHIV_SZENARIEN,
    ARCHIV_DUELLE, DUELLE_ERGEBNISSE) und den Chart-Ausbau** in einem Tag +
    GitHub-Release; die Chart-Arbeit landete danach noch im selben Release.
- **Das Halbserien-Paket steht (2.4.0).** Fünf Stellen, an denen es leicht
  wieder kaputtgeht:
  - **Das Herbstmeister-Tally darf nie ziehen.** Es rankt je Lauf ein zweites
    Mal — die realen Ergebnisse bis zum Anker plus die in DIESEM Lauf schon
    gezogenen — und fasst keinen Zufallsstrom an. Das ist der Grund, warum der
    `ENGINE_VERSION`-Bump 1 → 2 **keine** bestehende Zahl bewegt:
    `packages/engine/tests/herbstmeister.test.mjs` vergleicht das ganze Artefakt
    mit und ohne Anker, und der Regenerationslauf über 2011–2025 hat es an
    echten Daten bestätigt (nur `engineVersion` und die neuen Felder änderten
    sich). Wer hier einen Uniform zieht, bricht CRN gegen jedes Artefakt.
  - **Der Anker ist Konfiguration, in beiden Ligen** (`herbstmeisterUntilMatchday`,
    §7b). 17 folgt aus 18 Klubs und 34 Spieltagen, nicht aus dem Fußball; fehlt
    das Feld, hat die Saison **keinen** Herbstmeister, statt 17 zu raten. Ein
    Test prüft für jede committete Saison `anchor === matchdayCount / 2`.
  - **Am Anker kann Platz 1 GETEILT sein, und das ist kein Fehler.** In der
    Hinrunde hat kein Paar zweimal gespielt, also endet die Spielordnung nach
    Tordifferenz und Toren, und Kriterium 6 gilt während der Saison nicht. Jeder
    Klub auf Platz 1 wird gezählt, damit gilt **Σ P = E[Klubs auf Platz 1] ≥ 1**
    — nie „= 1". `sharedProbability` steht daneben, damit die Summe erklärbar
    ist. Wer daraus eine Verteilung mit Summe 1 macht, erfindet einen Sieger.
  - **Eine Halbserien-Tabelle wird IMMER `inSeason: true` gerankt**, auch eine
    fertige (`halfSeasonTable`; Codex-Befund zu PR #47). `inSeason: false` gibt
    den direkten Vergleich frei, und den erlaubt die Spielordnung erst nach Hin-
    **und** Rückspiel — innerhalb einer Halbserie hat kein Paar zweimal gespielt.
    Die fertige Hinrunde `!complete` zu ranken trennte Klubs also über einen
    einbeinigen H2H, lautlos: die Tabelle sieht bloß entschieden aus. Schlimmer,
    sie widersprach dem Artefakt — das Engine-Tally rankt denselben Anker mit
    `inSeason: true`. Nur „Gesamt" behält die Vollständigkeitsregel, weil dort
    beide Beine wirklich gespielt sind. Zwei Tests halten das fest, einer davon
    stellt Engine-Tally und Seiten-Fakt direkt gegeneinander.
  - **Der Zustand „nach der Hinrunde" ist kumulative Vollständigkeit**, nicht
    „aktueller Spieltag > 17" (`halfComplete` in `lib/halbserie.js`, dieselbe
    Frage wie Brief 31, an die Saisondatei gestellt). Ein Nachholspiel aus
    Spieltag 12 hält die Hinrunde im Februar offen — Halbzeitbilanz und
    Herbstmeister-Fakt warten dann, und ein Rendertest fährt genau diesen Fall.
  - **Der Anker-Vergleich sagt, was seine Kurve hergibt** (`anchorSource`).
    Die §0-Formulierung „neue Ergebnisse und aktualisierte Ratings" gilt nur für
    die Live-Rating-Kurve; eine Archivsaison hat ausschließlich die eingefrorene,
    in der sich per Konstruktion kein Rating bewegt. Kurve und Satz werden
    deshalb an **einer** Stelle zusammen gewählt — getrennt gewählt ist genau
    der Weg, auf dem eine falsche Aussage in den häufigsten Fall gerät.
  Dazu: die Metriken der Engine liefern `{value, n, baseline, direction}`, kein
  Skalar — das Objekt zu formatieren rendert lautlos `NaN`. Ein Seiten-Scan auf
  `NaN` in `apps/public/tests/halbserien.test.mjs` bewacht das jetzt.
- **`pipeline/src/rebuildArtefacts.mjs` regeneriert eine abgeschlossene Saison
  offline.** Es rechnet Outlook und eingefrorene Timeline aus den Rating-Werten
  neu, die **diese Artefakte selbst protokollieren** (`ratings`,
  `frozenRatings`), und fasst `season.json`, `prematch.json` und `config.json`
  nicht an — die tragen Provenienz. Zuständigkeiten: 2011–2024 gehören
  `buildHistoricalCli.mjs` (rekonstruiert, kein `frozenRatings`-Feld — das
  Werkzeug verweist dorthin), 2025 diesem hier, die laufende Saison dem Cron
  (er wird verweigert, solange eine `timeline-live.json` daneben liegt). Nach
  einem `ENGINE_VERSION`-Bump hinkt die laufende Saison bis zum nächsten
  Cron-Lauf hinterher; das ist ein bekannter, selbstheilender Zustand und in
  `pipeline/tests/herbstmeisterArtefakte.test.mjs` benannt statt wegbehauptet.
- **Ergebnisse und Ratings sind zwei Kanäle (2.5.0, Brief 34).** Vier Stellen,
  an denen sie leicht wieder zusammenwachsen:
  - **`data.yml` fasst clubelo nicht an — und der Backfill auch nicht.** Der Lauf
    trägt `--no-ratings-fetch`; das ist die eine Zeile, die einen clubelo-Ausfall
    von den Ligaergebnissen fernhält. Der **History-Backfill** hängt am selben
    Schalter (Codex-Befund zu PR #51): er ist der schwerste clubelo-Aufrufer im
    Repo — eine volle Klubhistorie je Klub — und lief zunächst weiter, hätte den
    Ergebnislauf also genau dann in den Ausfall gezogen, wenn dem Archiv ein
    Pflichttermin fehlt. Der Wächter prüft „nicht ein einziges Mal" über die
    **Aufrufzahl**, nicht über einen werfenden Stub: `backfillSnapshots` fängt
    Abruffehler je Klub in `gaps`, ein bloß werfendes `fetchText` wird also
    geschluckt und beweist nichts. `pipeline/tests/entkopplung.test.mjs` bewacht sie zusammen mit den
    drei anderen Gliedern (Ratings-Job vorhanden, disjunkte `git add`-Pfade,
    **getrennte `betrieb`-Kanäle**) und testet sich gegen jedes einzeln
    gebrochene. Ein gemeinsamer Kanal wäre der stillste Rückfall: alles liefe,
    und ein roter clubelo färbte wieder den Ergebnis-Melder.
  - **Der Rückgriff nimmt Vollständigkeit vor Aktualität.**
    `newestCompleteSnapshot` überspringt einen neueren Snapshot, der nicht jeden
    Klub führt — die Lehre aus dem Fünf-Klub-Snapshot. Deckt keiner alle ab,
    scheitert der Lauf, statt auf einem Loch zu rechnen. Seine Sortierung ist
    eine **totale Ordnung, ausgedrückt durch `supersedes` selbst** — nicht durch
    eine zweite Kopie der Präzedenz. Der erste Entwurf war nicht antisymmetrisch
    und überließ die Reihenfolge der Sortierimplementierung; in der Wirkung
    harmlos, in der Art genau der Determinismus-Defekt, den die
    `supersedes`-Notiz oben meint.
  - **Auf dem Ergebnispfad wird nichts archiviert und nichts „live" genannt.**
    Das Archiv enthält, was clubelo veröffentlicht hat; die Klubs tragen
    `archived` mit dem echten Datum. `--carry-forward-until` bleibt davon
    unberührt — es ist der Vorfallschalter für einen Klub, den clubelo nicht mehr
    führt, ein anderer Fall und kein Ersatz.
  - **Die Statuszeile ist die Bedingung, nicht die Zugabe.** Weg A (nur die
    Schreibbarriere spalten) bleibt verworfen, weil die spielplanbasierte
    Warnung dann verstummt, wenn sie gebraucht wird. `ratingStatus` ist frisch
    **bis einschließlich gestern** — clubelo veröffentlicht tagesgenau, und
    „gestern" als veraltet zu melden hieße täglich Alarm. Die Warnung sagt
    ausdrücklich mit, dass Ergebnisse und Tabelle aktuell sind; ohne diese
    Hälfte misstraut der Leser der Tabelle gleich mit. Und sie bleibt eine
    Aussage über die **Daten**, nie über den Workflow.
- Das README beschreibt die App; alles Entwicklerische steht in
  `docs/DEVELOPMENT.md`. Code GPL-3.0 (`LICENSE`); committete OpenLigaDB-Daten
  ODbL; committete clubelo-Daten unter `data/ratings/` **nicht** ODbL, sondern
  unter der Erlaubnis vom 2026-07-23. Drei Lizenzlagen, nicht vermischen.
  Die archivierten Snapshots werden dafür **nicht** nachträglich umgeschrieben —
  sie sind unveränderlich; die Lizenzlage steht im README und in
  `docs/verification/clubelo.md`.

## Fallen, die hier schon Zeit gekostet haben

- **Literale NUL-Bytes machen eine Quelldatei für `grep` unsichtbar.** `rng.mjs` trug
  vier davon als Schlüsseltrenner; die Datei lief einwandfrei, aber jede Suche über das
  Repo hat sie **stillschweigend übersprungen** — auch eine Prüfung, die genau einen
  ihrer Exporte bestätigen sollte. Der Trenner selbst ist richtig (NUL kann in keiner
  Klub- oder Spiel-ID vorkommen, sonst wären die Schlüssel mehrdeutig); er muss nur als
  Escape-Sequenz geschrieben werden. `packages/engine/tests/sourceHygiene.test.mjs`
  bewacht das jetzt. Wenn `file <datei>` „data" statt „JavaScript source" sagt, ist das
  der Grund.
- **Deutsche Anführungszeichen in JS-Strings.** `"„Text""` beendet den String zu früh;
  schließend gehört `“`. Trifft Testnamen und Berichtstexte. Der Render-Test hat es
  einmal in einer Caption gefunden, wo es nur *falsch aussah* statt zu brechen.
- **OpenLigaDBs `shortName` ist kein stabiler Schlüssel.** Am 2026-08-22 wurde
  aus `Schalke` mitten in der Saison `S04`, und jeder Lauf starb an der
  Klubauflösung — vor clubelo, vor allem anderen. Die Reparatur ist ein
  ALIAS-Eintrag, **nicht** ein neuer MAP-Eintrag: `clubId` ist der Schlüssel
  jedes Artefakts (allein 51 Vorkommen in einer `outlook.json`), des
  Rating-Archivs und jedes Pre-Match-Eintrags. Folgt die Identität der
  Umbenennung, entsteht ein zweiter Klub neben dem ersten — genau der stille
  Fehler, den §5.2 meint. Fail-closed hat hier funktioniert: ein blockierter
  Lauf statt eines gespaltenen Klubs. Wer den nächsten solchen Fall sieht,
  ergänzt ALIAS und ändert nie die `clubId`.
- **Die Heimrecht-Regel der Relegation liest sich falsch herum.** „Weniger spielfreie
  Tage vor dem Hinspiel" heißt: Der **Zweitligist** hat das Heimrecht im **Rückspiel**,
  weil sein 34. Spieltag auf den Sonntag nach dem Bundesliga-Samstag fällt. Gegen die
  DFL-Aussage und die gesamte Historie seit 2008/09 geprüft
  (`docs/verification/dfl-spielordnung.md` §4.5.1); ein Test hält den Normalfall fest,
  weil beide Richtungen plausibel aussehen.
- **Grid-Spuren brauchen `minmax(0, 1fr)`.** Ohne das bläht ein breites Kind die Spalte
  auf und die Seite scrollt auf dem Handy seitlich.
- **Der Node-Pin in den Workflows muss die `engines` optionaler nativer Bindings
  erfüllen.** npm überspringt eine optionale Abhängigkeit mit verfehlter Bedingung
  **stillschweigend**; der Build stirbt dann mit `MODULE_NOT_FOUND` weit entfernt von der
  Ursache.
- **Der Echtdaten-Ranker-Test ist weniger trennscharf, als er aussieht.** Keine der 22
  Saisons brauchte Kriterium 3 oder höher — die H2H-Logik deckt nur `ranking.test.mjs`
  ab. Steht so im Test; die Aussage nicht überdehnen.
- **Jede neue Datums- oder Zustandsgrenze bekommt im selben PR ihre Zeile in
  `docs/verification/grenzfaelle.md` samt Randtests.** Die Tabelle ist eine
  wachsende Methode, keine abgehakte Liste — ohne diese Pflicht ist sie in drei
  Briefen genau das, was sie verhindern soll: unvollständig. Die Fälle sind
  immer dieselben: darunter, genau darauf, darüber — und bei Zeitgrenzen
  zusätzlich, was passiert, wenn sich der verglichene Wert nachträglich bewegt.
  Hat die Grenze mehrere Konsumenten, wird die Gleichheitskante an jedem geprüft.
- **Ein Test auf die laufende Saison darf keine vergängliche Eigenschaft
  behaupten — er hält sonst den Deploy an.** `modelQuality.test.mjs` prüfte
  `counts["carried-forward"] > 0` gegen `data/seasons/2026/bl1/prematch.json`,
  geschrieben, als Bayern und Stuttgart auf übertragenen Ratings liefen. Das
  las sich wie eine Abdeckungsprüfung und war ein Wetterbericht: als clubelo
  beide Reihen wieder führte, leerte sich die Gruppe und der Test fiel. Weil
  `test.yml` das Deploy-Tor ist, starben daran **vier Deploys in Folge** — das
  Repo committete zwei Tage lang richtige Daten, während die Seite den Stand
  vom 2026-08-08 auslieferte (2. Liga: 6 statt 9 Spiele, 18 Klubs als ⚑
  markiert, obwohl längst alle wieder live waren). Die Trennlinie: gegen die
  laufende Saison sind **strukturelle** Zusicherungen erlaubt (jede vorkommende
  Provenienz ist eine bekannte; jedes Fixture ist vorhersagbar; das Artefakt ist
  aus seinen Eingaben reproduzierbar), **Aussagen über vergängliche Zustände
  gehören an konstruierte Eingaben**, wo der Zustand uns gehört. Verwandt mit
  dem Punkt unten, aber eigenständig: dort ist die *Bedingung* falsch, hier die
  *Datenquelle*.
  **Dreimal passiert.** Am 2026-08-28 hat der Cron das erste BL1-Ergebnis
  committet, und der Deploy starb an zwei Tests, die die *laufende* Saison
  **positionsweise** lasen. Beide Muster sind neu und lohnen den eigenen Namen:
  `SEASON.fixtures[1]` als „irgendein anderes Spiel" kollidierte mit
  `fixtures.find(offen)`, sobald genau das erste Spiel gespielt war (zwei
  identische IDs, der Test prüfte sich selbst weg); und
  `deltas.meister[clubs[0].clubId]` zog eine willkürliche Stichprobe, deren
  Zweig — `floor > 0` oder der Nullfall — davon abhing, wie viel gespielt war.
  Ein Zweig, der von den Daten ausgewürfelt wird, wird dort geprüft, wo er
  wohnt (`reportDelta` direkt), nicht aus einer Simulation gefischt.
  Ein Sondenlauf mit zwei Spieltagen und danach mit voller Hinrunde fand
  **drei weitere** derselben Klasse; alle sind auf konstruierte Zustände
  umgestellt. Übrig bleibt beim Sondieren genau ein Fehlschlag, und der ist
  richtig: das Reproduktionstor („das Artefakt ist aus seinen Eingaben
  reproduzierbar") **muss** scheitern, wenn man `season.json` ohne
  `outlook.json` verändert.
  **Deshalb gibt es dafür einen Ort:**
  `apps/public/tests/harness/seasonStates.mjs` (`preSeason`, `separated`,
  `withPlayed`) nimmt die **Form** der committeten Saison und setzt den
  **Zustand** im Test. Am 2026-08-15 trennte der 2. BL2-Spieltag die Klubs, die
  Caption „Reihenfolge der Prognose" verschwand korrekt — und drei Deploys
  starben an einem Test, der den geteilten Tabellenplatz für einen Dauerzustand
  hielt. Ein Probelauf mit versuchsweise gespieltem 1. BL1-Spieltag fand
  **sechs weitere** derselben Klasse in fünf Dateien; alle sind umgestellt. Wer
  einen neuen Test gegen `data/seasons/2026/**` schreibt, prüft zuerst, ob die
  Behauptung den nächsten Spieltag überlebt — die Sonde dafür ist billig
  (Spieltag einspielen, Suite laufen lassen, Datenstand zurücksetzen).
  **Auch „2026 ist die laufende Saison“ ist so eine Behauptung** (2026-12-23):
  14 Tests brauchten offene Spiele oder kommende Duelle aus dem committeten
  Stand und hätten den Deploy am letzten Spieltag im Mai angehalten. Gefunden hat
  sie die Generalprobe des Saisonwechsels. Zu einem konstruierten Zustand gehört
  die passende Prognose: `outlookFor` im selben Harness rechnet sie.
  **Auch eine statistische Schwelle ist so eine Behauptung** (2026-09-06):
  `whatif.test.mjs` verlangte, dass beim Festsetzen eines Mittelfeldspiels
  über 60 % der Zellen „unverändert" lesen — kalibriert im August, gefallen bei
  64/108 = 59,3 %. Am Rauschboden hatte sich nichts geändert, nur war mehr
  Fußball gespielt: je determinierter die Tabelle, desto mehr Zellen bewegen
  sich über den Boden. Die Datei rechnet jetzt auf `preSeason(SEASON)` — jede
  ihrer Aussagen betrifft die **Engine** (CRN, 2·SE-Boden) und keine braucht ein
  gespieltes Spiel; der Abstand zur Schwelle liegt damit bei 91,7 % statt bei
  0,7 Prozentpunkten.
- **`**` und `Math.pow` sind zwischen Node-Versionen nicht bitstabil.** Gemessen
  am 2026-12-23: V8s pow liefert unter Node 22 (CI) und Node 24 (lokal) im
  letzten Bit verschiedene Werte, `Math.exp` dieselben. Ein Test, der lokal
  bitgleich war, fiel in der CI um ein ulp. Wer eine bitgleiche Zusage macht,
  schreibt `10 ** x` als `Math.exp(x * Math.LN10)` und `r ** 2` als `r * r` —
  und prüft die Zusage unter der Node-Version der Workflows
  (`npx -y node@22.23.1 …`), nicht nur unter der eigenen.
- **Tests aus der Anforderung schreiben, nicht aus der Implementierung.** Die
  Freeze-Bedingung aus Brief 30 hatte eine volle Testrunde, war grün und war
  falsch: getestet wurde die Bedingung, die gebaut worden war, statt der Fälle,
  die sie treffen muss — Verlegungen kamen darin schlicht nicht vor. Dieselbe
  Verwandtschaft wie „durch die Seite testen, nicht unterhalb des Wächters", nur
  eine Ebene früher, im Entwurf. Die Fundklasse kam **zweimal von fremden Augen**
  (der verworfene Fenster-Entwurf zu Brief 29, die Freeze-Bedingung zu Brief 30);
  beide Male las sich der Begründungskommentar plausibel und die Konsequenz war
  verkehrt. Wer eine Bedingung ändert, listet zuerst die Fälle auf.

## Ehrlichkeit (§8) — gilt für Code, Captions und Commit-Messages

Ein Nullbefund ist „kein messbarer Vorteil", nie „gibt es nicht". Keine kausale Aussage
über die Geisterspielsaisons. Keine Präzisionszahl aus den per-match-Intervallen des
Labs. Wo eine Auswertung in-sample ist oder auf `backfilled`-Ratings beruht, muss das
dranstehen — Modellgüte darf die beiden Provenance-Gruppen nie stillschweigend mischen.
