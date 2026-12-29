# Neon Vault: Übersicht

Eine Änderung am Casino läuft durch vier Schritte. Immer nur einen Schritt öffnen, seinen Vertrag lesen und nur die Dateien, die er nennt.

| Schritt | Aufgabe | Ergebnis |
|---|---|---|
| [01-plan](steps/01-plan/CONTEXT.md) | Aus einem Wunsch einen kurzen Plan machen | `steps/01-plan/output/plan.md` |
| [02-bauen](steps/02-bauen/CONTEXT.md) | Den Plan im Code umsetzen | Code + `steps/02-bauen/output/aenderungen.md` |
| [03-pruefen](steps/03-pruefen/CONTEXT.md) | Die Änderung gegen Plan und Grundregeln lesen | `steps/03-pruefen/output/pruefung.md` |
| [04-live](steps/04-live/CONTEXT.md) | Nach einem Ja pushen und die Live-Seite prüfen | `steps/04-live/output/live.md` + Vault-Notizen |

## Gilt für alle Schritte

- Die Grundregeln stehen in `README.md`, Abschnitt „Aufbau“. Das Wissen zu Spielen und Systemen steht in `.vault/`.
- Kein `npm install` auf diesem Rechner. Tests und Build laufen beim Update auf dem Server.
- Jeder Push auf `main` geht live und startet das Casino neu. Gepusht wird nur in Schritt 04.
- `output/` bleibt lokal (`.gitignore`). Gibt es ein Ergebnis schon, bekommt das neue `-v2`; der nächste Schritt liest das neueste.
- Nach jedem Schritt anhalten. Der Nutzer darf das Ergebnis ändern, bevor es weitergeht.
