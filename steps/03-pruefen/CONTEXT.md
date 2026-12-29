# Schritt 03: Prüfen
Aufgabe: Fehler finden, bevor die Änderung bei den Spielern landet.

## Lesen
| Datei | Teil | Warum |
|---|---|---|
| ../01-plan/output/plan.md | alles, neueste Version | was gewollt war |
| ../02-bauen/output/aenderungen.md | alles, neueste Version | was gemacht wurde |
| `git diff main` und neue Dateien aus `git status` | alles | der echte Stand |
| Aufrufer der geänderten Funktionen | betroffene Stellen | was kaputtgehen kann |

## Tun
1. Diff und Plan Punkt für Punkt vergleichen.
2. Die Fragen unter „Prüfen“ am Code beantworten, mit Datei und Zeile.
3. Fehler beheben und den Diff noch einmal lesen.
4. Klar hinschreiben, dass Tests und Build hier nicht gelaufen sind.

## Prüfen
- Ändert sich Geld nur über `applyLedger()` aus `lib/wallet.ts`?
- Entscheidet der Server Zufall, Auswertung und Auszahlung?
- Werden Eingaben und Rechte auf dem Server geprüft?
- Passen Tests, Aufrufer und Typen zur Änderung?
- Hat jeder neue deutsche Text eine englische Übersetzung?
- Verliert eine Migration keine Daten, die nicht im Plan stehen?
- Stehen keine Passwörter oder Schlüssel im Diff?

## Schreiben
output/pruefung.md (Ergebnis je Frage, behobene Fehler, Risiken, Urteil: bereit oder nicht bereit)
