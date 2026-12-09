import type { Server } from 'socket.io';
import { z } from 'zod';

import { boostedWin, cashback } from '@/lib/events';
import { multiplierAt } from '@/lib/games';
import { UserError } from '@/lib/hub';
import { cancelBet, payout, placeBet } from '@/lib/wallet';
import { rand } from './rng';
import { amount, empty, handle, type Register } from './socket';
import { watchRound } from './watch';

const WAIT_MS = 7000;
const AFTER_CRASH_MS = 4000;
const TICK_MS = 100;
const MAX_POINT = 1000;
const FAST = 6; // once nobody is left in the round the curve runs this much faster

/** 1 % of rounds bust at 1.00×; otherwise P(point ≥ x) = 0.99 / x. */
export const crashPointFrom = (r: number) => Math.min(MAX_POINT, Math.max(1, Math.floor(99 / (1 - r)) / 100));


// `paid` is false while the stake is still being debited.
type Bet = { slot: number; userId: string; username: string; amount: number; auto: number | null; cashedAt: number | null; paid: boolean };

const round = {
  id: 0,
  phase: 'waiting' as 'waiting' | 'running' | 'crashed',
  point: 1,
  startsAt: 0,
  startedAt: 0,
  multiplier: 1,
  bets: new Map<string, Bet>(), // key: `${userId}:${slot}`
  history: [] as number[],
};

const SLOTS = 2; // every player can ride two bets per round, each with its own auto cash-out
const key = (userId: string, slot: number) => `${userId}:${slot}`;

const crashState = () => ({
  id: round.id,
  phase: round.phase,
  startsAt: round.startsAt,
  startedAt: round.startedAt,
  multiplier: round.multiplier,
  point: round.phase === 'crashed' ? round.point : null,
  history: round.history,
  bets: [...round.bets.values()].map(({ slot, userId, username, amount, cashedAt }) => ({ slot, userId, username, amount, cashedAt })),
});

async function cashOut(io: Server, bet: Bet, at: number) {
  bet.cashedAt = at; // set before the await so a second cashout can't pay twice
  io.to('crash').emit('crash:state', crashState());
  const win = boostedWin('crash', bet.userId, bet.amount * at);
  await payout(bet.userId, win, 'crash');
  watchRound(bet.userId, 'crash', bet.amount, win, `${at.toFixed(2)}×`, at);
  return win;
}

export function startCrash(io: Server) {
  const newRound = () => {
    Object.assign(round, { id: round.id + 1, phase: 'waiting', point: crashPointFrom(rand()), startsAt: Date.now() + WAIT_MS, multiplier: 1, bets: new Map<string, Bet>() });
    io.to('crash').emit('crash:state', crashState());
    setTimeout(run, WAIT_MS);
  };

  const run = () => {
    Object.assign(round, { phase: 'running', startedAt: Date.now() });
    io.to('crash').emit('crash:state', crashState());
    let curveMs = 0; // position on the curve; runs ahead of the clock while nobody is left in
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const someoneIn = [...round.bets.values()].some((b) => !b.cashedAt);
      curveMs += (now - last) * (someoneIn ? 1 : FAST);
      last = now;
      round.multiplier = Math.min(multiplierAt(curveMs), round.point);
      for (const bet of round.bets.values()) {
        if (bet.paid && !bet.cashedAt && bet.auto && round.multiplier >= bet.auto && bet.auto <= round.point) void cashOut(io, bet, bet.auto).catch(console.error);
      }
      if (round.multiplier >= round.point) {
        clearInterval(timer);
        crash();
      } else io.to('crash').emit('crash:tick', round.multiplier);
    }, TICK_MS);
  };

  const crash = () => {
    round.phase = 'crashed';
    round.history = [round.point, ...round.history].slice(0, 20);
    io.to('crash').emit('crash:state', crashState());
    for (const bet of round.bets.values()) if (bet.paid && !bet.cashedAt) watchRound(bet.userId, 'crash', bet.amount, 0, `💥 ${round.point.toFixed(2)}×`);
    for (const bet of round.bets.values()) if (bet.paid && !bet.cashedAt) void cashback(bet.userId, bet.amount, 'crash').catch(console.error);
    setTimeout(newRound, AFTER_CRASH_MS);
  };

  newRound();
}

export const registerCrash: Register = (io, socket) => {
  const { user } = socket.data;

  handle(socket, 'crash:join', empty, () => {
    void socket.join('crash');
    return { state: crashState() };
  });

  const slotField = z.number().int().min(0).max(SLOTS - 1).default(0);
  const slotOf = z.object({ slot: slotField });

  handle(
    socket,
    'crash:bet',
    z.object({ amount, auto: z.number().min(1.01).max(MAX_POINT).nullable().optional(), slot: slotField }),
    async ({ amount, auto, slot }) => {
      if (round.phase !== 'waiting') throw new UserError('Runde läuft bereits – warte auf die nächste.');
      if (round.bets.has(key(user.id, slot))) throw new UserError('Du hast in dieser Runde schon gesetzt.');
      const bet: Bet = { slot, userId: user.id, username: user.username, amount, auto: auto ?? null, cashedAt: null, paid: false };
      round.bets.set(key(user.id, slot), bet); // reserve the slot before the await
      try {
        await placeBet(user.id, amount, 'crash');
        bet.paid = true;
      } catch (err) {
        round.bets.delete(key(user.id, slot));
        throw err;
      }
      io.to('crash').emit('crash:state', crashState());
    },
    { play: true },
  );

  handle(socket, 'crash:cancel', slotOf, async ({ slot }) => {
    const bet = round.bets.get(key(user.id, slot));
    if (!bet?.paid || round.phase !== 'waiting') throw new UserError('Nichts zu stornieren.');
    round.bets.delete(key(user.id, slot));
    await cancelBet(user.id, bet.amount, 'crash');
    io.to('crash').emit('crash:state', crashState());
  });

  handle(socket, 'crash:cashout', slotOf, async ({ slot }) => {
    const bet = round.bets.get(key(user.id, slot));
    if (round.phase !== 'running' || !bet?.paid || bet.cashedAt) throw new UserError('Kein aktiver Einsatz.');
    return { win: await cashOut(io, bet, round.multiplier) };
  });
};

/** Shutdown: stakes still riding in an unfinished round go back to their owners. */
export async function refundCrash() {
  if (round.phase === 'crashed') return;
  const open = [...round.bets.values()].filter((b) => b.paid && !b.cashedAt);
  round.bets.clear();
  for (const b of open) await cancelBet(b.userId, b.amount, 'crash').catch(console.error);
}
