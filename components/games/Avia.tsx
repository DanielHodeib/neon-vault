'use client';

import { Footprints, Rabbit, Turtle, Zap } from 'lucide-react';
import { useEffect, useReducer, useRef, useState, type CSSProperties } from 'react';

import { useT } from '@/components/I18n';
import { AVIA_ITEMS, AVIA_LAND, AVIA_WEIGHT_TOTAL, aviaLabel, type AviaFlight, type AviaItem } from '@/lib/avia';
import { canStart, isActive, transition } from '@/lib/aviaRound';
import { arcShare, buildScene, itemPos, newHits, phaseAt, posAt, REST_Y, SHIP_HALF, VK, type Scene } from '@/lib/aviaScene';
import { coins } from '@/lib/format';
import { useLive } from '../SocketProvider';
import { BetInput } from '../ui';
import { GameFrame } from './GameFrame';
import { sound } from './sound';

type Result = AviaFlight & { payout: number };
type Hit = { k: number; at: number; item: AviaItem; x: number; y: number }; // world position of the plane at the pick-up

// Flight time per speed. The icons are the original's turtle, walker, rabbit and bolt.
const SPEEDS = [
  { key: 'Langsam', ms: 14000, Icon: Turtle },
  { key: 'Normal', ms: 9500, Icon: Footprints },
  { key: 'Schnell', ms: 6500, Icon: Rabbit },
  { key: 'Turbo', ms: 4000, Icon: Zap },
] as const;
const PRESETS = [10, 50, 100, 500, 1000];
const AUTO_ROUNDS = [0, 5, 10, 25, 50];

// Picture: 360 × 520 units. The camera keeps the plane at AX and follows its climb at 62 %.
const W = 360;
const H = 520;
const KX = 2.3; // pixels per metre of distance
const KY = KX * VK; // … and per metre of altitude
const AX = 150;
const HORIZON = 400; // screen y of the sea level while the plane is on the deck
const FOLLOW = 0.62;
const DECK = 0.5; // altitude of a carrier deck
const GLOW_MS = 1800; // how long a pick-up stays in the list above the plane

const r1 = (v: number) => Math.round(v * 10) / 10; // rounded, so server and browser draw identical coordinates
const mono = { fontFamily: 'var(--font-jetbrains-mono), monospace' } as const;
const STAR = Array.from({ length: 16 }, (_, i) => {
  const a = (Math.PI * i) / 8;
  const rad = i % 2 ? 9 : 18;
  return `${r1(Math.cos(a) * rad)},${r1(Math.sin(a) * rad)}`;
}).join(' ');
const CLOUDS = [
  { x: 20, y: 190, w: 54 },
  { x: 130, y: 120, w: 40 },
  { x: 250, y: 215, w: 62 },
  { x: 330, y: 150, w: 44 },
  { x: 410, y: 235, w: 50 },
  { x: 60, y: 285, w: 46 },
  { x: 480, y: 130, w: 56 },
];

/** A pick-up on the sky: numbers add, ×n multiplies, the small rocket flies in and halves. */
function Mark({ item, x, y }: { item: AviaItem; x: number; y: number }) {
  if (item.kind === 'none') return null;
  if (item.kind === 'rocket') {
    return (
      <g transform={`translate(${x} ${y})`}>
        <path d="M6 -1.5 H30 V1.5 H6z" fill="#fb923c" fillOpacity=".45" />
        <path d="M-9 0 L-3 -3 H8 V3 H-3z" fill="#fbbf24" />
        <path d="M-9 0 L-3 -3 L-3 3z" fill="#ef4444" />
        <path d="M8 -3 L13 -5 L11 0 L13 5 L8 3z" fill="#f97316" />
      </g>
    );
  }
  const big = (item.kind === 'add' && item.n >= 10) || (item.kind === 'mul' && item.n >= 4);
  return (
    <g transform={`translate(${x} ${y})`}>
      {big && <polygon points={STAR} fill="#60a5fa" fillOpacity=".75" />}
      <text textAnchor="middle" dy="5" fontSize={big ? 17 : 15} fontWeight="800" fill="#fff" stroke="#0b1b4d" strokeWidth="2.5" paintOrder="stroke" style={mono}>
        {item.kind === 'add' ? item.n : aviaLabel(item)}
      </text>
    </g>
  );
}

