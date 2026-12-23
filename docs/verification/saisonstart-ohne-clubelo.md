# Kann 2027/28 ohne clubelo starten?

Gemessen am **2026-12-23** für Issue #77. Reproduzierbar, offline, rund 25 s:

```bash
node pipeline/src/seasonStartStudy.mjs
```

**Antwort: ja.** Die Brücke kann über den Sommer weiterlaufen. Ihre
Vorhersagen sind auch im zweiten Jahr nicht messbar schlechter als mit
clubelos eigenen Werten, und nach sieben Jahren ebenso wenig.

## 1 · Der Sommer

Verglichen ist clubelos Wert nach dem letzten Spieltag mit dem vor dem ersten
Spiel der nächsten Saison, 2011–2025, Klubs mit beiden Werten:

| Liga | Klubs | Steigung | Änderung: Median / Mittel / Maximum |
|---|---|---|---|
| BL1 | 252 | 0,993 | 1,6 / 3,6 / 37,1 |
| BL2 | 215 | 0,982 | 0,5 / 2,1 / 15,8 |

clubelo führt die Werte einfach weiter. Einen Zug zur Mitte gibt es nicht in
nennenswerter Größe (die Steigung wäre dann deutlich unter 1). Die großen
Ausreißer sind mit Spielen vereinbar, die die Ligadaten nicht enthalten
(Relegation, Pokal, Europa); zerlegt ist das nicht.

## 2 · Der Startwert der Aufsteiger

**clubelo bewertet die 3. Liga nicht.** In allen 14 Saisons bekommen die
Aufsteiger einer Saison exakt denselben Wert. Es ist eine Setzung, keine
Messung. Nach welcher Regel, ist nicht geklärt; zwei einfache Größen kommen ihr
nahe:

| Größe | clubelos Wert minus Größe | Streuung |
|---|---|---|
| Mittel der Absteiger aus der BL2 | 0,3 | 24,2 |
| Mittel der übrigen BL2-Klubs | −94,1 | 19,9 |

**clubelos Setzung ist kein Maßstab für die Wahrheit.** Gegen die übrigen
Zweitligisten holten die Aufsteiger je Spiel 0,046 ± 0,023 mehr, als ihr
Startwert erwarten ließ, umgerechnet etwa 30 Elo. Das ist ein Hinweis, kein
Befund: zwei Standardfehler aus 14 Saisons.

## 3 · Die Brücke über mehrere Sommer

