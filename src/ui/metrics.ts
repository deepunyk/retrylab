import type { Result } from './engine';
import { fmtMs, fmtPct, fmtX } from './format';

export type LaneId = 'A' | 'B';

export interface Metric {
  key: string;
  label: string;
  hint: string;
  /** Lower is better. Infinity = worst possible, NaN = not applicable. */
  value: (r: Result) => number;
  format: (v: number, r: Result) => string;
}

export const METRICS: Metric[] = [
  {
    key: 'amp',
    label: 'Amplification',
    hint: 'Attempts sent per job. 1× means no retries at all.',
    value: (r) => r.summary.amplification,
    format: (v) => fmtX(v),
  },
  {
    key: 'peak',
    label: 'Peak load vs normal',
    hint: 'Busiest second of traffic compared with normal traffic before the outage.',
    value: (r) => r.summary.peakLoadFactor,
    format: (v) => fmtX(v),
  },
  {
    key: 'rec',
    label: 'Recovery after outage',
    hint: 'Time from the end of the outage until successes are back to normal and the queue has drained.',
    value: (r) => (r.config.server.outage ? (r.summary.recoveryTime ?? Infinity) : NaN),
    format: (v) => (Number.isNaN(v) ? 'no outage' : v === Infinity ? 'never recovered' : fmtMs(v)),
  },
  {
    key: 'aband',
    label: 'Jobs abandoned',
    hint: 'Jobs that ran out of attempts or retry budget.',
    value: (r) => (r.summary.jobs ? r.summary.abandoned / r.summary.jobs : 0),
    format: (v) => fmtPct(v),
  },
  {
    key: 'p50',
    label: 'p50 job latency',
    hint: 'From first attempt to success, completed jobs only.',
    value: (r) => r.summary.p50,
    format: (v) => fmtMs(v),
  },
  {
    key: 'p99',
    label: 'p99 job latency',
    hint: 'From first attempt to success, completed jobs only.',
    value: (r) => r.summary.p99,
    format: (v) => fmtMs(v),
  },
];

function winner(a: number, b: number): LaneId | null {
  if (Number.isNaN(a) || Number.isNaN(b) || a === b) return null;
  if (a === Infinity || b === Infinity) return a === Infinity ? 'B' : 'A';
  const rel = Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-9);
  if (rel < 0.03) return null;
  return a < b ? 'A' : 'B';
}

export function compareLanes(a: Result, b: Result): Record<string, LaneId | null> {
  return Object.fromEntries(METRICS.map((m) => [m.key, winner(m.value(a), m.value(b))]));
}

