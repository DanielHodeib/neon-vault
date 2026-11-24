'use client';

import { useEffect, useRef, useState } from 'react';

import { useT } from '@/components/I18n';
import { AVIA_ITEMS, AVIA_LAND, AVIA_SLOTS, AVIA_WEIGHT_TOTAL, aviaLabel, type AviaItem } from '@/lib/avia';
import { coins } from '@/lib/format';
import { useLive } from '../SocketProvider';
import { BetInput } from '../ui';
import { GameFrame } from './GameFrame';
import { sound } from './sound';

type Result = { items: AviaItem[]; steps: number[]; multiplier: number; landed: boolean; payout: number };

const SPEEDS = [
  { key: 'Langsam', ms: 9000 },
  { key: 'Normal', ms: 6000 },
  { key: 'Schnell', ms: 4000 },
  { key: 'Turbo', ms: 2500 },
] as const;

// Scene in SVG units. The plane takes off from the left ship, passes five items and lands on the right ship or falls into the sea.
const W = 480;
const H = 330;
const SEA = 262;
const SLOT_Y = [160, 104, 168, 110, 158];
const SLOT_X = [104, 172, 240, 308, 376];
const START = { x: 40, y: 244 };
// Waypoints: start deck, five items, end (carrier deck or water). Times are when the plane is at each one.
const TIMES = [0, 0.2, 0.36, 0.52, 0.68, 0.84, 1];
const smooth = (u: number) => u * u * (3 - 2 * u);

function planeAt(p: number, landed: boolean) {
  const end = landed ? { x: 436, y: 238 } : { x: 408, y: 302 };
  const pts = [START, ...SLOT_X.map((x, i) => ({ x, y: SLOT_Y[i] })), end];
  const k = Math.min(TIMES.length - 2, TIMES.findIndex((t, i) => p < TIMES[i + 1] || i === TIMES.length - 2));
  const u = smooth(Math.min(1, Math.max(0, (p - TIMES[k]) / (TIMES[k + 1] - TIMES[k]))));
  return { x: pts[k].x + (pts[k + 1].x - pts[k].x) * u, y: pts[k].y + (pts[k + 1].y - pts[k].y) * u };
}

/** How many items the plane has met at progress `p`. */
const passedAt = (p: number) => TIMES.slice(1, 1 + AVIA_SLOTS).filter((t) => p >= t).length;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const AUTO_ROUNDS = [0, 5, 10, 25, 50];
/** Text for an item as it flies up from the plane (the rocket halves). */
const flyLabel = (item: AviaItem) => (item.kind === 'rocket' ? '÷2' : aviaLabel(item));

/** One slot of the flight path: a dashed "?" until the plane is near, then the item; after the pick-up it bursts. */
function ItemBubble({ item, x, y, reveal, age }: { item: AviaItem | null; x: number; y: number; reveal: number; age: number }) {
  if (!item || reveal < 1) {
    const grow = item ? reveal : 0;
    return (
      <g transform={`translate(${x} ${y}) scale(${1 + grow * 0.2})`} opacity={0.55 - grow * 0.2}>
        <circle r="17" fill="#fff" fillOpacity=".08" stroke="#fff" strokeOpacity=".6" strokeWidth="1.5" strokeDasharray="4 4" />
        <text textAnchor="middle" dy="5" fontSize="15" fontWeight="700" fill="#fff" fillOpacity=".7">?</text>
      </g>
    );
  }
  const hit = age > 0;
  const rocket = item.kind === 'rocket';
  const nothing = item.kind === 'none';
  const fill = rocket ? '#ef4444' : item.kind === 'mul' ? '#f5b942' : nothing ? '#94a3b8' : '#38bdf8';
  const scale = hit ? 1 + age * 5 : 1;
  const fade = hit ? clamp(1 - age * 9) : 1;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} opacity={fade}>
      <circle r={nothing ? 9 : 20} fill={fill} fillOpacity=".25" stroke={fill} strokeWidth="2" />
      {!nothing && (
        <text textAnchor="middle" dy={rocket ? 7 : 6} fontSize={rocket ? 20 : 16} fontWeight="700" fill="#fff" style={{ fontFamily: 'var(--font-jetbrains-mono), monospace' }}>
          {rocket ? '🚀' : aviaLabel(item)}
        </text>
      )}
    </g>
  );
}

