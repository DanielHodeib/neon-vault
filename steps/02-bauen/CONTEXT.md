# Schritt 02: Bauen
Aufgabe: den Plan mit der kleinsten vollständigen Änderung umsetzen.

## Lesen
| Datei | Teil | Warum |
|---|---|---|
| ../01-plan/output/plan.md | alles, neueste Version | der Auftrag |
| Dateien aus dem Plan | betroffene Stellen | hier wird geändert |
| ../../README.md | „Aufbau“, Grundregeln | was nie verletzt werden darf |
| ../../AGENTS.md | alles | diese Next.js-Version ist anders |

`node_modules/` fehlt hier. Die Next.js-Doku deshalb online für die Version aus `package.json` lesen.

## Tun
1. Auf einem eigenen Branch arbeiten, nie direkt auf `main`.
2. Den Plan umsetzen und nichts darüber hinaus.
3. Neue Logik bekommt einen Test daneben: `game/*.test.ts` oder `lib/*.test.ts`.
4. Neue deutsche Texte in `lib/i18n-en.ts` übersetzen, mit denselben `{platzhaltern}`.
5. Ändert sich `prisma/schema.prisma`, eine neue Migration in `prisma/migrations/` anlegen. Alte Migrationen nie ändern.
6. Muss eine Datei dazu, die nicht im Plan steht, sie in `aenderungen.md` mit Grund nennen.

## Prüfen
- Ist jeder Punkt aus dem Plan umgesetzt oder als offen genannt?
- Hat neue Logik einen Test?
- Ist nichts gepusht?

## Schreiben
Code im Projekt und output/aenderungen.md (Branch, geänderte Dateien mit je einer Zeile, Offenes)
