import { describeHand } from './cards';

// Poker table state and the pure helpers around it (the socket handlers live in poker.ts).
export const MAX_SEATS = 6;
export const SMALL_BLIND = 50;
export const BIG_BLIND = 100;
export const BOT_STACK = 10_000;
export const TURN_MS = 20_000;
export const NEXT_HAND_MS = 5_000;
export const BOT_NAMES = ['Ace', 'Blitz', 'Cobra', 'Dice', 'Echo'];
export const LOG_SIZE = 8;

export type Seat = {
  userId: string | null; // null = bot
  name: string;
  stack: number;
  cards: string[];
  bet: number; // this street
  total: number; // this hand
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  away: boolean; // left mid-hand, cashed out after it
  lastAction: string; // shown on the seat, cleared each street
};

export type Table = {
  id: string;
  isPrivate: boolean;
  phase: 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  seats: Seat[];
  board: string[];
  deck: string[];
  button: number;
  toAct: number;
  currentBet: number;
  minRaise: number;
  deadline: number;
  results: { name: string; won: number; hand?: string }[];
  log: string[];
  timer?: NodeJS.Timeout;
};

export const tables = new Map<string, Table>();
export const tableOf = new Map<string, string>();
export const seating = new Set<string>(); // users whose buy-in is in flight

export const inHand = (s: Seat) => !s.folded && s.cards.length > 0;
export const canAct = (s: Seat) => inHand(s) && !s.allIn;

/** Splits the pot into side pots by contribution level; returns chips won per seat index. */
export function splitPots(seats: { total: number; folded: boolean; score: number }[]) {
  const won = seats.map(() => 0);
  const levels = [...new Set(seats.map((s) => s.total).filter((t) => t > 0))].sort((a, b) => a - b);
  let prev = 0;
  for (const level of levels) {
    const pot = seats.reduce((sum, s) => sum + Math.max(0, Math.min(s.total, level) - prev), 0);
    const eligible = seats.map((s, i) => ({ ...s, i })).filter((s) => !s.folded && s.total >= level);
    // A level only folded players reached (can't normally happen) goes to the best live hand.
    const contenders = eligible.length ? eligible : seats.map((s, i) => ({ ...s, i })).filter((s) => !s.folded);
    const best = Math.max(...contenders.map((s) => s.score));
    const winners = contenders.filter((s) => s.score === best);
    winners.forEach((w, k) => (won[w.i] += Math.floor(pot / winners.length) + (k < pot % winners.length ? 1 : 0)));
    prev = level;
  }
  return won;
}

export const publicView = (t: Table, viewerId: string | null) => ({
  id: t.id,
  isPrivate: t.isPrivate,
  phase: t.phase,
  board: t.board,
  button: t.button,
  toAct: t.phase === 'waiting' || t.phase === 'showdown' ? -1 : t.toAct,
  currentBet: t.currentBet,
  minRaise: t.minRaise,
  deadline: t.deadline,
  pot: t.seats.reduce((s, x) => s + x.total, 0),
  results: t.results,
  log: t.log,
  seats: t.seats.map((s) => ({
    name: s.name,
    isBot: !s.userId,
    isMe: !!viewerId && s.userId === viewerId && !s.away,
    stack: s.stack,
    bet: s.bet,
    folded: s.folded,
    allIn: s.allIn,
    lastAction: s.lastAction,
    // Only the viewer gets their own hand strength; at showdown everyone sees the live hands.
    hand: s.cards.length && (s.userId === viewerId || (t.phase === 'showdown' && inHand(s))) ? describeHand([...s.cards, ...t.board]) : null,
    cards: s.userId === viewerId || (t.phase === 'showdown' && inHand(s)) ? s.cards : s.cards.map(() => '??'),
  })),
});
