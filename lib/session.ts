import { createHash, randomBytes } from 'node:crypto';

import { db, hub, UserError } from './hub';

// Framework-free session logic, shared by Next (lib/auth.ts) and the socket server.
// __Host- binds the cookie to this exact host over HTTPS; plain http (local dev) can't use the prefix.
export const SESSION_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-nv_session' : 'nv_session';
export const SESSION_DAYS = 30;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function newSession(userId: string) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.session.create({ data: { id: hashToken(token), userId, expiresAt } });
  return { token, expiresAt };
}

/** Names are unique regardless of case ("Daniel" blocks "daniel"); login stays exact. */
export async function createAccount(username: string, passwordHash: string) {
  // Check and insert in one transaction, so two sign-ups at once can't both pass.
  return db
    .$transaction(async (tx) => {
      const taken = await tx.$queryRaw<unknown[]>`SELECT 1 FROM "User" WHERE lower("username") = lower(${username}) LIMIT 1`;
      if (taken.length) throw new UserError('Benutzername ist vergeben.');
      return tx.user.create({ data: { username, passwordHash } });
    })
    .catch((err: { code?: string }) => {
      if (err.code === 'P2002') throw new UserError('Benutzername ist vergeben.');
      throw err;
    });
}

export const sessionRoom = (token: string) => `session:${hashToken(token)}`;

/** Ends one session and cuts its open sockets; other devices of the user stay connected. */
export async function dropSession(token: string) {
  await db.session.deleteMany({ where: { id: hashToken(token) } });
  hub.io?.in(sessionRoom(token)).disconnectSockets(true);
}

export const isBanned = (u: { bannedUntil: Date | null }) => !!u.bannedUntil && u.bannedUntil.getTime() > Date.now();

/** The logged-in, non-banned user for a cookie token, or null. */
export async function userFromToken(token: string | undefined) {
  if (!token) return null;
  const session = await db.session.findUnique({ where: { id: hashToken(token) }, include: { user: true } });
  if (!session || session.expiresAt.getTime() < Date.now() || isBanned(session.user)) return null;
  return session.user;
}

export function readCookie(header: string | undefined, name: string) {
  const match = header?.split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  if (!match) return undefined;
  try {
    return decodeURIComponent(match.slice(name.length + 1));
  } catch {
    return undefined; // broken % sequence
  }
}
