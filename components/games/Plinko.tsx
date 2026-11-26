'use client';

import { Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { coins } from '@/lib/format';
import { PLINKO, PLINKO_RISK_LABEL, PLINKO_ROWS, type PlinkoRisk } from '@/lib/solo';
import { useLive } from '../SocketProvider';
import { BetInput } from '../ui';
import { GameFrame } from './GameFrame';
import { sound } from './sound';
import { useT } from '@/components/I18n';

type Drop = { path: number[]; slot: number; multiplier: number; payout: number };
type Ball = Drop & { id: number; start: number; bet: number };

const DURATION = 1200;
const AUTO = [0, 10, 25, 50, 100];
const AUTO_EVERY_MS = 700; // a new ball while the last ones are still falling
const GAP = 10; // distance between pegs in SVG units
const TOP = 8;
const WIDTH = (PLINKO_ROWS + 3) * GAP;
const HEIGHT = TOP + PLINKO_ROWS * GAP + 4;
const CX = WIDTH / 2;

const PEGS = Array.from({ length: PLINKO_ROWS }, (_, r) => Array.from({ length: r + 3 }, (_, j) => [CX + (j - (r + 2) / 2) * GAP, TOP + r * GAP]));

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${coins(Math.abs(n))}`;
const tone = (m: number) => (m >= 10 ? 'bg-loss/20 text-loss' : m >= 2 ? 'bg-gold/15 text-gold' : m >= 1 ? 'bg-accent/15 text-accent' : 'bg-raised text-muted');

/** Ball position at `t` (0–1): it sits on peg k of its path after k bounces, falling with gravity in between. */
function ballAt(path: number[], t: number) {
  const steps = path.length;
  const pos = Math.min(t, 0.9999) * steps;
  const k = Math.floor(pos);
  const f = pos - k;
  const rights = path.slice(0, k).reduce((a, b) => a + b, 0);
  const x0 = CX + (rights - k / 2) * GAP;
  const x1 = x0 + (path[k] - 0.5) * GAP;
  const y0 = TOP + k * GAP - 3;
  return { x: x0 + (x1 - x0) * f, y: y0 + GAP * f * f };
}

export function Plinko() {
  const t = useT();
  const { call, balance, holdBalance, shiftBalance } = useLive();
  const [amount, setAmount] = useState(100);
  const [risk, setRisk] = useState<PlinkoRisk>('medium');
  const [balls, setBalls] = useState<Ball[]>([]);
  const [results, setResults] = useState<(Drop & { bet: number })[]>([]);
  const [now, setNow] = useState(0);
  const [hit, setHit] = useState<{ id: number; slot: number; net: number } | null>(null);
  const [auto, setAuto] = useState(0);
  const [session, setSession] = useState({ balls: 0, net: 0 });
  const nextId = useRef(0);
  const table = PLINKO[risk];

  const animating = balls.length > 0;
  useEffect(() => {
    if (!animating) return;
    let frame = requestAnimationFrame(function tick(t) {
      setNow(t);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [animating]);

  const drop = async () => {
    const bet = amount;
    if (bet < 1 || bet > balance) return;
    const release = holdBalance();
    const res = await call<Drop>('plinko:drop', { amount: bet, risk });
    if (!res) return release();
    shiftBalance(-bet); // the stake is gone right away …
    const ball: Ball = { ...res, bet, id: nextId.current++, start: performance.now() };
    sound.release();
    res.path.forEach((_, k) => setTimeout(() => sound.plink(k), (k / res.path.length) * DURATION));
    setBalls((b) => [...b, ball]);
    setTimeout(() => {
      shiftBalance(res.payout); // … and the payout arrives when the ball lands
      setBalls((b) => b.filter((x) => x.id !== ball.id));
      setResults((r) => [{ ...res, bet }, ...r].slice(0, 12));
      setSession((s) => ({ balls: s.balls + 1, net: s.net + res.payout - bet }));
      setHit({ id: ball.id, slot: res.slot, net: res.payout - bet });
      release();
      if (res.multiplier >= 2) sound.win(res.multiplier >= 10 ? 2 : 1);
      else if (res.multiplier >= 1) sound.gem();
      else sound.stop();
    }, DURATION);
  };

  // Autoplay drops a ball every AUTO_EVERY_MS and stops by itself when the balance can't cover the stake.
  const dropRef = useRef(drop);
  dropRef.current = drop;
  const live = useRef({ amount, balance });
  live.current = { amount, balance };
  useEffect(() => {
    if (auto <= 0) return;
    const id = setInterval(() => {
      if (live.current.amount > live.current.balance) return setAuto(0);
      setAuto((a) => Math.max(0, a - 1));
      void dropRef.current();
    }, AUTO_EVERY_MS);
    return () => clearInterval(id);
  }, [auto > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const stage = (
    <div className="panel p-3 sm:p-6">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="mx-auto block w-full max-w-xl" role="img" aria-label={t('Plinko-Brett')}>
        {PEGS.flat().map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.1} className="fill-faint" />)}
        {balls.map((b) => {
          const f = Math.max(0, now - b.start) / DURATION;
          const { x, y } = ballAt(b.path, f);
          return (
            <g key={b.id}>
              {[0.05, 0.1].map((lag, i) => {
                const q = ballAt(b.path, Math.max(0, f - lag));
                return <circle key={i} cx={q.x} cy={q.y} r={2.2 - i * 0.6} className="fill-accent" opacity={0.35 - i * 0.15} />;
              })}
              <circle cx={x} cy={y} r={2.2} className="fill-accent" />
            </g>
          );
        })}
      </svg>
      <div className="mx-auto grid max-w-xl gap-px" style={{ gridTemplateColumns: `repeat(${table.length}, minmax(0, 1fr))`, paddingInline: `${(GAP / WIDTH) * 100}%` }}>
        {table.map((m, i) => {
          const hot = hit?.slot === i;
          return (
            // the whole cell remounts on every hit, which restarts its animation (no stray copies)
            <span key={hot ? `${i}-${hit.id}` : i} className="relative">
              <span className={`num block rounded py-1 text-center text-[9px] font-medium sm:text-xs ${tone(m)} ${hot ? 'pop-in ring-2 ring-fg/70' : ''}`}>{m}</span>
              {hot && (
                <span className={`plinko-float num pointer-events-none absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-xs font-semibold whitespace-nowrap sm:text-sm ${hit.net >= 0 ? 'text-win' : 'text-loss'}`}>
                  {signed(hit.net)}
                </span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );

  const controls = (
    <div className="card space-y-4">
      <BetInput value={amount} onChange={setAmount} balance={balance} />
      <div>
        <label className="label">{t('Risiko')}</label>
        <div className="flex gap-2">
          {(Object.keys(PLINKO) as PlinkoRisk[]).map((r) => (
            <button key={r} className={risk === r ? 'chip-active' : 'chip'} onClick={() => setRisk(r)}>{t(PLINKO_RISK_LABEL[r])}</button>
          ))}
        </div>
      </div>
      {auto > 0 ? (
        <button className="btn-secondary h-12 w-full text-base" onClick={() => setAuto(0)}>
          <Square className="h-4 w-4" /> {t('Stopp')} ({auto})
        </button>
      ) : (
        <button className="btn-primary h-12 w-full text-base" disabled={amount < 1 || amount > balance} onClick={drop}>{t('Ball fallen lassen')}</button>
      )}
      <div>
        <p className="label">Autoplay</p>
        <div className="grid grid-cols-5 gap-1.5">
          {AUTO.map((n) => (
            <button key={n} className={auto === n && n === 0 ? 'chip-active' : 'chip'} disabled={n > 0 && (amount < 1 || amount > balance)} onClick={() => setAuto(n)}>{n || t('Aus')}</button>
          ))}
        </div>
      </div>
      <p className="text-xs text-faint">
        {PLINKO_ROWS} Reihen · bis {Math.max(...table)}×
        {session.balls > 0 && (
          <>
            {' · '}{t('Sitzung')}: {session.balls} <span className={session.net >= 0 ? 'text-win' : 'text-loss'}>{signed(session.net)}</span>
          </>
        )}
      </p>
    </div>
  );

  const extra = results.length > 0 && (
    <div className="panel">
      <p className="border-b border-line px-4 py-3 text-sm font-semibold">{t('Letzte Bälle')}</p>
      <ul className="divide-y divide-line text-sm">
        {results.map((r, i) => (
          <li key={i} className="flex justify-between gap-2 px-4 py-2.5">
            <span className="num text-muted">
              {coins(r.bet)} · {r.multiplier}× = {coins(r.payout)}
            </span>
            <span className={`num font-medium ${r.payout >= r.bet ? 'text-win' : 'text-loss'}`}>{signed(r.payout - r.bet)}</span>
          </li>
        ))}
      </ul>
    </div>
  );

  return <GameFrame title="Plinko" subtitle={t('Lass die Kugel fallen und hoff auf die Ränder.')} stage={stage} controls={controls} extra={extra} />;
}
