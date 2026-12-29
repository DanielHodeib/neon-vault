# Schritt 04: Live
Aufgabe: die geprüfte Änderung veröffentlichen und zeigen, dass sie läuft.

## Lesen
| Datei | Teil | Warum |
|---|---|---|
| ../03-pruefen/output/pruefung.md | alles, neueste Version | nur „bereit“ darf live |
| ../../README.md | „Betrieb“ | Ablauf des Updates und Adresse |
| ../../deploy/auto-update.sh, ../../deploy/update.sh | alles | nur wenn das Update hängt |

## Tun
1. Steht dort nicht „bereit“, anhalten.
2. Commit-Text und Dateien zeigen, auf den Neustart mit 60 Sekunden Countdown hinweisen und auf ein Ja warten.
3. Nach dem Ja: committen, in `main` übernehmen, `main` pushen.
4. Etwas warten: Der Server sucht alle 2 Minuten nach Neuem, testet, baut und zählt dann herunter.
5. Prüfen, ob `/login` auf der Live-Adresse antwortet.
6. Den Nutzer bitten, unter Admin → Server die Version mit dem Commit zu vergleichen. `/login` allein beweist den neuen Stand nicht.
7. Bleibt die alte Version, das Log vom Server erbitten. Bei Test- oder Baufehlern versucht er es alle 2 Minuten neu, bis ein Fix gepusht ist.
8. Die betroffenen Notizen in `.vault/` nach den Regeln in `CLAUDE.md` aktualisieren. Fehlt der Vault, `_index.md` neu anlegen.

## Prüfen
- Kam das Ja vom Nutzer für genau diese Änderung?
- Antwortet `/login`?
- Zeigt Admin → Server den neuen Commit?
- Sind die Vault-Notizen aktuell und ohne Geheimnisse?

## Schreiben
output/live.md (Commit, Uhrzeit, Ergebnis der Prüfung) und die Notizen in ../../.vault/
