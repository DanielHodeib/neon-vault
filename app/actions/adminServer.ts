'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';

import { parse, run, type ActionState } from '@/lib/action';
import { requireRole } from '@/lib/auth';
import { announce, cancelCountdown, systemMessage, setMaintenance, startCountdown, startEvent, startRain, stopEvent } from '@/lib/events';
import { EVENT_INFO, EVENT_KEYS, type EventType } from '@/lib/eventTypes';
import { backupNow } from '@/lib/backup';
import { broadcast, hub, UserError } from '@/lib/hub';
import { audit } from '@/lib/audit';
import { dropChat } from '@/lib/chatlog';

export async function setMaintenanceAction(_: ActionState, form: FormData) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    const { on, minutes, delay } = parse(
      z.object({
        on: z.enum(['true', 'false']),
        minutes: z.coerce.number().int().min(0).max(10_080).default(0),
        delay: z.coerce.number().int().min(0).max(120).default(0), // minutes of warning countdown
      }),
      form,
    );
    await audit(actor, on === 'true' ? 'Wartung an' : 'Wartung aus', null, on === 'true' ? `${minutes ? `${minutes} Min.` : 'offen'}${delay ? `, Countdown ${delay} Min.` : ''}` : undefined);
    if (on === 'true' && delay > 0) {
      startCountdown('maintenance', delay * 60, { minutes });
      return `Wartung startet in ${delay} Min. – alle sehen den Countdown.`;
    }
    cancelCountdown();
    await setMaintenance(on === 'true', on === 'true' && minutes ? new Date(Date.now() + minutes * 60_000) : null);
    refresh();
    return on === 'true' ? 'Wartungsmodus aktiv.' : 'Wartungsmodus beendet.';
  });
}

export async function announceAction(_: ActionState, form: FormData) {
  return run(async () => {
    const actor = await requireRole('MODERATOR');
    const { message, persist } = parse(z.object({ message: z.string().trim().min(1).max(300), persist: z.literal('on').optional() }), form);
    await announce(message, actor.username, !!persist);
    await audit(actor, 'Ankündigung', null, `${persist ? 'bleibt im Chat: ' : ''}${message}`.slice(0, 200));
    return 'Gesendet.';
  });
}

export async function eventAction(_: ActionState, form: FormData) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    const data = Object.fromEntries(form);
    const num = (key: string) => (data[key] === undefined || data[key] === '' ? undefined : Number(data[key]));
    const type = String(data.type);

    if (type === 'CHAT_RAIN') {
      const { amount, seconds, players } = parse(
        z.object({ amount: z.number().int().min(1).max(10_000_000), seconds: z.number().int().min(5).max(600), players: z.number().int().min(1).max(100) }),
        { amount: num('p_amount'), seconds: num('p_seconds'), players: num('p_players') },
      );
      if (!startRain(amount, seconds, players, actor.username)) throw new UserError('Es regnet schon.');
      await audit(actor, 'Chat-Rain', null, `${amount} NVC, ${seconds} s, ${players} Spieler`);
      return 'Chat-Rain gestartet.';
    }

    if (!(EVENT_KEYS as string[]).includes(type)) throw new UserError('Unbekanntes Event.');
    const key = type as EventType;
    const { minutes } = parse(z.object({ minutes: z.number().int().min(1).max(180) }), { minutes: num('minutes') ?? EVENT_INFO[key].minutes });
    // Each setting is clamped to its own range in startEvent.
    const params = Object.fromEntries(EVENT_INFO[key].params.map((p) => [p.key, num(`p_${p.key}`) ?? p.def]));
    if (!startEvent(key, minutes, params)) throw new UserError('Es läuft schon ein Event – erst stoppen.');
    await audit(actor, 'Event gestartet', null, `${EVENT_INFO[key].label}, ${minutes} Min.`);
    return `${EVENT_INFO[key].label} gestartet.`;
  });
}

export async function stopEventAction() {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    if (!stopEvent()) throw new UserError('Kein Event aktiv.');
    await audit(actor, 'Event gestoppt');
    return 'Event gestoppt.';
  });
}

/** Switches the server's random events on or off (until the next restart, then on again). */
export async function toggleAutoEvents() {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    hub.autoEvents = !hub.autoEvents;
    await audit(actor, hub.autoEvents ? 'Auto-Events an' : 'Auto-Events aus');
    refresh();
    return hub.autoEvents ? 'Automatische Events an.' : 'Automatische Events aus.';
  });
}

export async function cancelCountdownAction() {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    if (!cancelCountdown()) throw new UserError('Es läuft kein Countdown.');
    await audit(actor, 'Countdown abgesagt');
    return 'Countdown abgesagt.';
  });
}

/** Restarts the app after a countdown. On the server systemd starts it again right away. */
export async function restartAction(seconds: number) {
  return run(async () => {
    const actor = await requireRole('OWNER');
    if (![30, 60, 120, 300].includes(seconds)) throw new UserError('Ungültige Zeit.');
    await audit(actor, 'Neustart', null, `in ${seconds} s`);
    startCountdown('restart', seconds, { onDone: () => process.kill(process.pid, 'SIGINT') });
    return `Neustart in ${seconds} Sekunden angekündigt.`;
  });
}

export async function clearChatAction() {
  return run(async () => {
    const actor = await requireRole('MODERATOR');
    hub.chat = [];
    await dropChat('global');
    await audit(actor, 'Chat geleert');
    broadcast('chatClear', null);
    systemMessage(`Chat wurde von ${actor.username} geleert.`);
    return 'Chat geleert.';
  });
}

export async function backupAction() {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    await backupNow({ force: true });
    await audit(actor, 'Backup');
    return 'Backup gespeichert.';
  });
}
