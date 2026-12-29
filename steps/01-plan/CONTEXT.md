# Schritt 01: Plan
Aufgabe: aus einem Wunsch einen kurzen, prüfbaren Plan machen.

## Lesen
| Datei | Teil | Warum |
|---|---|---|
| Wunsch des Nutzers | alles | das Ziel |
| ../../.vault/_index.md | alles, dann nur die passende Notiz | was schon bekannt ist (fehlt der Vault: weiter ohne ihn und es sagen) |
| ../../README.md | „Aufbau“ | Ordner und Grundregeln |
| ../../components/gameCatalog.ts | `GAME_LIST` | nur bei einem Spiel |
| ../../prisma/schema.prisma | betroffene Modelle | nur wenn sich Daten ändern |

## Tun
1. Das Ziel in einem Satz aufschreiben.
2. Die betroffenen Dateien suchen, auch Aufrufer, Tests und englische Texte.
3. Festhalten, ob Geld, Rechte oder die Datenbank betroffen sind.
4. Aufschreiben, woran man „fertig“ erkennt und was nicht dazugehört.
5. Ist der Wunsch unklar, eine Frage stellen und anhalten.

## Prüfen
- Steht jede betroffene Datei mit Pfad im Plan?
- Kann man jeden „fertig“-Punkt mit Ja oder Nein beantworten?
- Ist der Plan höchstens eine Seite lang?

## Schreiben
output/plan.md
