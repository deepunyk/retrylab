// Benchmark scenarios for the Retrylab write-up. Prints markdown tables and writes scripts/bench-results.json.
// Every number is a mean over SEEDS runs of the same config with different seeds.
// Run: npm run bench
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { outageScenario, policies, rateLimitScenario, simulateDetailed } from '../src/engine/index.ts';
import type { Config, RetryPolicy } from '../src/engine/index.ts';

const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);

interface Row {
  label: string;
  /** Fields changed from the section's base config. */
  overrides: Record<string, unknown>;
  seeds: number;
  amplification: number;
  peakLoadFactor: number;
  /** Mean recovery time over the seeds that recovered, ms; null if none did. */
  recoveryTime: number | null;
  recoveredRuns: number;
  completedPct: number;
  abandonedPct: number;
  p50: number;
  p99: number;
  wastedWorkPct: number;
  sentPerSecond: number;
}

interface Section {
  id: string;
  title: string;
  base: Config;
  rows: Row[] | RateRow[];
}

function describePolicy(p: RetryPolicy): string {
  switch (p.kind) {
    case 'none':
      return 'none';
    case 'immediate':
      return 'immediate';
    case 'fixed':
      return `fixed ${p.base} ms`;
    default:
      return `${p.kind} (base ${p.base} ms, cap ${p.cap / 1000} s)`;
  }
}

function run(label: string, base: Config, client: Partial<Config['client']>, server: Partial<Config['server']> = {}): Row {
  const config: Config = { ...base, client: { ...base.client, ...client }, server: { ...base.server, ...server } };
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const amp: number[] = [];
  const peak: number[] = [];
  const rec: number[] = [];
  const done: number[] = [];
  const aband: number[] = [];
  const p50: number[] = [];
  const p99: number[] = [];
  const waste: number[] = [];
  const sentRate: number[] = [];
  for (const seed of SEEDS) {
    const r = simulateDetailed({ ...config, seed });
    const s = r.summary;
    amp.push(s.amplification);
    peak.push(s.peakLoadFactor);
    if (s.recoveryTime !== null) rec.push(s.recoveryTime);
    done.push((100 * s.completed) / s.jobs);
    aband.push((100 * s.abandoned) / s.jobs);
    p50.push(s.p50);
    p99.push(s.p99);
    waste.push(r.stats.serviceMs > 0 ? (100 * r.stats.wastedServiceMs) / r.stats.serviceMs : 0);
    sentRate.push(r.stats.attempts / (config.duration / 1000));
  }
  const overrides: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(client)) overrides[`client.${k}`] = v;
  for (const [k, v] of Object.entries(server)) overrides[`server.${k}`] = v;
  return {
    label,
    overrides,
    seeds: SEEDS.length,
    amplification: mean(amp),
    peakLoadFactor: mean(peak),
    recoveryTime: rec.length > 0 ? mean(rec) : null,
    recoveredRuns: rec.length,
    completedPct: mean(done),
    abandonedPct: mean(aband),
    p50: mean(p50),
    p99: mean(p99),
    wastedWorkPct: mean(waste),
    sentPerSecond: mean(sentRate),
  };
}

interface RateRow {
  label: string;
  overrides: Record<string, unknown>;
  seeds: number;
  sentPerSecond: number;
  rateLimitedPerSecond: number;
  completedPerSecond: number;
  abandonedPerSecond: number;
  p50: number;
  p99: number;
}

/** Steady-state rates from `from` to the end of the run, and latency percentiles of jobs completed in that period. */
function runRate(
  label: string,
  base: Config,
  from: number,
  client: Partial<Config['client']>,
  server: Partial<Config['server']> = {},
): RateRow {
  const config: Config = { ...base, client: { ...base.client, ...client }, server: { ...base.server, ...server } };
  const seconds = (config.duration - from) / 1000;
  const acc = { sent: 0, rl: 0, done: 0, ab: 0, p50: 0, p99: 0 };
  for (const seed of SEEDS) {
    const latencies: number[] = [];
    const firstSent = new Map<number, number>();
    const r = simulateDetailed(
      { ...config, seed },
      {
        onSend(e) {
          if (e.attempt === 1) firstSent.set(e.job, e.t);
        },
        onEnd(e) {
          const start = firstSent.get(e.job)!;
          if (e.outcome === 'ok') {
            if (e.t >= from) latencies.push(e.t - start);
            firstSent.delete(e.job);
          }
        },
        onAbandon(e) {
          firstSent.delete(e.job);
        },
      },
    );
    const steady = r.buckets.filter((b) => b.t >= from);
    acc.sent += steady.reduce((a, b) => a + b.sent, 0) / seconds;
    acc.rl += steady.reduce((a, b) => a + b.rateLimited, 0) / seconds;
    acc.done += steady.reduce((a, b) => a + b.completed, 0) / seconds;
    acc.ab += steady.reduce((a, b) => a + b.abandoned, 0) / seconds;
    latencies.sort((a, b) => a - b);
    const pct = (q: number) => latencies[Math.max(0, Math.ceil(q * latencies.length) - 1)] ?? 0;
    acc.p50 += pct(0.5);
    acc.p99 += pct(0.99);
  }
  const n = SEEDS.length;
  const overrides: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(client)) overrides[`client.${k}`] = v;
  for (const [k, v] of Object.entries(server)) overrides[`server.${k}`] = v;
  return {
    label,
    overrides,
    seeds: n,
    sentPerSecond: acc.sent / n,
    rateLimitedPerSecond: acc.rl / n,
    completedPerSecond: acc.done / n,
    abandonedPerSecond: acc.ab / n,
    p50: acc.p50 / n,
    p99: acc.p99 / n,
  };
}

