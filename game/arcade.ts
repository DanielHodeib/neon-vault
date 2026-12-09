import { z } from 'zod';

import {
  KENO_DRAWN,
  KENO_MAX_PICKS,
  KENO_NUMBERS,
  KENO_PAYS,
  SCRATCH_FIELDS,
  SCRATCH_PRIZES,
} from '@/lib/arcade';
import { UserError } from '@/lib/hub';
import { instantRound } from './instant';
import { rand, shuffle } from './rng';
import { amount, handle, type Register } from './socket';


// ── Rubbellos ────────────────────────────────────────────────────────────────────────────────────

/** The prize is drawn first; the card is then laid out to show exactly that (three of the winning symbol). */
export function scratchCard(r = rand()) {
  let acc = 0;
  const prize = SCRATCH_PRIZES.find((p) => (acc += p.chance) > r) ?? null;
  const others = SCRATCH_PRIZES.map((p) => p.symbol).filter((s) => s !== prize?.symbol);
  // Every non-winning symbol at most twice, so no second line of three can appear.
  const filler = shuffle(others.flatMap((s) => [s, s])).slice(0, prize ? SCRATCH_FIELDS - 3 : SCRATCH_FIELDS);
  const fields = shuffle(prize ? [prize.symbol, prize.symbol, prize.symbol, ...filler] : filler);
  return { fields, multiplier: prize?.multiplier ?? 0, symbol: prize?.symbol ?? null };
}

// ── Keno ────────────────────────────────────────────────────────────────────────────────────────

export function kenoResult(picks: number[], drawn: number[]) {
  const hits = picks.filter((n) => drawn.includes(n)).length;
  return { hits, multiplier: KENO_PAYS[picks.length]?.[hits] ?? 0 };
}

export const registerArcade: Register = (_io, socket) => {
  const { user } = socket.data;

  handle(
    socket,
    'scratch:buy',
    z.object({ amount }),
    ({ amount }) =>
      instantRound(user.id, 'scratch', amount, () => {
        const card = scratchCard();
        return { ...card, payout: Math.floor(amount * card.multiplier) };
      }),
    { play: true },
  );

  handle(
    socket,
    'keno:play',
    z.object({ amount, picks: z.array(z.number().int().min(1).max(KENO_NUMBERS)).min(1).max(KENO_MAX_PICKS) }),
    async ({ amount, picks }) => {
      if (new Set(picks).size !== picks.length) throw new UserError('Jede Zahl nur einmal.');
      return instantRound(user.id, 'keno', amount, () => {
        const drawn = shuffle(Array.from({ length: KENO_NUMBERS }, (_, i) => i + 1)).slice(0, KENO_DRAWN);
        const { hits, multiplier } = kenoResult(picks, drawn);
        return { drawn, hits, multiplier, payout: Math.floor(amount * multiplier) };
      });
    },
    { play: true },
  );

};
