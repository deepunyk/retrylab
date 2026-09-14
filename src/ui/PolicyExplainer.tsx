import type { ReactNode } from 'react';
// Delay-vs-attempt sketches computed from the formulas documented in src/engine/types.ts.
const BASE = 200;
const CAP = 3000;
const RETRY_AFTER = 1000;
const ATTEMPTS = [1, 2, 3, 4, 5, 6];
const W = 168;
const H = 76;
const P = { l: 6, r: 6, t: 8, b: 14 };
const Y_MAX = 3200;

const ax = (a: number) => P.l + ((a - 0.5) / ATTEMPTS.length) * (W - P.l - P.r);
const ay = (ms: number) => H - P.b - (Math.min(ms, Y_MAX) / Y_MAX) * (H - P.t - P.b);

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

const expo = (a: number) => Math.min(CAP, BASE * 2 ** (a - 1));

function Frame({ children }: { children: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mini" aria-hidden="true">
      <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} className="axis-base" />
      <line x1={P.l} x2={W - P.r} y1={ay(CAP)} y2={ay(CAP)} className="grid" />
      <text x={W - P.r} y={ay(CAP) - 2} className="mini-note" textAnchor="end">
        cap
      </text>
      {ATTEMPTS.map((a) => (
        <text key={a} x={ax(a)} y={H - 3} className="mini-note" textAnchor="middle">
          {a}
        </text>
      ))}
      {children}
    </svg>
  );
}

function Dots({ values }: { values: number[] }) {
  return (
    <>
      <polyline points={values.map((v, i) => `${ax(i + 1)},${ay(v)}`).join(' ')} className="mini-line" />
      {values.map((v, i) => (
        <circle key={i} cx={ax(i + 1)} cy={ay(v)} r={2.6} className="mini-dot" />
      ))}
    </>
  );
}

function FullJitter() {
  const r = rng(7);
  return (
    <Frame>
      {ATTEMPTS.map((a) => (
        <g key={a}>
          <rect x={ax(a) - 5} y={ay(expo(a))} width={10} height={ay(0) - ay(expo(a))} rx={2} className="mini-range" />
          {[0, 1, 2].map((k) => (
            <circle key={k} cx={ax(a) + (k - 1) * 2.5} cy={ay(r() * expo(a))} r={1.8} className="mini-dot" />
          ))}
        </g>
      ))}
    </Frame>
  );
}

function Decorrelated() {
  const paths = [11, 23, 42].map((seed) => {
    const r = rng(seed);
    let prev = BASE;
    return ATTEMPTS.map(() => {
      const lo = BASE;
      const hi = prev * 3;
      prev = Math.min(CAP, lo + r() * (hi - lo));
      return prev;
    });
  });
  return (
    <Frame>
      {paths.map((p, i) => (
        <g key={i} opacity={1 - i * 0.28}>
          <Dots values={p} />
        </g>
      ))}
    </Frame>
  );
}

function RetryAfter() {
  return (
    <Frame>
      <line x1={P.l} x2={W - P.r} y1={ay(RETRY_AFTER)} y2={ay(RETRY_AFTER)} className="mini-floor" />
      <text x={W - P.r} y={ay(RETRY_AFTER) + 9} className="mini-note" textAnchor="end">
        Retry-After
      </text>
      <Dots values={ATTEMPTS.map((a) => Math.max(RETRY_AFTER, expo(a)))} />
    </Frame>
  );
}

function Budget() {
  // Retries per second against first attempts, capped at 10% of them.
  const r = rng(3);
  const n = 18;
  const bw = (W - P.l - P.r) / n;
  const first = 2200;
  const cap = first * 0.1 * 4;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mini" aria-hidden="true">
      <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} className="axis-base" />
      {Array.from({ length: n }, (_, i) => {
        const want = i < 4 ? 150 : i < 12 ? 1500 + r() * 1500 : 300 * (18 - i) * 0.3;
        const got = Math.min(want, cap);
        return (
          <g key={i}>
            <rect x={P.l + i * bw + 1} y={ay(want)} width={bw - 2} height={ay(0) - ay(want)} className="mini-range" />
            <rect x={P.l + i * bw + 1} y={ay(got)} width={bw - 2} height={ay(0) - ay(got)} rx={1} className="mini-bar" />
          </g>
        );
      })}
      <line x1={P.l} x2={W - P.r} y1={ay(cap)} y2={ay(cap)} className="mini-floor" />
      <text x={W - P.r} y={ay(cap) - 3} className="mini-note" textAnchor="end">
        budget
      </text>
      <text x={P.l} y={H - 3} className="mini-note">
        time →
      </text>
    </svg>
  );
}

const POLICIES: { name: string; formula: string; text: string; chart: ReactNode }[] = [
  {
    name: 'Immediate',
    formula: 'delay = 0',
    text: 'Every failure is sent again at once. During an outage each client fires as fast as the server can say no.',
    chart: (
      <Frame>
        <Dots values={ATTEMPTS.map(() => 0)} />
      </Frame>
    ),
  },
  {
    name: 'Fixed',
    formula: 'delay = base',
    text: 'Waits a constant time. Clients that failed together retry together, so the spike repeats on a beat.',
    chart: (
      <Frame>
        <Dots values={ATTEMPTS.map(() => BASE)} />
      </Frame>
    ),
  },
  {
    name: 'Exponential',
    formula: 'min(cap, base·2ⁿ⁻¹)',
    text: 'Backs off quickly, but without randomness the retries still arrive in synchronized waves.',
    chart: (
      <Frame>
        <Dots values={ATTEMPTS.map(expo)} />
      </Frame>
    ),
  },
  {
    name: 'Full jitter',
    formula: 'random(0, min(cap, base·2ⁿ⁻¹))',
    text: 'Picks anywhere in the exponential window, which spreads the retries out and flattens the waves.',
    chart: <FullJitter />,
  },
  {
    name: 'Decorrelated jitter',
    formula: 'min(cap, random(base, prev·3))',
    text: 'Each delay grows from the previous one with randomness, so clients drift apart. Three sample clients shown.',
    chart: <Decorrelated />,
  },
  {
    name: 'Honor Retry-After',
    formula: 'max(delay, Retry-After)',
    text: 'On a 429 the client waits at least as long as the server asked. The server sets the pace instead of the client.',
    chart: <RetryAfter />,
  },
  {
    name: 'Retry budget',
    formula: 'retries ≤ 10% of first attempts',
    text: 'Over a 10 s window, retries may not exceed a share of new work. Past it, jobs are abandoned instead of piling on.',
    chart: <Budget />,
  },
];

export function PolicyExplainer() {
  return (
    <section className="explainer" aria-labelledby="policies-title">
      <h2 id="policies-title">What the policies do</h2>
      <p className="section-lede">
        Delay before the next attempt, for attempts 1 to 6, with base 200 ms and cap 3 s. Jitter policies show the range and a few random draws.
      </p>
      <div className="policy-grid">
        {POLICIES.map((p) => (
          <article key={p.name} className="policy">
            {p.chart}
            <h3>{p.name}</h3>
            <code>{p.formula}</code>
            <p>{p.text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