const f1 = (x: number) => x.toFixed(1);
const f2 = (x: number) => x.toFixed(2);
const ms = (x: number) => (x >= 10_000 ? `${(x / 1000).toFixed(1)} s` : `${Math.round(x)} ms`);
const recovery = (r: Row) => {
  if (r.recoveryTime === null) return `never (0/${r.seeds})`;
  const t = `${(r.recoveryTime / 1000).toFixed(1)} s`;
  return r.recoveredRuns === r.seeds ? t : `${t} (${r.recoveredRuns}/${r.seeds} runs; rest never)`;
};

function table(headers: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n');
}

function outageTable(rows: Row[]): string {
  return table(
    ['Policy', 'Amplification', 'Peak load', 'Recovery after outage', 'Completed', 'Abandoned', 'p50', 'p99', 'Wasted work'],
    rows.map((r) => [
      r.label,
      `${f2(r.amplification)}x`,
      `${f1(r.peakLoadFactor)}x`,
      recovery(r),
      `${f1(r.completedPct)}%`,
      `${f1(r.abandonedPct)}%`,
      ms(r.p50),
      ms(r.p99),
      `${f1(r.wastedWorkPct)}%`,
    ]),
  );
}

function printConfig(c: Config): string {
  const { seed: _seed, ...rest } = c;
  void _seed;
  return '```json\n' + JSON.stringify(rest, null, 2) + '\n```';
}

const sections: Section[] = [];
const out: string[] = [];
const say = (s = '') => out.push(s);

say('# Retrylab benchmark');
say();
say(`Each row is the mean of ${SEEDS.length} runs (seeds ${SEEDS[0]}..${SEEDS[SEEDS.length - 1]}).`);
say(
  'Amplification = attempts sent / jobs. Peak load = busiest 1 s bucket of attempts sent / mean per bucket before the outage (after 5 warm-up buckets). ' +
    'Recovery = time from the outage end until completions are >= 90% of the job rate and the queue is under 10% of its limit for 3 consecutive 1 s buckets (mean over runs that recovered within the 120 s run). ' +
    'Completed/abandoned are % of all jobs (the rest were still in flight at the end). p50/p99 = latency of completed jobs from first attempt to success. ' +
    'Wasted work = share of server worker time spent on attempts whose client had already timed out.',
);

// a. Policies in the outage scenario, with a long queue (wait > timeout) and a short one (wait < timeout).
{
  const base = outageScenario;
  const policyRows: [string, RetryPolicy][] = [
    ['none (no retries)', policies.none],
    ['immediate', policies.immediate],
    ['fixed 1 s', policies.fixed],
    ['exponential 100 ms, cap 30 s', policies.exponential],
    ['full jitter 100 ms, cap 30 s', policies.fullJitter],
    ['decorrelated jitter 100 ms, cap 30 s', policies.decorrelatedJitter],
  ];
  for (const [id, queueLimit, note] of [
    ['a1', 2000, 'queue limit 2000 (a full queue is ~3.5 s of waiting, longer than the 2 s timeout)'],
    ['a2', 1000, 'queue limit 1000 (a full queue is ~1.75 s of waiting, shorter than the 2 s timeout)'],
  ] as const) {
    const rows = policyRows.map(([label, policy]) => run(label, base, { policy }, { queueLimit }));
    const cfg = { ...base, server: { ...base.server, queueLimit } };
    sections.push({ id, title: `Retry policies through a 20 s outage, ${note}`, base: cfg, rows });
    say();
    say(`## ${id}. Retry policies through a 20 s outage, ${note}`);
    say();
    say('Base config (policy varies per row; maxAttempts 8 for all):');
    say(printConfig(cfg));
    say();
    say(outageTable(rows));
  }
}

