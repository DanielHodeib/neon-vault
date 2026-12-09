import { z } from 'zod';

import {
  KENO_DRAWN,
  KENO_MAX_PICKS,
  KENO_NUMBERS,
  KENO_PAYS,
  SCRATCH_FIELDS,
  SCRATCH_PRIZES,
  TOWER_DOORS,
  TOWER_FLOORS,
  towerMultiplier,
  type TowerRisk,
} from '@/lib/arcade';
import { UserError } from '@/lib/hub';
import { cancelBet, payout, placeBet } from '@/lib/wallet';
import { instantRound } from './instant';
import { rand, randInt, shuffle } from './rng';
import { amount, empty, handle, type Register } from './socket';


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

// ── State of the games with more than one step ───────────────────────────────────────────────────

// `paid` is false while the stake is still being debited.
type Tower = { bet: number; risk: TowerRisk; floor: number; traps: number[]; picks: number[]; paid: boolean };
const towers = new Map<string, Tower>();

const towerView = (t: Tower) => ({ bet: t.bet, risk: t.risk, floor: t.floor, picks: t.picks, multiplier: towerMultiplier(t.risk, t.floor), next: towerMultiplier(t.risk, t.floor + 1) });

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

  // Tower
  const tower = () => {
    const t = towers.get(user.id);
    if (!t?.paid) throw new UserError('Keine laufende Runde.');
    return t;
  };
  const towerCashout = async (t: Tower) => {
    towers.delete(user.id); // before the await so it can't pay twice
    const multiplier = towerMultiplier(t.risk, t.floor);
    const won = Math.floor(t.bet * multiplier);
    await payout(user.id, won, 'tower');
    return { multiplier, payout: won, traps: t.traps };
  };

  handle(socket, 'tower:state', empty, () => {
    const t = towers.get(user.id);
    return { round: t?.paid ? towerView(t) : null };
  });

  handle(
    socket,
    'tower:start',
    z.object({ amount, risk: z.enum(['easy', 'medium', 'hard']) }),
    async ({ amount, risk }) => {
      if (towers.has(user.id)) throw new UserError('Du hast schon eine laufende Runde.');
      const t: Tower = { bet: amount, risk, floor: 0, traps: Array.from({ length: TOWER_FLOORS }, () => randInt(TOWER_DOORS[risk])), picks: [], paid: false };
      towers.set(user.id, t); // reserve before the await
      try {
        await placeBet(user.id, amount, 'tower');
      } catch (err) {
        towers.delete(user.id);
        throw err;
      }
      t.paid = true;
      return { round: towerView(t) };
    },
    { play: true },
  );

  handle(socket, 'tower:pick', z.object({ door: z.number().int().min(0).max(3) }), async ({ door }) => {
    const t = tower();
    if (door >= TOWER_DOORS[t.risk]) throw new UserError('Diese Tür gibt es nicht.');
    if (t.traps[t.floor] === door) {
      towers.delete(user.id);
      return { trap: true, door, traps: t.traps, payout: 0 };
    }
    t.picks.push(door);
    t.floor++;
    if (t.floor === TOWER_FLOORS) return { trap: false, done: true, ...(await towerCashout(t)) };
    return { trap: false, round: towerView(t) };
  });

  handle(socket, 'tower:cashout', empty, async () => {
    const t = tower();
    if (!t.floor) throw new UserError('Steig zuerst mindestens ein Stockwerk hoch.');
    return towerCashout(t);
  });

};

/** Shutdown: open towers get their stake back. */
export async function refundArcade() {
  const open = [...towers.entries()].filter(([, t]) => t.paid);
  towers.clear();
  for (const [userId, t] of open) await cancelBet(userId, t.bet, 'tower').catch(console.error);
}