function Plane({ x, y, angle }: { x: number; y: number; angle: number }) {
  // Side view, nose to the right.
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(1.2)`}>
      <polygon points="-17,-1 -26,-13 -20,-13 -12,-3" fill="#b91c1c" />
      <ellipse cx="0" cy="0" rx="18" ry="6.5" fill="#ef4444" />
      <path d="M-4 1 L-12 12 L-5 12 L6 2z" fill="#dc2626" stroke="#fca5a5" strokeWidth=".8" />
      <path d="M-3 -2 L-11 -12 L-4 -12 L6 -3z" fill="#b91c1c" />
      <path d="M3 -6 q7 -1 11 3 h-11z" fill="#bfe3ff" />
      <rect x="17" y="-7" width="2" height="14" rx="1" fill="#e5e7eb" fillOpacity=".85" />
      <circle cx="18" cy="0" r="1.8" fill="#f5b942" />
    </g>
  );
}

/** Avia Masters: the server decides the whole flight at once, this plays it back. */
export function Avia() {
  const t = useT();
  const { call, balance, holdBalance, shiftBalance } = useLive();
  const [amount, setAmount] = useState(100);
  const [speed, setSpeed] = useState<number>(1);
  const [autoPick, setAutoPick] = useState(0); // rounds chosen for autoplay (0 = off)
  const [auto, setAuto] = useState(0); // rounds still to play after the current one
  const [busy, setBusy] = useState(false);
  const [flight, setFlight] = useState<Result | null>(null);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);
  const [history, setHistory] = useState<Result[]>([]);
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const passed = flight ? passedAt(progress) : 0;
  const shownMultiplier = flight ? (passed === 0 ? 1 : flight.steps[passed - 1]) : 1;
  const lastKind = flight && passed > 0 ? flight.items[passed - 1].kind : 'none';

  // One sound per item the plane meets.
  const lastSound = useRef(0);
  useEffect(() => {
    if (!flight || passed === 0 || passed === lastSound.current) return;
    lastSound.current = passed;
    const item = flight.items[passed - 1];
    if (item.kind === 'rocket') sound.bomb();
    else if (item.kind !== 'none') sound.gem();
  }, [passed, flight]);

  const play = async (fromAuto = false) => {
    if (busy) return;
    setBusy(true);
    setDone(false);
    setFlight(null);
    setProgress(0);
    lastSound.current = 0;
    if (fromAuto) setAuto((a) => Math.max(0, a - 1));
    const release = holdBalance(25_000);
    const res = await call<Result>('avia:play', { amount });
    if (!res) {
      setAuto(0); // e.g. not enough balance: autoplay ends
      setBusy(false);
      return release();
    }
    shiftBalance(-amount);
    setFlight(res);
    const ms = SPEEDS[speed].ms;
    const start = performance.now();
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf.current);
      setProgress(1);
      setDone(true);
      setHistory((h) => [res, ...h].slice(0, 12));
      shiftBalance(res.payout);
      release();
      setBusy(false);
      if (!res.landed) sound.lose();
      else if (res.multiplier >= 10) sound.big();
      else sound.win(res.payout >= amount ? 2 : 1);
    };
    sound.start();
    raf.current = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - start) / ms);
      setProgress(p);
      if (p < 1) raf.current = requestAnimationFrame(step);
      else finish();
    });
    // Background tabs pause animation frames; the round still has to end.
    setTimeout(finish, ms + 400);
  };

  // Autoplay: a short pause after each round, then the next one.
  useEffect(() => {
    if (auto <= 0 || busy) return;
    const id = setTimeout(() => void play(true), 900);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- play is recreated every render; only a finished round or a changed count may trigger it
  }, [auto, busy]);

  const start = () => {
    setAuto(autoPick > 1 ? autoPick - 1 : 0);
    void play();
  };

  const landed = flight?.landed ?? true;
  const pos = planeAt(progress, landed);
  const ahead = planeAt(Math.min(1, progress + 0.01), landed);
  const idle = !flight;
  const pitch = (Math.atan2(ahead.y - pos.y, ahead.x - pos.x) * 180) / Math.PI;
  const angle = idle ? -4 : Math.max(-32, Math.min(32, pitch)); // never nose-diving on the steep legs
  const splash = done && flight && !flight.landed;
  const win = done && flight?.landed;
  // How long ago (in flight progress) each item was picked up; negative = still ahead.
  const ageOf = (i: number) => progress - TIMES[i + 1];
  const rocketAge = flight ? flight.items.reduce<number>((min, item, i) => (item.kind === 'rocket' && ageOf(i) > 0 && ageOf(i) < min ? ageOf(i) : min), 1) : 1;
  const shake = rocketAge < 0.07 ? Math.sin(rocketAge * 260) * 3 : 0;
  const trail = flight ? Array.from({ length: 28 }, (_, k) => planeAt((progress * k) / 27, landed)) : [];
  const pct = (w: number) => ((w / AVIA_WEIGHT_TOTAL) * 100).toFixed(w / AVIA_WEIGHT_TOTAL < 0.01 ? 2 : 1);

  const stage = (
    <div className="panel overflow-hidden p-0">
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Avia Masters">
          <defs>
            <linearGradient id="avia-sky" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#1e3a8a" />
              <stop offset="1" stopColor="#3b82f6" />
            </linearGradient>
            <linearGradient id="avia-sea" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#0c4a8a" />
              <stop offset="1" stopColor="#082f5c" />
            </linearGradient>
          </defs>
          <rect width={W} height={SEA} fill="url(#avia-sky)" />
          <g className="avia-cloud" fill="#fff" fillOpacity=".5">
            <ellipse cx="80" cy="46" rx="34" ry="10" />
            <ellipse cx="260" cy="30" rx="44" ry="11" />
            <ellipse cx="410" cy="60" rx="34" ry="10" />
            <ellipse cx="170" cy="86" rx="26" ry="7" />
          </g>
          <rect y={SEA} width={W} height={H - SEA} fill="url(#avia-sea)" />
          {/* take-off ship and landing ship; the carrier lights up on a landing */}
          <g fill="#64748b">
            <polygon points="2,262 78,262 68,280 12,280" />
            <rect x="2" y="252" width="76" height="10" fill="#94a3b8" />
          </g>
          <g fill="#64748b">
            <polygon points="384,262 478,262 468,282 394,282" />
            <rect x="384" y="249" width="94" height="13" fill={win ? '#bbf7d0' : '#94a3b8'} />
            <rect x="392" y="254" width="78" height="2" fill="#f5b942" />
          </g>
          {idle && <path d={`M${START.x} ${START.y} ${SLOT_X.map((x, i) => `L${x} ${SLOT_Y[i]}`).join(' ')} L436 238`} fill="none" stroke="#fff" strokeOpacity=".18" strokeWidth="2" strokeDasharray="3 7" />}
          {trail.length > 1 && <polyline points={trail.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#fff" strokeOpacity=".4" strokeWidth="2.5" strokeDasharray="2 6" strokeLinecap="round" />}
          {SLOT_X.map((x, i) => (
            <ItemBubble key={i} item={flight?.items[i] ?? null} x={x} y={SLOT_Y[i]} reveal={flight ? clamp((progress - (TIMES[i + 1] - 0.16)) / 0.06) : 0} age={flight ? ageOf(i) : -1} />
          ))}
          {/* rocket hit: fireball, and the picked-up value floats away */}
          {flight?.items.map((item, i) => {
            const age = ageOf(i);
            if (item.kind === 'none' || age <= 0) return null;
            return (
              <g key={i}>
                {item.kind === 'rocket' && age < 0.1 && <circle cx={SLOT_X[i]} cy={SLOT_Y[i]} r={14 + age * 320} fill="#f97316" fillOpacity={clamp(0.7 - age * 7)} stroke="#fde047" strokeWidth="3" strokeOpacity={clamp(1 - age * 10)} />}
                {age < 0.16 && (
                  <text x={SLOT_X[i]} y={SLOT_Y[i] - 26 - age * 220} textAnchor="middle" fontSize="20" fontWeight="800" fill={item.kind === 'rocket' ? '#fca5a5' : '#fde68a'} fillOpacity={clamp(1 - age / 0.16)} stroke="#0b1020" strokeWidth="3" paintOrder="stroke" style={{ fontFamily: 'var(--font-jetbrains-mono), monospace' }}>
                    {flyLabel(item)}
                  </text>
                )}
              </g>
            );
          })}
          {!splash && (
            <g transform={`translate(${shake} 0)`}>
              <g className={idle ? 'avia-bob' : undefined}>
                <Plane x={pos.x} y={pos.y} angle={angle} />
              </g>
            </g>
          )}
          {/* water in front of the plane: it really sinks when it misses the carrier */}
          <rect y={SEA} width={W} height={H - SEA} fill="#0c4a8a" fillOpacity=".5" />
          <path d={`M0 ${SEA} q30 -8 60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 V${SEA + 6} H0z`} fill="#38bdf8" fillOpacity=".35" />
          {splash && [0, 0.18].map((delay) => <ellipse key={delay} className="avia-ring" cx={408} cy={SEA + 6} rx="26" ry="8" fill="none" stroke="#bfe3ff" strokeWidth="3" style={{ animationDelay: `${delay}s` }} />)}
        </svg>
      </div>
      <p key={passed} className={`num pt-3 text-center text-4xl font-bold ${passed > 0 ? 'avia-pop' : ''} ${flight && shownMultiplier < 1 ? 'text-loss' : lastKind === 'rocket' ? 'text-loss' : 'text-gold'}`} aria-label={t('Multiplikator')}>
        ×{shownMultiplier.toFixed(2)}
      </p>
      <p className="num flex min-h-6 flex-wrap items-center justify-center gap-1.5 px-4 pt-1 text-xs text-muted">
        {flight?.items.slice(0, passed).map((item, i) => (
          <span key={i} className={`chip ${item.kind === 'rocket' ? 'text-loss' : item.kind === 'none' ? 'opacity-50' : 'text-gold'}`}>
            {item.kind === 'none' ? '·' : flyLabel(item)}
          </span>
        ))}
      </p>
      <p className={`min-h-6 px-4 pb-4 pt-2 text-center text-sm ${win ? 'text-win' : splash ? 'text-loss' : 'text-muted'}`}>
        {done && flight
          ? flight.landed
            ? t('Gelandet mit ×{x} · +{n} NVC', { x: flight.multiplier.toFixed(2), n: coins(flight.payout) })
            : t('Ins Wasser gestürzt – der Einsatz ist weg.')
          : busy
            ? t('Das Flugzeug ist unterwegs …')
            : t('{plus} addiert, {times} multipliziert, 🚀 halbiert. Landet es auf dem Träger, zahlt Einsatz × Multiplikator – sonst nichts.', { plus: '+n', times: '×n' })}
      </p>
    </div>
  );

  const controls = (
    <div className="card space-y-4">
      <BetInput value={amount} onChange={setAmount} balance={balance} />
      <div>
        <p className="label">{t('Tempo')}</p>
        <div className="grid grid-cols-4 gap-1.5">
          {SPEEDS.map((s, i) => (
            <button key={s.key} className={`${speed === i ? 'btn-primary' : 'btn-secondary'} px-0 text-xs`} onClick={() => setSpeed(i)} disabled={busy}>
              {t(s.key)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="label">{t('Autoplay')}</p>
        <div className="grid grid-cols-5 gap-1.5">
          {AUTO_ROUNDS.map((n) => (
            <button key={n} className={`${autoPick === n ? 'btn-primary' : 'btn-secondary'} px-0 text-xs`} onClick={() => setAutoPick(n)} disabled={busy || auto > 0}>
              {n === 0 ? t('Aus') : n}
            </button>
          ))}
        </div>
      </div>
      <p className="flex justify-between text-sm text-muted">
        {t('Landechance')} <span className="num">{(AVIA_LAND * 100).toFixed(1)} %</span>
      </p>
      {auto > 0 ? (
        <button className="btn-secondary h-12 w-full text-base" onClick={() => setAuto(0)}>
          {t('Stopp · noch {n}', { n: auto })}
        </button>
      ) : (
        <button className="btn-primary h-12 w-full text-base" onClick={start} disabled={busy}>
          {busy ? t('Unterwegs …') : t('Starten')}
        </button>
      )}
    </div>
  );

  const extra = (
    <>
      {history.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {history.map((r, i) => (
            <span key={i} title={r.items.filter((x) => x.kind !== 'none').map(flyLabel).join(' ')} className={`chip num ${r.landed ? (r.payout >= amount ? 'text-win' : 'text-gold') : 'text-loss'}`}>
              {r.landed ? `×${r.multiplier.toFixed(2)}` : '🌊'}
            </span>
          ))}
        </div>
      )}
      <div className="card">
        <p className="label">{t('Pro Slot')}</p>
        <div className="num flex flex-wrap gap-1.5 text-xs">
          {AVIA_ITEMS.filter((x) => x.item.kind !== 'none').map(({ item, weight }, i) => (
            <span key={i} className={`chip ${item.kind === 'rocket' ? 'text-loss' : 'text-gold'}`}>
              {item.kind === 'rocket' ? '🚀 ÷2' : aviaLabel(item)} · {pct(weight)} %
            </span>
          ))}
        </div>
      </div>
    </>
  );

  return <GameFrame title="Avia Masters" subtitle={t('Sammle Items, lande auf dem Träger.')} stage={stage} controls={controls} extra={extra} />;
}
