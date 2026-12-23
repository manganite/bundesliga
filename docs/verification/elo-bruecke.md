# Elo-Brücke: Ligaergebnisse fortschreiben, solange clubelo schweigt

Gemessen am **2026-10-30**. Reproduzierbar, offline und ohne Netz:

```bash
node pipeline/src/eloBridgeStudy.mjs              # Anker nach Spieltag 1
node pipeline/src/eloBridgeStudy.mjs --anchor-matchday 5
```

Das Skript liest nur committete Daten (`data/training/results/`,
`data/ratings/training-elo/`) und schreibt nichts.

## 1 · Anlass

Der letzte archivierte clubelo-Snapshot ist vom **2026-08-31**. Seitdem ist
`ratings.yml` durchgehend rot (Issue #60). Am 2026-10-30 antwortet
`api.clubelo.com` mit **HTTP 502**, die Website zeigt eine Cloudflare-Prüfseite.
Nachfragen auf X, auch von Dritten, sind bisher ohne konkrete Antwort geblieben.
Ein Termin ist nicht bekannt.

Seit Brief 34 erreichen die Ergebnisse die App trotzdem. Die Prognose rechnet
aber mit Ratings, die sich seit acht Wochen nicht bewegt haben: BL1 ist bis
Spieltag 7 gespielt, BL2 bis Spieltag 9.

Eine fertige Ersatzquelle gibt es nicht. FiveThirtyEight SPI ist eingestellt,
beyondELO bewertet nur Europapokalspiele, Opta-Rankings haben eine andere Skala
und keine geklärte Lizenz. Bibliotheken wie `soccerdata` und `penaltyblog`
fragen dieselbe clubelo-API ab. Eine fremde Skala hieße außerdem neu fitten
(Prozess B): Heimvorteil, BL2-Deltas und `ELO_PER_GOAL` sind auf clubelo-Werte
kalibriert.

Die Frage war deshalb: Wie gut folgt eine **Brücke** der echten clubelo-Reihe?
Die Brücke startet beim letzten echten Wert und schreibt nur aus den
OpenLigaDB-Ligaergebnissen fort.

## 2 · clubelos Update-Regel, aus den Daten geschätzt

Für jedes Ligaspiel 2011/12–2025/26 beider Ligen liegt das clubelo-Rating
beider Klubs vom Vortag vor. Die Differenz zum Wert vor dem nächsten Ligaspiel
ist die beobachtete Änderung. Sie enthält aber auch Pokal- und Europapokalspiele
dazwischen.

**Sauber** heißt hier: Die Änderungen von Heim- und Gastklub heben sich auf
0,01 Elo genau auf. Dann lag bei keinem der beiden ein anderes Spiel dazwischen.
Das trifft auf **4142 von 8910** Spielen zu, die ein Folgespiel haben. Nur 33
weitere liegen zwischen 0,01 und 0,05; die Schwelle schneidet also keine
nennenswerte Gruppe ab.

Was die sauberen Spiele zeigen, ohne angenommene Form:

- Die Änderung hängt von der **Tordifferenz** ab, nicht vom Ergebnis. Bei
  |Elo-Differenz| < 40 bringen 1:0, 2:1 und 3:2 je etwa +6,6 und 0:0, 1:1 und
  2:2 je etwa −1,5 für den Heimklub.
- Sie fällt gleichmäßig mit dem Elo-Abstand.
- Ein Remis zwischen Gleichstarken kostet den Heimklub Punkte, die Erwartung
  enthält also einen Heimvorteil.

Die Form, die das trägt:

```text
Δ = K · w(g) · (S − E(dr + H))      E(x) = 1 / (1 + 10^(−x/400))
w(0) = 1,  w(g) = a · √g  für g ≥ 1
```

| Parameter | Wert (alle sauberen Spiele) |
|---|---|
| K | 19,83 |
| a | 0,807 |
| H | 57 Elo |
| Restfehler (RMSE) | **0,52 Elo je Spiel** |

**Das ist eine Schätzung, nicht clubelos Formel.** Sie ist nirgends gegen eine
Veröffentlichung des Betreibers geprüft. Den √g-Verlauf zeigen die Daten selbst:
Frei je Tordifferenz geschätzt liegen die Gewichte bei 0,815 / 1,142 / 1,389 /
1,595 / 1,790, und 0,815·√g liefert 0,815 / 1,153 / 1,412 / 1,630 / 1,822.

**Der Heimvorteil ist nicht konstant.** Je Saison geschätzt liegt er zwischen
42 (2020/21, Geisterspiele) und 70. Mit dem Saisonwert sinkt der Restfehler auf
0,36–0,69. clubelo führt den Heimvorteil offenbar dynamisch. Ob er je Land oder
je Liga geführt wird, geben diese Daten nicht her. Hier geschätzt ist er
gemeinsam über BL1 und BL2.

## 3 · Rückwirkender Test

Für jede Saison 2012/13–2025/26:

- **Anker:** der echte clubelo-Wert jedes Klubs vor seinem ersten Spiel nach
  Spieltag 1. Das entspricht der heutigen Lage: Der Snapshot vom 31.08. liegt
  nach dem 1. BL1-Spieltag.
- **Brücke:** ab dort nur Ligaergebnisse, mit der Regel aus §2.
- **Kein Blick in die Zukunft:** K und a sind **ohne** die getestete Saison
  gefittet, H nur auf der **Vorsaison**.
- **Vergleich:** eingefrorene Ratings, also der heutige Betrieb.
- **Gemessen** wird an jedem späteren Spiel gegen den echten clubelo-Wert.

Das Modell verwendet nur die **Elo-Differenz** (`eloToLambdas` in
`packages/engine/src/model.mjs`: `eloHome − eloAway + HOME_ADV`). Maßgeblich
ist deshalb die Spalte „Differenz". Das absolute Niveau eines Klubs geht nicht
in die Prognose ein.

Mittlerer absoluter Fehler in Elo, beide Ligen:

| Spieltag | Klub: Brücke (Mittel / p90) | Klub: eingefroren (Mittel / p90) | **Differenz: Brücke** | **Differenz: eingefroren** |
|---|---|---|---|---|
| 5 | 4,2 / 10,1 | 13,5 / 28,2 | **2,7** | **17,4** |
| 10 | 11,6 / 28,4 | 24,0 / 48,4 | **5,2** | **29,9** |
| 15 | 14,3 / 28,7 | 30,0 / 62,2 | **5,9** | **37,9** |
| 20 | 15,3 / 34,9 | 33,4 / 70,7 | **6,3** | **46,1** |
| 25 | 15,1 / 29,6 | 36,7 / 74,9 | **6,7** | **49,7** |
| 30 | 13,7 / 28,7 | 38,7 / 79,6 | **7,4** | **52,5** |
| 34 | 15,6 / 31,6 | 40,3 / 82,1 | **7,6** | **54,1** |

Fehler der Elo-Differenz am 34. Spieltag, Spanne über die 14 Saisons:

| Liga | Brücke | eingefroren |
|---|---|---|
| BL1 | 6,5–16,5 | 27,3–89,9 |
| BL2 | 2,8–6,8 | 27,9–73,0 |

Die Einzelwerte je Saison gibt das Skript aus.

**Lesart:**

- Nach zehn Spieltagen liegt die Brücke bei der Differenz rund **sechsmal
  näher** an clubelo als der eingefrorene Stand.
- In der BL2 bleibt sie über eine ganze Saison unter 7 Elo.
- In der BL1 ist der Fehler etwa doppelt so groß.
- Beim absoluten Klubniveau wächst der Fehler bis etwa Spieltag 15 und bleibt
  dann bei etwa 15. Das passt zu Europapokal- und Pokalpunkten, die clubelo
  verbucht und die Brücke nicht kennt. Gemessen ist diese Zuordnung **nicht**:
  Der Unterschied zwischen BL1 und BL2 legt sie nahe, zerlegt ist er nicht.

**Grenzen der Messung:**

- Die Anker sind echte clubelo-Werte. Ein Anker, der selbst schon veraltet ist,
  kommt im Test nicht vor.
- Die Tests decken 2012–2025 ab. Ob clubelo nach dem Relaunch dieselbe Regel
  rechnet, ist unbekannt. Es wird sich erst am ersten neuen Snapshot zeigen
  (§5).

## 4 · Quellen für Pokal und Europapokal

**DFB-Pokal: Ergebnisse vorhanden, nur ein Teil verwendbar.**

- OpenLigaDB führt den Pokal mit **63 von 63** Spielen je Saison für
  2011/12–2025/26 (abgerufen am 2026-10-30).
- Die Daten werden von der Community gepflegt. Das **Kürzel wechselt** je
  Saison (`dfb11`, `dfb12`, `dfb2013` … `dfb2022`, ab 2023 `dfb`).
- Die Ergebnisarten sind **uneinheitlich benannt**, mit wechselnden
  `resultTypeID`s: „Nach 90 Minuten", „nach Verlängerung", „Verlängerung",
  „Nachspielzeit", „Elfmeterschießen". Was „Endergebnis" meint, unterscheidet
  sich zwischen den Saisons.
- 2026/27 hat bisher **48 Spiele**. **17** davon sind zwischen zwei Klubs, die
  ein Rating haben (4 in Runde 1, 13 in Runde 2). **31** sind gegen
  unterklassige Gegner ohne Rating; die lassen sich ohne geratenen Wert nicht
  verbuchen.
- Offen: Wie clubelo Pokalspiele gewichtet und wie es Verlängerung, Elfmeter
  und den neutralen Finalort behandelt. Das lässt sich an den
  **nicht-sauberen** Intervallen aus §2 messen, sobald die Pokalergebnisse
  fail-closed geparst sind. Gemacht ist es nicht.

**Europapokal: nicht verwendbar.**

- OpenLigaDB führt die Champions League 2026/27 (`ucl`, 144 Spiele, 54
  beendet). Europa League und Conference League waren unter den naheliegenden
  Kürzeln nicht zu finden.
- Entscheidend sind aber die **Gegner-Ratings**. Das Archiv hält nur die 36
  deutschen Klubs. Die volle Tages-CSV vom 31.08., die alle europäischen Klubs
  enthielt, ist nicht archiviert. Ein Europapokalspiel zu verbuchen hieße, das
  Rating des Gegners zu raten.

## 5 · Was beim Wiederkommen von clubelo passiert

- Der erste neue clubelo-Snapshot ist der Abgleich. Er zeigt den tatsächlichen
  Fehler der Brücke unter echten Bedingungen.
- Er zeigt auch, ob die Regel nach dem Relaunch noch gilt. Gilt sie nicht,
  steht das hier mit Datum. Es ist dann kein Grund, die Brücke nachträglich zu
  korrigieren: Ihre Werte waren Schätzungen und als solche gekennzeichnet.

## 6 · Befund am Rand: zwei Monate alte Ratings heißen „contemporaneous"

Stand 2026-10-30 stehen in `prematch.json` **108 gespielte Partien** (54 je
Liga) auf dem Snapshot vom 31.08., alle mit `provenance: "contemporaneous"`.
Formal stimmt das: Der Snapshot wurde vor dem Anstoß beobachtet, das ist die
Definition. Brief 34 hat die Regel bewusst so gelassen („ein gestriger
Snapshot für ein heutiges Spiel **ist** contemporaneous").

Einen Ausfall über acht Wochen hatte diese Regel nicht im Blick. Modellgüte
mischt diese Partien heute mit wirklich zeitnahen. Die Einträge sind
eingefroren und werden **nicht** umgeschrieben. Das Alter des Snapshots lässt
sich aber aus vorhandenen Feldern ablesen (`snapshotEffectiveAt` gegen
`kickoff`). Was daraus folgt, entscheidet der Brief.

## 7 · Die Parameter der Saison 2026/27 (2026-12-23)

Mit Punkt 1.1 des Epics #83 rechnen Studie und Pipeline über **eine**
Implementierung (`pipeline/src/eloBridge.mjs`); die Schätzprozedur liegt in
`pipeline/src/eloBridgeFit.mjs`. Die Ausgabe der Studie ist dabei Zeichen für
Zeichen gleich geblieben.

| Parameter | Wert | Geschätzt auf |
|---|---|---|
| K | 19,8324 | allen 4142 sauberen Ligaspielen 2011–2025 |
| a | 0,8066 | ebenso |
| H, BL1 | 44 | den sauberen Spielen der BL1 2025/26 |
| H, BL2 | 41 | den sauberen Spielen der BL2 2025/26 |

H ist **je Liga** und auf der **Vorsaison** geschätzt, genau wie im
rückwirkenden Test (§3), und bleibt die Saison über fest (Brief 35 §2).
`pipeline/tests/eloBridge.test.mjs` rechnet alle vier Werte aus den committeten
Trainingsdaten nach.

## 8 · Im Betrieb (2026-12-23, Release 2.6.0)

Seit Punkt 4.1 des Epics #83 trägt `data.yml` den Schalter
`--elo-bridge-until 2027-06-30`.

**Zwei Befunde haben den Brief beim Bau korrigiert:**

- **Der Anker ist inhaltlich ein Vorsaison-Stand (#85).** clubelo hat ab dem
  09.08. täglich neu datierte Snapshots mit dem Inhalt `70469cbfef058681`
  geliefert. Keines der 36 Ligaspiele bis zum 31.08. ist darin verbucht.
  „Verbucht wird ab dem Ankerdatum“ (Brief 35) hätte sie alle verloren. Der
  Start steht deshalb ausdrücklich in `data/elo-bridge.json` (ab dem
  Saisonstart 2026-08-07), der Anker ist über seinen Inhalt benannt, und
  `pipeline/tests/eloBridgeConfig.test.mjs` rechnet den Beleg nach
  (Entscheidung D5).
- **Damit ist auch §6 zu klein.** Nicht 108, sondern **252 von 270** gespielten
  Partien (BL1 117/126, BL2 135/144) rechneten auf einem Rating, dem frühere
  Ligaspiele fehlten, bis zu 15 je Klub. Modellgüte trennt seit 2.5.1 danach,
  nicht nach Kalendertagen (D3 geändert). Eine Kalenderschwelle hätte jede
  Länderspiel- und Winterpause als veraltet markiert: Gemessen am Archiv
  2025/26 bleibt clubelos Inhalt dort 11–18 Tage gleich, ohne dass etwas fehlt.

**Der erste Lauf auf echten Daten** (Probelauf auf einer Kopie von `data/`,
Ergebnisse bis 2026-12-20, Code von 2.6.0):

- Verbucht: 126 BL1- und 144 BL2-Spiele, also alle gespielten. Nichts
  archiviert. Offene Fixtures bekommen `bridged`-Einträge (BL1 180, BL2 162);
  gespielte bleiben, wie sie sind.
- Elo-Verschiebung gegen den Anker, im Mittel 28 (BL1) bzw. 31 (BL2) Punkte je
  Klub. Am stärksten:

  | Liga | Klub | Elo |
  |---|---|---|
  | BL1 | Elversberg | +51 |
  | BL1 | Gladbach | −65 |
  | BL2 | Hertha | +112 |
  | BL2 | Karlsruhe | −63 |

- Die größten Änderungen der Prognose:

  | Ziel | Klub | vorher | nachher |
  |---|---|---|---|
  | Meister | Bayern | 63,2 % | 53,1 % |
  | BL1-Abstieg | Union Berlin | 42,0 % | 55,8 % |
  | BL1-Abstieg | Gladbach | 39,9 % | 54,6 % |
  | Aufstieg | Hertha | 80,7 % | 93,4 % |
  | Aufstieg | Magdeburg | 26,5 % | 44,1 % |

**Die Live-Rating-Kurve (#86, 2.6.2).** Ihre Punkte lasen das Archiv und
wiederholten deshalb die eingefrorene Kurve; der Abstand (höchstens 3
Prozentpunkte) war Simulationsrauschen. Seit 2.6.2 rechnet jeder Punkt auf
Ratings, die bis zu seinem Spieltag fortgeschrieben sind. Die 30 schon
vorhandenen Punkte sind einmal neu gerechnet. Der größte Abstand je Ziel liegt
jetzt am letzten Punkt bei 9 (Meister), 14 (BL1-Abstieg), 19 (Aufstieg) und 14
Prozentpunkten (BL2-Abstieg). Gegenprobe: Der letzte Punkt trifft die aktuelle
Prognose auf 0,6 bis 1,4 Prozentpunkte.

**Wenn clubelo wieder liefert:**

1. Der erste **vollständige** Tagesstand schaltet die Brücke von selbst ab
   (§9, Grenze 25). Neuer, aber unvollständiger Inhalt tut es nicht.
2. Dann wird hier festgehalten, wie weit die Brücke an diesem Tag von clubelo
   entfernt lag, je Klub und als Fehler der Elo-Differenz. Das ist die einzige
   Messung unter echten Bedingungen. Sie zeigt auch, ob clubelo nach dem
   Relaunch noch dieselbe Regel rechnet.
3. Danach kommt der Schalter aus `data.yml`.

Bleibt clubelo bis zum Saisonende weg, regelt #77 den Übergang in 2027/28.

## 9 · Woran man eine vollständige Rückkehr erkennt (2026-12-23, #97)

Bis 2.6.0 endete die Brücke, sobald clubelo irgendeinen neuen Inhalt lieferte.
Ein einziger bewegter Wert hätte die Prognose auf Ratings zurückfallen lassen,
denen fast die ganze Saison fehlt.

Aus dem Archiv lässt sich die Vollständigkeit nicht beweisen. Kommt clubelo mit
dem Stand vom Herbst zurück, haben sich alle Klubs bewegt, und nichts verrät,
dass die Spiele danach fehlen. Der Maßstab ist deshalb die **Brücke selbst**:
Sie sagt, wo clubelo stehen müsste. Verglichen wird die mittlere Abweichung von
(Snapshot − Brücke) vom Ligamittel, denn nur Abstände gehen in die Prognose ein.

Gemessen über 2012–2025, Parameter jeweils ohne die getestete Saison, ab
Spieltag 8 (`eloBridgeStudy.mjs` gibt die volle Tabelle aus):

| Stand | BL1: min–max | unter 12 | BL2: min–max | unter 7 |
|---|---|---|---|---|
| vollständig | 2,7–11,7 | 100 % | 0,8–6,7 | 100 % |
| ohne die letzten 2 Spieltage | 5,8–18,8 | 53 % | 5,5–16,0 | 3,8 % |
| ohne die letzten 3 | 6,7–20,9 | 29 % | 6,0–20,5 | 0,8 % |
| ohne die letzten 5 | 9,0–25,1 | 5,2 % | 7,7–24,0 | 0 % |
| weitergemacht ohne nachzuholen | 10,3–50,3 | 0,5 % | 10,8–49,0 | 0 % |

Beide Ligen müssen bestehen. Die Entscheidung trägt die BL2, weil dort kaum
Pokal- und Europaspiele stören. Fehlt nur der letzte Spieltag, erkennt die
Regel das oft nicht; das schadet wenig, denn dann liegt der Snapshot etwa so
weit daneben wie die Brücke.

**Grenzen der Messung:**

- Die rund 360 Werte je Zeile stammen aus 14 Saisons und sind innerhalb einer
  Saison nicht unabhängig.
- Vor Spieltag 8 wurde nicht gemessen; dort sind die Rückstände zu klein, um
  sie zu unterscheiden.
- Rechnet clubelo nach dem Relaunch nach einer anderen Regel, kann auch ein
  vollständiger Stand durchfallen. Die Brücke bleibt dann an, und das Log des
  Ergebnislaufs sagt „publishes again … still behind“, während `ratings.yml`
  grün ist. Dann entscheidet der Maintainer von Hand.

## 10 · Die Rückkehr ab dem zweiten Brückenjahr (2026-12-23, Epic #108)

Die Schwellen aus §9 gelten nur für das erste Jahr. Dort startet die Brücke
genau auf clubelos Werten; später nicht mehr, und selbst ein vollständiger
Stand liegt weiter weg. Mit 12 und 7 bestünden im zweiten Jahr nur 79 % der
vollständigen Stände, im dritten 60 %. Ab dem zweiten Jahr gelten deshalb **14
(BL1) und 11 (BL2)**.

Anders als in §9 ist hier ab Spieltag 0 gemessen und über den Sommer hinweg
gezählt: „ohne die letzten 8“ ist an Spieltag 3 ein Stand aus der Vorsaison.
Anteil der Stände, die in beiden Ligen bestehen, zweites Jahr (13 Saisons):

| Stand | Spieltag 0–3 | 4–7 | 8–33 |
|---|---|---|---|
| vollständig | 86,5 % | 98,1 % | 100 % |
| ohne die letzten 2 | 25,0 % | 19,2 % | 32,8 % |
| ohne die letzten 3 | 11,5 % | 5,8 % | 12,7 % |
| ohne die letzten 5 | 0 % | 1,9 % | 1,5 % |
| ohne die letzten 8 | 0 % | 0 % | 0 % |
| ohne die letzten 17 oder 34 | 0 % | 0 % | 0 % |

Drittes und viertes Jahr verhalten sich ebenso (`eloBridgeStudy.mjs` gibt alle
aus).

**Lesart:**

- Ein Stand aus der Vorsaison wird am Saisonstart nie für vollständig gehalten.
- Am Saisonstart fällt etwa jeder achte vollständige Stand zunächst durch. Das
  verzögert die Rückkehr um Tage, mehr nicht: gefragt wird bei jedem neuen
  Tagesstand.
- Bei zwei oder drei fehlenden Spieltagen trennt die Regel schlechter als im
  ersten Jahr. Besteht so ein Stand, ist sein Fehler der Elo-Differenz in der
  BL1 etwa so groß wie der der Brücke (14 gegen 12), in der BL2 etwa doppelt
  so groß (12 gegen 7). clubelo rechnet dann aber wieder, und der Rückstand
  schließt sich mit den nächsten Dateien.
