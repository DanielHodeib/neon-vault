import type { Role } from '@prisma/client';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';

import { hub, UserError } from '@/lib/hub';
import { createLimiter } from '@/lib/limiter';
import { atLeast } from '@/lib/roles';

export type Player = { id: string; username: string; role: Role };
export type Ack = (res: Record<string, unknown>) => void;
export type GameSocket = Socket & { data: { user: Player } };
export type Register = (io: Server, socket: GameSocket) => void;

const MAX_EVENTS_PER_SECOND = 15;

/** Runs after every successful event (game/watch.ts reports finished rounds to friends watching). */
let afterEvent: ((socket: GameSocket, event: string, data: unknown, result: unknown) => void) | null = null;
export const onAfterEvent = (fn: NonNullable<typeof afterEvent>) => void (afterEvent = fn);

// Per player, not per socket: ten open tabs share one budget.
const eventLimiter = createLimiter(MAX_EVENTS_PER_SECOND, 1000);
const rateLimited = (socket: GameSocket) => !eventLimiter.hit(socket.data.user.id);
// Rounds that move money get a tighter budget on top: a person plays a few rounds a second at most (turbo, autoplay),
// while one script made 555k plinko bets at the general limit. Page-load events must keep the general one.
const MAX_ROUNDS_PER_SECOND = 6;
const roundLimiter = createLimiter(MAX_ROUNDS_PER_SECOND, 1000);

/**
 * Validated, rate-limited socket handler. Thrown UserErrors go back to the
 * client as `{ ok: false, error }`; anything else is logged.
 * `play: true` blocks the action during maintenance (staff excepted).
 */
export function handle<S extends z.ZodTypeAny>(
  socket: GameSocket,
  event: string,
  schema: S,
  fn: (data: z.infer<S>) => unknown,
  { play = false } = {},
) {
  socket.on(event, async (raw: unknown, ack?: Ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      if (rateLimited(socket) || (play && !roundLimiter.hit(socket.data.user.id))) throw new UserError('Zu viele Aktionen – kurz warten.');
      if (play && hub.maintenance.on && !atLeast(socket.data.user.role, 'SUPPORT')) throw new UserError('Wartungsmodus aktiv.');
      const parsed = schema.safeParse(raw ?? {});
      if (!parsed.success) throw new UserError('Ungültige Eingabe.');
      const result = await fn(parsed.data);
      reply({ ok: true, ...(result as object) });
      afterEvent?.(socket, event, parsed.data, result);
    } catch (err) {
      if (!(err instanceof UserError)) console.error(`[socket ${event}]`, err);
      reply(err instanceof UserError ? { ok: false, error: err.code, vars: err.vars } : { ok: false, error: 'Serverfehler.' });
    }
  });
}

export const amount = z.number().int().positive();
export const empty = z.object({}).passthrough();