// b. Retry-After under a sustained rate-limit squeeze. Measured in steady state: the run is 900 s and only
// buckets from 300 s on count. With a 10 s Retry-After honored, the population of waiting jobs takes ~300 s to settle.
{
  const base: Config = { ...rateLimitScenario, duration: 900_000 };
  const steadyFrom = 300_000;
  const rows: RateRow[] = [];
  for (const retryAfter of [1000, 10_000]) {
    for (const [label, policy] of [
      ['exponential 100 ms, cap 30 s', policies.exponential],
      ['full jitter 100 ms, cap 30 s', policies.fullJitter],
    ] as const) {
      for (const honorRetryAfter of [false, true]) {
        rows.push(
          runRate(
            `${label}, Retry-After ${retryAfter / 1000} s ${honorRetryAfter ? 'honored' : 'ignored'}`,
            base,
            steadyFrom,
            { policy, honorRetryAfter },
            { retryAfter },
          ),
        );
      }
    }
  }
  sections.push({ id: 'b', title: 'Honoring Retry-After at 1.3x the rate limit (steady state)', base, rows });
  say();
  say('## b. Honoring Retry-After at 1.3x the rate limit (steady state)');
  say();
  say(
    `Offered load ${base.jobsPerSecond} jobs/s against a shared ${base.server.rateLimit?.perSecond} req/s token bucket (burst ${base.server.rateLimit?.burst}) for the whole run. ` +
      'Server capacity is far above the limit, so every request that gets a token succeeds. ' +
      `Rates are per second over t = ${steadyFrom / 1000}..${base.duration / 1000} s; latency is for jobs that completed in that period.`,
  );
  say();
  say('Base config (policy, honorRetryAfter and server.retryAfter vary per row):');
  say(printConfig(base));
  say();
  say(
    table(
      ['Client', 'Requests/s', '429s/s', 'Completed jobs/s', 'Abandoned jobs/s', 'Requests per completed job', 'p50', 'p99'],
      rows.map((r) => [
        r.label,
        f1(r.sentPerSecond),
        f1(r.rateLimitedPerSecond),
        f1(r.completedPerSecond),
        f1(r.abandonedPerSecond),
        f2(r.sentPerSecond / r.completedPerSecond),
        ms(r.p50),
        ms(r.p99),
      ]),
    ),
  );
}

// c. Retry budget vs none in the outage scenario.
{
  const base = outageScenario;
  const rows: Row[] = [];
  for (const [label, policy] of [
    ['immediate', policies.immediate],
    ['fixed 1 s', policies.fixed],
    ['exponential 100 ms, cap 30 s', policies.exponential],
    ['full jitter 100 ms, cap 30 s', policies.fullJitter],
  ] as const) {
    for (const retryBudget of [null, 0.1]) {
      rows.push(run(`${label}, ${retryBudget === null ? 'no budget' : '10% budget'}`, base, { policy, retryBudget }));
    }
  }
  sections.push({ id: 'c', title: 'Retry budget (10%) vs none, outage scenario', base, rows });
  say();
  say('## c. Retry budget (10%) vs none, outage scenario (queue limit 2000)');
  say();
  say(
    'Budget: one shared budget across all clients; over a sliding 10 s window a retry is allowed while retries < max(1, 0.1 x first attempts). Refused retries abandon the job.',
  );
  say();
  say('Base config: as in a1 (policy and retryBudget vary per row).');
  say();
  say(outageTable(rows));
}

// d. Timeout sensitivity.
{
  const base = outageScenario;
  const rows: Row[] = [];
  for (const timeout of [1000, 2000, 5000]) {
    rows.push(run(`full jitter, timeout ${timeout / 1000} s`, base, { policy: policies.fullJitter, timeout }));
  }
  for (const timeout of [1000, 2000, 5000]) {
    rows.push(run(`exponential, timeout ${timeout / 1000} s`, base, { policy: policies.exponential, timeout }));
  }
  sections.push({ id: 'd', title: 'Client timeout vs queueing delay, outage scenario', base, rows });
  say();
  say('## d. Client timeout vs queueing delay, outage scenario (queue limit 2000, ~3.5 s of waiting when full)');
  say();
  say('Base config: as in a1 (policy and timeout vary per row).');
  say();
  say(outageTable(rows));
}

console.log(out.join('\n'));

const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(
  join(here, 'bench-results.json'),
  JSON.stringify({ seeds: SEEDS, policyNames: Object.fromEntries(Object.entries(policies).map(([k, p]) => [k, describePolicy(p)])), sections }, null, 2) + '\n',
);