Anker ist clubelos Stand zu Beginn einer Saison, danach nur Ligaergebnisse,
für Aufsteiger ein Startwert aus der Brücke selbst. Das ist genau unsere Lage:
Der Anker von 2026/27 ist inhaltlich ein Vorsaison-Stand (#85). K und a sind
ohne die durchlaufenen Saisons gefittet, H stammt aus der Saison vor dem Anker.
Gemessen wird im **letzten** Jahr, gegen clubelos Werte vor jedem Spiel.

Der Aufschlag ist der Log-Loss der Tendenz gegen clubelo, mal 1000, mit
Standardfehler über Saisons:

| Jahre ohne clubelo | Saisons | Fehler der Elo-Differenz BL1 / BL2 | Aufschlag | nur Spiele mit Aufsteigern | eingefrorene Ratings |
|---|---|---|---|---|---|
| 1 (heute) | 14 | 8,4 / 2,6 | 0,1 ± 0,2 | 0,3 ± 0,3 | 8,8 ± 1,8 |
| **2 (2027/28)** | 13 | 12,8 / 8,0 | **−0,2 ± 0,4** | −1,1 ± 1,6 | 8,9 ± 2,0 |
| 3 | 12 | 13,5 / 9,1 | −0,3 ± 0,3 | −0,5 ± 1,9 | 9,3 ± 2,1 |
| 5 | 10 | 14,2 / 10,0 | −0,3 ± 0,3 | −0,6 ± 2,3 | 9,1 ± 2,5 |
| 7 | 8 | 14,8 / 11,2 | −0,7 ± 0,3 | −1,5 ± 2,8 | 8,1 ± 3,0 |

Startwert der Aufsteiger hier: das Mittel der Absteiger. Mit „BL2-Mittel minus
Abstand“ liegt die BL2 etwas näher an clubelo (6,7 statt 8,0 im zweiten Jahr),
der Aufschlag ist derselbe.

**Lesart:**

- Die Brücke entfernt sich von clubelo, im zweiten Jahr deutlich, danach nur
  noch langsam. Messbare Güte kostet das nicht.
- Aus den negativen Werten folgt **nicht**, dass die Brücke besser wäre.
- Welchen der beiden Startwerte man nimmt, macht für die Vorhersage keinen
  messbaren Unterschied.

## 4 · Grenzen

- Der Log-Loss der Tendenz ist die einzige gemessene Güte. Saisonprognosen
  (Titel, Abstieg) sind nicht eigens geprüft.
- Die Modellparameter sind auf clubelos Werten über dieselben Saisons
  gefittet. Das begünstigt eher clubelo als die Brücke.
- Die langen Zeiträume beruhen auf wenigen, überlappenden Fenstern. Der
  Standardfehler über Saisons ist dort eher zu klein.
- Je Spiel mit Aufsteigern ist die Unsicherheit viermal so groß; ein kleiner
  Nachteil dort bliebe unentdeckt.

## 5 · Generalprobe am Wechsel 2025/26 → 2026/27

Der Wechsel im letzten Sommer, durch die echte Pipeline, als wäre clubelo seit
August 2025 stumm. Der Zielpunkt, der Start von 2026/27, kommt in den Messungen
oben nicht vor. Die Brückenregel selbst ist aber auch auf 2025/26 geschätzt, die
Probe also teils in-sample; ohne 2025/26 geschätzt ändert sich der Fehler nur in
der BL2, von 12,3 auf 12,4. Und es ist nur **ein** Wechsel.

```bash
node pipeline/src/rehearseSeasonChange.mjs --from 2025 --out <verzeichnis>
```

Er lief ohne Handgriff durch, ein zweiter Lauf änderte nichts, clubelo wurde nie
angefragt. Der übertragene Stand vor dem 1. Spieltag gegen clubelos Werte zum
Saisonstart (Inhalt `70469cbf…`, ohne ein Ligaspiel der neuen Saison):

| | BL1 | BL2 |
|---|---|---|
| Fehler der Elo-Differenz, 1. Spieltag | 18,3 | 12,3 |
| Abstand nach `snapshotDistance` | 10,3 | 8,0 |
| Schwelle für „vollständig“ (`elo-bruecke.md` §10) | 14 | 11 |

- Größer als das Saisonmittel aus §3 (12,8 / 8,0). Jenes mittelt über die ganze
  Saison, dieses sieht nur den Start und nur einen Spieltag.
- Die größten Abweichungen vom Ligamittel: Freiburg −44, Osnabrück und Cottbus
  je +36, Dortmund +26. Die beiden Aufsteiger starteten also zu hoch.
- Beendet hätte dieser Stand die Brücke nicht, und das zu Recht: er liegt am
  Start unter den Schwellen, aber clubelo hat danach kein Ligaspiel verbucht
  (#85). Nach dem 1. Spieltag der BL2 ist der Abstand dort 13,5.

Mit `--from 2026` erzeugt dasselbe Werkzeug eine **erfundene** Saison 2027/28.
Ihre Zahlen bedeuten nichts; sie ist dazu da, die Testsuite im Zustand vom Juli
2027 laufen zu lassen. Mit `--before-switch` hält es davor an: 2026/27 zu Ende,
von 2027 erst die Konfiguration da (Juni 2027). Genau ein Test ist nach dem
Umschalten zu Recht rot: die drei erfundenen Aufsteiger haben keine geprüfte
Kicktipp-Schreibweise (Epic #108, 4.1).

## 6 · Empfehlung

Die Brücke über die Saisongrenze führen, Startwert der Aufsteiger = **Mittel
der Absteiger**: ohne eigenen Parameter, im Mittel deckungsgleich mit clubelo,
und die Punktsumme der beiden Ligen bleibt erhalten.

Das hebt zwei Entscheidungen aus #83 auf („die Brücke überquert nie eine
Saisongrenze“, Ablauf am 2027-06-30) und braucht deshalb einen eigenen Plan.
