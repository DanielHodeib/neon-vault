import { z } from 'zod';

import { eventParam } from '@/lib/events';
import { db, UserError } from '@/lib/hub';
import { payout, placeBet } from '@/lib/wallet';
import { MACHINES, pickSpecial, spin } from './slots';
import { amount, empty, handle, type Register } from './socket';

export const registerSlots: Register = (_io, socket) => {
  const { user } = socket.data;
  const freeSpins = () =>
    db.freeSpins
      .findUnique({ where: { userId: user.id } })
      .then((f) => (f?.spins ? { machine: f.machine, spins: f.spins, bet: Number(f.bet), special: f.special } : null));

  handle(socket, 'slots:state', empty, async () => ({ freeSpins: await freeSpins() }));

  handle(
    socket,
    'slots:spin',
    z.object({ machine: z.string(), amount }),
    async ({ machine: key, amount }) => {
      const machine = Object.hasOwn(MACHINES, key) ? MACHINES[key] : undefined;
      if (!machine) throw new UserError('Unbekannter Automat.');

      const found = await freeSpins();
      // A round on a machine that no longer exists can't be played, so it doesn't block anything.
      const free = found && Object.hasOwn(MACHINES, found.machine) ? found : null;
      const isFree = free?.machine === key;
      // One open round per player: a scatter elsewhere would add spins at this round's stake.
      if (free && !isFree) throw new UserError('Erst die offenen Free Spins an {machine} spielen.', { machine: MACHINES[free.machine].name });
      let bet = amount;
      if (isFree) {
        // Conditional decrement: two parallel spins can't use the same free spin.
        const { count } = await db.freeSpins.updateMany({ where: { userId: user.id, spins: { gt: 0 } }, data: { spins: { decrement: 1 } } });
        if (!count) throw new UserError('Keine Free Spins mehr.');
        bet = Number(free.bet);
      } else {
        if (bet < machine.minBet) throw new UserError('err.minBet', { min: machine.minBet });
        await placeBet(user.id, bet, 'slots', machine.minBet);
      }

      // Old rows from before expanding symbols existed get one picked now.
      const special = isFree ? (free.special ?? (machine.freeSpins?.expanding ? pickSpecial(machine) : undefined)) : undefined;
      if (isFree && special && !free.special) await db.freeSpins.updateMany({ where: { userId: user.id }, data: { special } });
      const result = spin(machine, { free: isFree, special, rush: eventParam('JACKPOT_RUSH', 'factor') ?? 1 });
      const win = Math.floor(bet * result.multiplier);
      if (result.freeSpins) {
        const round = { machine: key, bet: BigInt(bet), spins: result.freeSpins, special: result.special ?? special ?? null };
        // Only a retrigger of this very round adds to it; any other trigger replaces what is there.
        const added = isFree
          ? (await db.freeSpins.updateMany({ where: { userId: user.id, machine: key, bet: round.bet }, data: { spins: { increment: result.freeSpins } } })).count
          : 0;
        if (!added) await db.freeSpins.upsert({ where: { userId: user.id }, create: { userId: user.id, ...round }, update: round });
      }
      await payout(user.id, win, 'slots');
      return { ...result, freeWon: result.freeSpins, win, bet, free: isFree, special: isFree ? special : result.special, freeSpins: await freeSpins() };
    },
    { play: true },
  );
};
