# Neon Vault

Social Casino mit Spielgeld (NVC), ohne echtes Geld. Slots (8 Automaten), Crash, Roulette, Blackjack, Poker, Avia Masters, Glücksrad, Coinflip, Plinko, Mines, Hi-Lo, Keno und Rubbellos. Dazu Chat, Freunde, Turniere, Quests, Shop, Bestenlisten, Support-Tickets und ein Admin-Bereich.

## Spielen

**https://neonvault-casino.duckdns.org** öffnen, registrieren, fertig. Es muss nichts installiert werden.

## Betrieb

Die App läuft rund um die Uhr auf einem Oracle-Cloud-Server hinter Caddy (HTTPS). Jeder Push auf `main` geht automatisch live:

1. Alle 2 Minuten prüft `deploy/auto-update.sh`, ob es einen neuen Stand gibt.
2. Es klont ihn, installiert, führt die Tests aus und baut.
3. Dann tauscht es den Ordner, sichert vorher die Datenbank und prüft `/login`.
4. Schlägt etwas fehl, geht es automatisch zurück auf den alten Stand.

Einrichtung eines neuen Servers: [deploy/ANLEITUNG.md](deploy/ANLEITUNG.md).

### Backups

Der Server legt beim Start und danach täglich eine gepackte Kopie der Datenbank (`neon-vault-<Datum>.db.gz`) in `backups/` ab, die letzten 14 bleiben. `deploy/offsite-backup.sh` kopiert sie verschlüsselt auf ein zweites Ziel (rclone/rsync), dort bleiben 30 Tage.

Zurückspielen bei gestopptem Server: `gunzip -c neon-vault-<Datum>.db.gz > dev.db`, die Datei als `prisma/dev.db` ablegen, Server starten.

## Entwicklung

Nur nötig, wer am Code arbeitet.

```bash
npm install
cp .env.example .env
npm run dev
```

Die App läuft dann auf http://localhost:3000. Beim Start werden die Datenbank-Migrationen automatisch ausgeführt. Admin wirst du, indem du dich registrierst und in einem zweiten Terminal `npm run set-role -- DeinName OWNER` ausführst.

| Befehl | Was er tut |
|---|---|
| `npm run dev` | Entwicklungsserver mit Hot Reload |
| `npm run build && npm start` | Produktionsbuild lokal starten |
| `npm run check` | Typecheck, Lint und Tests |
| `npm test` | Spiel-Engines testen (Auszahlungsquoten, Poker-Hände, Side-Pots, Wirtschaft …) |
| `npm run e2e` | Klick-Tests im echten Browser (eigener Testserver, leere Test-Datenbank); einmalig vorher `npx playwright install chromium` |
| `npm run set-role -- Name ROLLE` | Rolle vergeben (OWNER, ADMIN, MODERATOR, SUPPORT, USER) |
| `npm run db:migrate` | Neue Migration nach einer Schema-Änderung |
| `npm run db:studio` | Datenbank im Browser ansehen |
| `npm run backup` | Sofort ein Datenbank-Backup in `backups/` |

Es gibt keine CI: Die Tests laufen lokal und beim Update auf dem Server.

## Aufbau

```
server.ts      startet Next.js und Socket.IO in einem Prozess
game/          Spiel-Engines (laufen nur auf dem Server) + Socket-Handler
lib/           Datenbank, Sessions, Wallet-Journal, Quests, Events, Ränge
app/actions/   Server Actions (Login, Profil, Freunde, Support, Admin)
app/(app)/     eingeloggte Seiten · app/(auth)/ Login · app/(legal)/ Rechtstexte
components/    UI, Socket-Provider, Spiel-Oberflächen
deploy/        Server-Einrichtung, Auto-Update, Backups
```

Grundregeln:

- **Der Server entscheidet alles.** Der Browser sendet nur Absichten („setze 100“). Zufall, Auswertung und Auszahlung passieren auf dem Server.
- **Geld ändert sich nur über `applyLedger()`** in `lib/wallet.ts`. Jede Buchung ist eine Zeile in `LedgerEntry`, atomar mit dem Kontostand. Der Kontostand kann nie negativ werden.
- **Quests, Tages-Bestenliste, King-Status und Lieblingsspiel** werden aus diesem Journal berechnet.
- **Identität kommt nur aus dem Session-Cookie**, auch für den Socket.
- Zustand, den Next.js und Socket.IO teilen (DB-Client, Online-Liste, Events), liegt auf `globalThis` (`lib/hub.ts`).
