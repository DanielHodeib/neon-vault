// Pure data for the arcade games (scratch card, keno), shared by server and browser.
// Every table is checked for its payout rate in game/arcade.test.ts.

// ── Rubbellos (scratch card): 3×3 fields, three equal symbols win ────────────────────────────────
/** Prize per symbol (× stake) and its chance per card. Expected return 98 %. */
export const SCRATCH_PRIZES = [
  { symbol: '💎', multiplier: 100, chance: 0.002 },
  { symbol: '7️⃣', multiplier: 20, chance: 0.01 },
  { symbol: '🍀', multiplier: 5, chance: 0.04 },
  { symbol: '🍒', multiplier: 2, chance: 0.1 },
  { symbol: '🔔', multiplier: 1, chance: 0.18 },
] as const;
export const SCRATCH_FIELDS = 9;

// ── Keno: 40 numbers, pick 1–10, the house draws 10 ──────────────────────────────────────────────
export const KENO_NUMBERS = 40;
export const KENO_DRAWN = 10;
export const KENO_MAX_PICKS = 10;
/** KENO_PAYS[picks][hits] = × stake. Every row returns 94–97 %. */
export const KENO_PAYS: Record<number, Record<number, number>> = {
  1: { 1: 3.8 },
  2: { 1: 1.1, 2: 9.5 },
  3: { 2: 4, 3: 35 },
  4: { 2: 2, 3: 8, 4: 95 },
  5: { 2: 1.3, 3: 4, 4: 20, 5: 250 },
  6: { 3: 3.5, 4: 12, 5: 90, 6: 900 },
  7: { 3: 2.3, 4: 6.5, 5: 25, 6: 250, 7: 1500 },
  8: { 3: 1.5, 4: 4, 5: 15, 6: 75, 7: 600, 8: 3000 },
  9: { 4: 4.5, 5: 11, 6: 45, 7: 250, 8: 1800, 9: 9000 },
  10: { 4: 3.2, 5: 6.5, 6: 20, 7: 110, 8: 650, 9: 3000, 10: 11000 },
};