function Carrier({ x, deck, lit }: { x: number; deck: number; lit: boolean }) {
  const half = r1(SHIP_HALF * KX);
  return (
    <g transform={`translate(${x} ${deck})`}>
      <polygon points={`${-half},0 ${half},0 ${half - 9},15 ${-half + 12},15`} fill="#3a4a73" />
      <rect x={-half} y="-3" width={half * 2} height="3.5" fill={lit ? '#bbf7d0' : '#98a5c4'} />
      <rect x={-half + 10} y="-1.5" width={half * 2 - 20} height="1" fill="#f5b942" fillOpacity=".8" />
      <rect x={half - 40} y="-17" width="16" height="14" fill="#56688f" />
      <rect x={half - 37} y="-24" width="3" height="8" fill="#98a5c4" />
      <rect x={-half + 14} y="-6" width="12" height="3" fill="#56688f" />
    </g>
  );
}

function Biplane({ x, y, angle, spin }: { x: number; y: number; angle: number; spin: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r1(-angle)}) scale(1.4)`}>
      <polygon points="-15,-1 -24,-10 -19,-10 -11,-3" fill="#b91c1c" />
      <ellipse cx="0" cy="0" rx="16" ry="5.5" fill="#ef4444" />
      <path d="M-8 6 L-6 12 M2 6 L4 12" stroke="#1f2937" strokeWidth="1.6" />
      <circle cx="-6" cy="13" r="2.2" fill="#111827" />
      <circle cx="4" cy="13" r="2.2" fill="#111827" />
      <rect x="-9" y="-11" width="17" height="3" rx="1.5" fill="#dc2626" stroke="#fca5a5" strokeWidth=".6" />
      <rect x="-9" y="5" width="17" height="2.6" rx="1.3" fill="#b91c1c" />
      <path d="M-5 -8 V5 M5 -8 V5" stroke="#fca5a5" strokeWidth="1" />
      <path d="M3 -5.5 q5 -1 8 2.5 h-8z" fill="#bfe3ff" />
      <rect x="15.5" y={spin ? -7 : -4} width="2" height={spin ? 14 : 8} rx="1" fill="#e5e7eb" fillOpacity=".85" />
      <circle cx="16" cy="0" r="1.8" fill="#f5b942" />
    </g>
  );
}

/** Avia Masters: the server decides the whole round; this flies the plane through it and shows what it meets. */
export function Avia() {
  const t = useT();
  const { call, balance, holdBalance, shiftBalance } = useLive();
  const [amount, setAmount] = useState(100);
  const [speed, setSpeed] = useState<number>(1);
  const [autoPick, setAutoPick] = useState(0); // rounds chosen for autoplay (0 = off)
  const [auto, setAuto] = useState(0); // rounds still to play after the current one
  const [round, dispatch] = useReducer(transition, 'IDLE');
  const [result, setResult] = useState<Result | null>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const [tau, setTau] = useState(0); // time share of the flight, 0–1
  const [taken, setTaken] = useState(0); // pick-ups collected so far
  const [hits, setHits] = useState<Hit[]>([]);
  const [now, setNow] = useState(0);
  const [history, setHistory] = useState<Result[]>([]);
  const raf = useRef(0);
  const lock = useRef(false); // set the moment Start is pressed, so a double click can't open two rounds
  const takenRef = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const valid = amount >= 1 && amount <= balance;
  const stateLabel = (round === 'IDLE' || round === 'BETTING') && valid ? 'BETTING' : round;
  const done = round === 'FINISHED';

  const play = async (fromAuto = false) => {
    if (lock.current || !canStart(round) || !valid) return;
    lock.current = true;
    if (round === 'FINISHED') {
      dispatch({ type: 'NEXT' });
      dispatch({ type: 'RESET_DONE' });
    }
    dispatch({ type: 'REQUEST' });
    setResult(null);
    setScene(null);
    setTau(0);
    setTaken(0);
    setHits([]);
    takenRef.current = 0;
    if (fromAuto) setAuto((a) => Math.max(0, a - 1));
    const release = holdBalance(25_000);
    const res = await call<Result>('avia:play', { amount });
    if (!res) {
      // refused (balance, limit, maintenance …): nothing was taken, autoplay ends
      dispatch({ type: 'FAILED' });
      setAuto(0);
      lock.current = false;
      return release();
    }
    shiftBalance(-amount);
    const sc = buildScene(res);
    setResult(res);
    setScene(sc);
    dispatch({ type: 'FLIGHT_STARTED' });

    const ms = SPEEDS[speed].ms;
    const t0 = performance.now();
    let finished = false;
    // One sample of the flight per frame drives everything: position, pick-ups, phase.
    const advance = (time: number, stamp: number) => {
      const s = arcShare(time) * sc.length;
      const got = newHits(sc, s, takenRef.current);
      if (got.length) {
        const at = posAt(sc, s);
        takenRef.current += got.length;
        setTaken(takenRef.current);
        setHits((h) => [...h, ...got.map((k) => ({ k, at: stamp, item: sc.items[k].item, x: at.x, y: at.y }))]);
        for (const k of got) {
          const kind = sc.items[k].item.kind;
          if (kind === 'rocket') sound.bomb();
          else if (kind !== 'none') sound.gem();
        }
      }
      const phase = phaseAt(sc, s, time);
      if (phase !== 'FINISHED') dispatch({ type: 'PHASE', phase });
      setTau(time);
      setNow(stamp);
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf.current);
      advance(1, performance.now()); // picks up anything a skipped frame left behind
      dispatch({ type: 'DONE' });
      setHistory((h) => [res, ...h].slice(0, 12));
      shiftBalance(res.payout);
      release();
      lock.current = false;
      if (!res.landed) sound.lose();
      else if (res.multiplier >= 10) sound.big();
      else sound.win(res.payout >= amount ? 2 : 1);
    };
    sound.start();
    raf.current = requestAnimationFrame(function step(stamp) {
      const time = Math.min(1, (stamp - t0) / ms);
      if (time < 1) {
        advance(time, stamp);
        raf.current = requestAnimationFrame(step);
      } else finish();
    });
    // Background tabs pause animation frames; the round still has to end.
    setTimeout(finish, ms + 400);
  };

  // Autoplay: a short pause after each round, then the next one.
  useEffect(() => {
    if (auto <= 0 || !done) return;
    const id = setTimeout(() => void play(true), 900);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- play is recreated every render; only a finished round or a changed count may trigger it
  }, [auto, done]);

  const start = () => {
    setAuto(autoPick > 1 ? autoPick - 1 : 0);
    void play();
  };

  // ---- what is on screen now, all derived from (scene, tau, taken) ----
  const arc = scene ? arcShare(tau) * scene.length : 0;
  const plane = scene ? posAt(scene, arc) : { x: 0, y: REST_Y, angle: 4 };
  const cam = FOLLOW * Math.max(0, plane.y);
  const sx = (x: number) => r1(AX + (x - plane.x) * KX);
  const sy = (y: number) => r1(HORIZON + (cam - y) * KY);
  const multiplier = result && taken > 0 ? result.steps[taken - 1] : 1;
  const lost = done && result && !result.landed;
  const won = done && result?.landed;
  const waterY = sy(0);
  const stack = hits.filter((h) => h.item.kind !== 'none' && !done && now - h.at < GLOW_MS).slice(-6).reverse();

  const startButton = (
    <>
      {auto > 0 ? (
        <button className="btn-secondary h-12 w-full text-base" onClick={() => setAuto(0)}>
          {t('Stopp · noch {n}', { n: auto })}
        </button>
      ) : (
        <button className="btn-primary h-12 w-full text-base" onClick={start} disabled={!canStart(round) || !valid}>
          {isActive(round) ? t('Unterwegs …') : t('Starten')}
        </button>
      )}
    </>
  );

  const stage = (
    <div className="panel overflow-hidden p-0">
      <div className="mx-auto w-[min(100%,calc(44svh*0.692))] lg:w-[min(100%,calc(66vh*0.692))]">
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Avia Masters">
          <defs>
            <linearGradient id="avia-sky" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#0a1442" />
              <stop offset="0.7" stopColor="#1c2f7c" />
              <stop offset="1" stopColor="#3b5bb5" />
            </linearGradient>
            <linearGradient id="avia-sea" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#102a73" />
              <stop offset="1" stopColor="#050c33" />
            </linearGradient>
          </defs>
          <rect width={W} height={H} fill="url(#avia-sky)" />
          {/* clouds drift slowly past, slower than the pick-ups */}
          {CLOUDS.map((c, i) => {
            const cx = r1((((c.x - plane.x * KX * 0.3) % 560) + 560) % 560 - 100);
            const cy = r1(waterY - c.y * 0.9);
            return (
              <g key={i} fill="#9db4f0" fillOpacity=".2">
                <ellipse cx={cx} cy={cy} rx={c.w} ry={r1(c.w * 0.26)} />
                <ellipse cx={r1(cx + c.w * 0.4)} cy={r1(cy - c.w * 0.12)} rx={r1(c.w * 0.6)} ry={r1(c.w * 0.24)} />
              </g>
            );
          })}
          <Carrier x={sx(0)} deck={sy(DECK)} lit={false} />
          {scene && <Carrier x={sx(scene.shipX)} deck={sy(DECK)} lit={!!won} />}
          {scene?.decoys.map((d, i) => {
            const x = sx(d.item.kind === 'rocket' ? d.x + 10 : d.x);
            return x > -40 && x < W + 40 ? <Mark key={i} item={d.item} x={x} y={sy(d.y)} /> : null;
          })}
          {scene?.items.map((it, i) => {
            if (i < taken) return null;
            const p = itemPos(it, arc);
            const x = sx(p.x);
            return x > -40 && x < W + 80 ? <Mark key={`m${i}`} item={it.item} x={x} y={sy(p.y)} /> : null;
          })}
          {/* sea in front of the ships and the plane: a miss really goes under */}
          <rect y={waterY} width={W} height={r1(H - waterY + 2)} fill="url(#avia-sea)" fillOpacity=".78" />
          <path d={`M0 ${waterY} H${W}`} stroke="#6f93ff" strokeOpacity=".5" strokeWidth="1.5" />
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const wx = r1((((i * 70 - plane.x * KX) % 420) + 420) % 420 - 30);
            return <path key={i} d={`M${wx} ${r1(waterY + 14 + (i % 3) * 18)} q10 -5 20 0 t20 0`} fill="none" stroke="#6f93ff" strokeOpacity=".28" strokeWidth="1.4" />;
          })}
          {/* rocket hits: fireball and smoke where the plane was */}
          {hits.map((h) => {
            const age = (now - h.at) / 1000;
            if (h.item.kind !== 'rocket' || done || age > 0.9) return null;
            const x = sx(h.x);
            const y = sy(h.y);
            return (
              <g key={h.k} opacity={Math.max(0, 1 - age / 0.9)}>
                <circle cx={x} cy={y} r={r1(8 + age * 46)} fill="#f97316" fillOpacity=".55" />
                <circle cx={x} cy={y} r={r1(4 + age * 24)} fill="#fde68a" />
                {[0, 1, 2, 3, 4].map((n) => (
                  <circle key={n} cx={r1(x - 10 - age * (16 + n * 7))} cy={r1(y + (n - 2) * 5 * (0.4 + age * 2))} r={r1(3 + n * 0.8)} fill="#111827" fillOpacity=".55" />
                ))}
              </g>
            );
          })}
          {!lost && <Biplane x={AX} y={sy(plane.y)} angle={plane.angle} spin={Math.floor(now / 45) % 2 === 0} />}
          {!lost && result && !done && (
            <text x={AX} y={r1(sy(plane.y) - 36)} textAnchor="middle" fontSize="11" fontWeight="700" fill="#fde047" stroke="#0b1b4d" strokeWidth="3" paintOrder="stroke" style={mono}>
              {coins(Math.floor(amount * multiplier))}
            </text>
          )}
          {/* what the plane just picked up climbs above it: green adds, gold multiplies, red halves */}
          {stack.map((h, rank) => {
            const age = now - h.at;
            const kind = h.item.kind;
            return (
              <text key={h.k} x={AX} y={r1(sy(plane.y) - 54 - rank * 15 - age * 0.012)} textAnchor="middle" fontSize="14" fontWeight="800" fillOpacity={Math.max(0, 1 - age / GLOW_MS)} fill={kind === 'rocket' ? '#f87171' : kind === 'mul' ? '#fde047' : '#4ade80'} stroke="#0b1b4d" strokeWidth="3" paintOrder="stroke" style={mono}>
                {kind === 'rocket' ? '/2' : kind === 'add' ? `+${h.item.n}` : aviaLabel(h.item)}
              </text>
            );
          })}
          {lost && scene && (
            <g transform={`translate(${AX} ${waterY})`}>
              {[0, 0.18].map((delay) => (
                <ellipse key={delay} className="avia-ring" cx="0" cy="3" rx="26" ry="8" fill="none" stroke="#bfe3ff" strokeWidth="3" style={{ animationDelay: `${delay}s` }} />
              ))}
              {Array.from({ length: 10 }, (_, i) => (
                <circle key={i} className="avia-spray" cx="0" cy="0" r={2 + (i % 3)} fill="#dbeafe" style={{ '--dx': `${(i - 4.5) * 7}px`, '--dy': `${-(26 + (i % 4) * 12)}px` } as CSSProperties} />
              ))}
            </g>
          )}
        </svg>
      </div>
      <div className="mx-auto flex max-w-[420px] justify-center gap-1.5 px-3 pt-3" role="group" aria-label={t('Tempo')}>
        {SPEEDS.map((s, i) => (
          <button key={s.key} className={`${speed === i ? 'btn-primary' : 'btn-secondary'} h-10 w-14 px-0`} onClick={() => setSpeed(i)} disabled={isActive(round)} aria-label={t(s.key)} title={t(s.key)}>
            <s.Icon size={18} />
          </button>
        ))}
      </div>
      <div className="num mx-auto mt-3 grid max-w-[420px] grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line text-center">
        {[
          [t('Höhe'), `${Math.max(0, scene ? plane.y : 0).toFixed(1)} m`],
          [t('Strecke'), `${Math.max(0, plane.x).toFixed(1)} m`],
          [t('Multiplikator'), `×${multiplier.toFixed(1)}`],
        ].map(([label, value], i) => (
          <div key={label} className="bg-surface px-2 py-2">
            <p className="text-[11px] uppercase tracking-wide text-muted">{label}</p>
            <p className={`text-base font-bold ${i === 2 ? (multiplier < 1 ? 'text-loss' : 'text-gold') : ''}`}>{value}</p>
          </div>
        ))}
      </div>
      <div className="mx-auto mt-3 max-w-[420px] px-3 lg:hidden">{startButton}</div>
      <p className={`min-h-6 px-4 pb-4 pt-3 text-center text-sm ${won ? 'text-win' : lost ? 'text-loss' : 'text-muted'}`} data-state={stateLabel}>
        {done && result
          ? result.landed
            ? t('Gelandet mit ×{x} · +{n} NVC', { x: result.multiplier.toFixed(2), n: coins(result.payout) })
            : t('Ins Wasser gestürzt – der Einsatz ist weg.')
          : isActive(round)
            ? t('Das Flugzeug ist unterwegs …')
            : t('{plus} addiert, {times} multipliziert, 🚀 halbiert. Landet es auf dem Träger, zahlt Einsatz × Multiplikator – sonst nichts.', { plus: '+n', times: '×n' })}
      </p>
    </div>
  );

  const controls = (
    <div className="card space-y-4">
      <BetInput value={amount} onChange={setAmount} balance={balance} />
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button key={p} className={`chip num ${amount === p ? 'chip-active' : ''}`} onClick={() => setAmount(Math.min(p, Math.floor(balance)))} disabled={isActive(round)}>
            {coins(p)}
          </button>
        ))}
      </div>
      <div className="num grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line text-center">
        <div className="bg-surface px-2 py-2">
          <p className="text-[11px] uppercase tracking-wide text-muted">{t('Guthaben')}</p>
          <p className="text-sm font-bold">{coins(balance)}</p>
        </div>
        <div className="bg-surface px-2 py-2">
          <p className="text-[11px] uppercase tracking-wide text-muted">{t('Gesamteinsatz')}</p>
          <p className="text-sm font-bold">{coins(amount)}</p>
        </div>
      </div>
      <div>
        <p className="label">{t('Autoplay')}</p>
        <div className="grid grid-cols-5 gap-1.5">
          {AUTO_ROUNDS.map((n) => (
            <button key={n} className={`${autoPick === n ? 'btn-primary' : 'btn-secondary'} px-0 text-xs`} onClick={() => setAutoPick(n)} disabled={isActive(round) || auto > 0}>
              {n === 0 ? t('Aus') : n}
            </button>
          ))}
        </div>
      </div>
      <p className="flex justify-between text-sm text-muted">
        {t('Landechance')} <span className="num">{(AVIA_LAND * 100).toFixed(1)} %</span>
      </p>
      <div className="hidden lg:block">{startButton}</div>
    </div>
  );

  const pct = (w: number) => ((w / AVIA_WEIGHT_TOTAL) * 100).toFixed(w / AVIA_WEIGHT_TOTAL < 0.01 ? 2 : 1);
  const extra = (
    <>
      {history.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {history.map((h, i) => (
            <span key={i} title={h.items.filter((x) => x.kind !== 'none').map((x) => (x.kind === 'rocket' ? '/2' : aviaLabel(x))).join(' ')} className={`chip num ${h.landed ? (h.payout >= amount ? 'text-win' : 'text-gold') : 'text-loss'}`}>
              {h.landed ? `×${h.multiplier.toFixed(2)}` : '🌊'}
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
