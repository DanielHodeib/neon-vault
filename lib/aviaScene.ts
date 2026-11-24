// Avia Masters scene: lays out one round in world metres (x = distance, y = altitude) and flies the plane through it.
// Pure and deterministic (seeded), so the browser and the tests build the same picture. The server never sees positions:
// it decides items, multiplier and landing; this file only decides *where* they are drawn and *when* the plane meets them.
import { AVIA_ITEMS, type AviaFlight, type AviaItem } from './avia';

/** One metre of altitude counts this many "distance metres" on screen (the picture is stretched vertically). */
export const VK = 1.9;
/** The plane picks an item up when it comes this close (screen-metric metres). */
export const HIT_R = 4;
/** The carrier is 2 × SHIP_HALF metres long; landing happens at its centre. */
export const SHIP_HALF = 26;
export const TAKEOFF_ARC = 30; // metres of flight that count as take-off
/** Altitude of the plane while it stands on a deck (the deck itself is at 0.5). */
export const REST_Y = 4;
const GAP = 28; // distance between two pick-ups
const FIRST_X = 44;
const DECOYS = 18;
const DECOY_CLEARANCE = 16; // decoys stay this far from the flight line, so the plane never flies through one it does not collect

export type Pt = { x: number; y: number };
export type PathPt = Pt & { s: number }; // s = arc length from the start
export type SceneItem = { i: number; item: AviaItem; x: number; y: number; arc: number };
export type Scene = {
  path: PathPt[];
  length: number;
  items: SceneItem[];
  decoys: { item: AviaItem; x: number; y: number }[];
  /** Where the plane ends: on the carrier (landed) or in the sea. */
  end: Pt;
  shipX: number;
  landed: boolean;
};

/** mulberry32: small seeded random generator. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const metric = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, (a.y - b.y) * VK);

/** Catmull-Rom spline through `pts`; also returns the arc length at each control point. */
function spline(pts: Pt[]) {
  const path: PathPt[] = [];
  const knots: number[] = [];
  let s = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const p0 = pts[Math.max(0, k - 1)];
    const p1 = pts[k];
    const p2 = pts[k + 1];
    const p3 = pts[Math.min(pts.length - 1, k + 2)];
    for (let n = 0; n < 24; n++) {
      const t = n / 24;
      const at = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      const pt = { x: at(p0.x, p1.x, p2.x, p3.x), y: at(p0.y, p1.y, p2.y, p3.y) };
      if (path.length) s += metric(path[path.length - 1], pt);
      if (n === 0) knots.push(s);
      path.push({ ...pt, s });
    }
  }
  const last = pts[pts.length - 1];
  s += metric(path[path.length - 1], last);
  knots.push(s);
  path.push({ ...last, s });
  return { path, knots };
}

export function buildScene(flight: Pick<AviaFlight, 'items' | 'landed' | 'seed'>): Scene {
  const rand = rng(flight.seed);
  const n = flight.items.length;
  // Pick-up positions: a climb, a hump and a descent with some wobble, always inside the sky.
  const spots: Pt[] = flight.items.map((_, i) => {
    const hump = 10 + 24 * Math.sin((Math.PI * (i + 0.6)) / (n + 0.4));
    return { x: FIRST_X + i * GAP + (rand() - 0.5) * 6, y: Math.min(46, Math.max(7, hump + (rand() - 0.5) * 16)) };
  });
  const lastX = spots[n - 1].x;
  const shipX = lastX + 110;
  const side = rand() < 0.5 ? -1 : 1;
  // A miss ends well beside the ship, short of it or past it.
  const endX = flight.landed ? shipX : shipX + side * (74 + rand() * 18);
  const end = { x: endX, y: flight.landed ? REST_Y : 0 };
  const control: Pt[] = [{ x: 0, y: REST_Y }, { x: 16, y: 9 }, ...spots, { x: endX - 34, y: 11 }, end];
  const { path, knots } = spline(control);
  const items = flight.items.map((item, i) => ({ i, item, x: spots[i].x, y: spots[i].y, arc: knots[i + 2] }));

  // Decoys: numbers and rockets the plane flies past but does not collect. They keep clear of the flight line.
  const pool = AVIA_ITEMS.filter((e) => e.item.kind !== 'none');
  const total = pool.reduce((sum, e) => sum + (e.item.kind === 'rocket' ? 140 : e.weight), 0);
  const decoys: Scene['decoys'] = [];
  let rockets = 0;
  for (let tries = 0; tries < 400 && decoys.length < DECOYS; tries++) {
    const at = { x: 20 + rand() * (shipX - 10), y: 5 + rand() * 46 };
    let r = rand() * total;
    const item = pool.find((e) => (r -= e.item.kind === 'rocket' ? 140 : e.weight) < 0)?.item ?? pool[0].item;
    if (item.kind === 'rocket' && rockets >= 4) continue;
    if (path.some((p) => metric(p, at) < DECOY_CLEARANCE) || decoys.some((d) => metric(d, at) < 12)) continue;
    if (item.kind === 'rocket') rockets++;
    decoys.push({ item, ...at });
  }
  return { path, length: path[path.length - 1].s, items, decoys, end, shipX, landed: flight.landed };
}

