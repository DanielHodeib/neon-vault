'use server';

import type { Role } from '@prisma/client';
import { refresh } from 'next/cache';
import { z } from 'zod';

import { parse, passwordSchema, run, type ActionState } from '@/lib/action';
import { requireRole } from '@/lib/auth';
import { db, disconnectUser, emitToUser, notify, UserError } from '@/lib/hub';
import { canManage, mayManage, ROLES } from '@/lib/roles';
import { audit } from '@/lib/audit';
import { setBalanceTo, setMute } from '@/lib/moderation';
import { hashPassword } from '@/lib/password';
import { applyLedger } from '@/lib/wallet';

const PERMANENT = new Date('9999-12-31');

/** Loads the target and checks the actor may touch them; `self` also allows the owner's own account. */
async function target(min: Role, userId: string, { self = false } = {}) {
  const actor = await requireRole(min);
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new UserError('Spieler nicht gefunden.');
  if (!mayManage(actor, user, { self })) throw new UserError('Keine Berechtigung für diesen Spieler.');
  return { actor, user };
}

export async function banUser(_: ActionState, form: FormData) {
  return run(async () => {
    const { userId, hours, reason } = parse(
      z.object({ userId: z.string(), hours: z.coerce.number().int().min(0).max(87_600, 'Höchstens 10 Jahre – 0 = dauerhaft.'), reason: z.string().trim().max(200) }),
      form,
    );
    const { actor, user } = await target('MODERATOR', userId);
    const bannedUntil = hours === 0 ? PERMANENT : new Date(Date.now() + hours * 3_600_000);
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { bannedUntil, banReason: reason || null } }),
      db.session.deleteMany({ where: { userId: user.id } }),
    ]);
    disconnectUser(user.id);
    await audit(actor, 'Sperre', user, `${hours === 0 ? 'dauerhaft' : `${hours} h`}${reason ? ` – ${reason}` : ''}`);
    refresh();
    return `${user.username} gesperrt (${hours === 0 ? 'dauerhaft' : `${hours} h`}) von ${actor.username}.`;
  });
}

export async function unbanUser(userId: string) {
  const { actor, user } = await target('MODERATOR', userId);
  await db.user.update({ where: { id: user.id }, data: { bannedUntil: null, banReason: null } });
  await audit(actor, 'Sperre aufgehoben', user);
  refresh();
}

export async function setRole(userId: string, role: Role) {
  return run(async () => {
    const { actor, user } = await target('ADMIN', userId);
    if (!ROLES.includes(role) || !canManage(actor.role, role)) throw new UserError('Diese Rolle darfst du nicht vergeben.');
    await db.user.update({ where: { id: user.id }, data: { role } });
    disconnectUser(user.id); // reconnect picks up the new role
    await notify(user.id, 'Neue Rolle', `Du bist jetzt ${role}.`);
    await audit(actor, 'Rolle', user, `${user.role} → ${role}`);
    refresh();
    return `${user.username} ist jetzt ${role}.`;
  });
}

export async function adjustUser(_: ActionState, form: FormData) {
  return run(async () => {
    const { userId, balance, setBalance, xp, password } = parse(
      z.object({
        userId: z.string(),
        balance: z.coerce.number().int(),
        setBalance: z.union([z.literal(''), z.coerce.number().int().min(0, 'Guthaben kann nicht negativ sein.').max(1e12, 'Höchstens 1 Billion NVC.')]).default(''),
        xp: z.coerce.number().int(),
        password: z.union([z.literal(''), passwordSchema]),
      }),
      form,
    );
    const { actor, user } = await target('ADMIN', userId, { self: true });
    if (password && user.id === actor.id) throw new UserError('Dein eigenes Passwort änderst du in den Einstellungen.');
    let change = balance;
    if (setBalance !== '') change = await setBalanceTo(user.id, setBalance, `gesetzt auf ${setBalance} von ${actor.username}`); // an exact value wins over ±
    else if (balance) await applyLedger([{ userId: user.id, amount: balance, kind: 'ADMIN', note: `von ${actor.username}` }]);
    if (xp) await db.user.update({ where: { id: user.id }, data: { xp: Math.max(0, user.xp + xp) } });
    if (password) {
      await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
      await db.session.deleteMany({ where: { userId: user.id } });
      disconnectUser(user.id);
    }
    const changes = [setBalance !== '' ? `Guthaben auf ${setBalance} NVC gesetzt (${change > 0 ? '+' : ''}${change})` : balance && `${balance > 0 ? '+' : ''}${balance} NVC`, xp && `${xp > 0 ? '+' : ''}${xp} XP`, password && 'Passwort'].filter(Boolean);
    if (changes.length) await audit(actor, 'Spieler geändert', user, changes.join(', '));
    refresh();
    return 'Gespeichert.';
  });
}

export async function resetUser(userId: string, what: 'quests' | 'social') {
  const { actor, user } = await target('ADMIN', userId, { self: what === 'quests' });
  await audit(actor, 'Zurückgesetzt', user, what === 'quests' ? 'Quests' : 'Freunde & Blockierte');
  if (what === 'quests') await db.questClaim.deleteMany({ where: { userId: user.id } });
  else await db.$transaction([db.friendship.deleteMany({ where: { OR: [{ fromId: user.id }, { toId: user.id }] } }), db.block.deleteMany({ where: { OR: [{ fromId: user.id }, { toId: user.id }] } })]);
  refresh();
}

export async function deleteUser(userId: string) {
  const { actor, user } = await target('ADMIN', userId);
  await audit(actor, 'Konto gelöscht', user);
  await db.user.delete({ where: { id: user.id } });
  disconnectUser(user.id);
  refresh();
}

/** Quick gift from the player panel (fixed amounts only: bound arguments come from the browser). */
export async function giftUser(userId: string, amount: number) {
  return run(async () => {
    if (![1_000, 10_000, 100_000].includes(amount)) throw new UserError('Ungültiger Betrag.');
    const { actor, user } = await target('ADMIN', userId, { self: true });
    await applyLedger([{ userId: user.id, amount, kind: 'ADMIN', note: `Geschenk von ${actor.username}` }]);
    await audit(actor, 'Geschenk', user, `${amount} NVC`);
    if (user.id !== actor.id) await notify(user.id, 'Geschenk', `${actor.username} schenkt dir ${amount.toLocaleString('de-DE')} NVC.`, { link: '/stats' });
    refresh();
    return `+${amount.toLocaleString('de-DE')} NVC an ${user.username}.`;
  });
}

/** Chat mute for 0 (lift), 5, 30 or 120 minutes. */
export async function muteUser(userId: string, minutes: number) {
  return run(async () => {
    if (![0, 5, 30, 120].includes(minutes)) throw new UserError('Ungültige Dauer.');
    const { actor, user } = await target('MODERATOR', userId);
    await setMute(user.id, minutes);
    await audit(actor, minutes ? 'Stumm' : 'Stumm aufgehoben', user, minutes ? `${minutes} Min.` : undefined);
    emitToUser(user.id, 'toast', minutes ? `Du bist ${minutes} Minuten im Chat stummgeschaltet.` : 'Du darfst wieder im Chat schreiben.');
    refresh();
    return minutes ? `${user.username} ist ${minutes} Min. stumm.` : `${user.username} darf wieder schreiben.`;
  });
}