/** Plane position and nose angle (degrees, screen-up positive) after `s` metres of flight. */
export function posAt(scene: Scene, s: number) {
  const { path } = scene;
  const at = (v: number): Pt => {
    const q = Math.min(scene.length, Math.max(0, v));
    let lo = 0;
    let hi = path.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (path[mid].s <= q) lo = mid;
      else hi = mid;
    }
    const a = path[lo];
    const b = path[hi];
    const u = b.s === a.s ? 0 : (q - a.s) / (b.s - a.s);
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  };
  const p = at(s);
  const before = at(s - 2);
  const after = at(s + 2);
  const angle = (Math.atan2((after.y - before.y) * VK, after.x - before.x) * 180) / Math.PI;
  return { ...p, angle: Math.max(-40, Math.min(40, angle)) };
}

const ACCEL = 0.14; // share of the time spent speeding up after take-off
const BRAKE = 0.2; // … and slowing down for the landing
/** Time (0–1) to distance flown (0–1 of the path): speeds up, cruises, slows down. */
export function arcShare(tau: number) {
  const t = Math.min(1, Math.max(0, tau));
  const v = 1 / (1 - ACCEL / 2 - BRAKE / 2);
  if (t < ACCEL) return (v * t * t) / (2 * ACCEL);
  if (t < 1 - BRAKE) return v * (ACCEL / 2 + (t - ACCEL));
  const r = 1 - t;
  return 1 - (v * r * r) / (2 * BRAKE);
}

/** Where an item is drawn when the plane has flown `s` metres: rockets fly in from ahead and meet the plane. */
export function itemPos(it: SceneItem, s: number): Pt {
  return it.item.kind === 'rocket' ? { x: it.x + 1.8 * Math.max(0, it.arc - s), y: it.y } : it;
}

/**
 * Picks up what the plane touches, strictly in flight order. `taken` items are already collected.
 * An item counts when the plane is within HIT_R of it, or has already flown past it (frames may be skipped).
 */
export function newHits(scene: Scene, s: number, taken: number) {
  const plane = posAt(scene, s);
  const hits: number[] = [];
  for (let k = taken; k < scene.items.length; k++) {
    const it = scene.items[k];
    if (s >= it.arc || metric(plane, itemPos(it, s)) <= HIT_R) hits.push(k);
    else break;
  }
  return hits;
}

export type Phase = 'TAKEOFF' | 'IN_FLIGHT' | 'LANDING' | 'FINISHED';
export function phaseAt(scene: Scene, s: number, tau: number): Phase {
  if (tau >= 1) return 'FINISHED';
  if (s < TAKEOFF_ARC) return 'TAKEOFF';
  return s > scene.items[scene.items.length - 1].arc ? 'LANDING' : 'IN_FLIGHT';
}
