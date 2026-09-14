import { describe, expect, it } from 'vitest';
import { createRng } from './rng';
import { outageScenario, policies, rateLimitScenario } from './presets';
import { policyDelay, simulate, simulateDetailed } from './simulate';
import type { Config, RetryPolicy } from './types';

function cfg(base: Config, client: Partial<Config['client']> = {}, server: Partial<Config['server']> = {}, rest: Partial<Config> = {}): Config {
  return { ...base, ...rest, client: { ...base.client, ...client }, server: { ...base.server, ...server } };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Server that is always down for the whole run. */
const alwaysDown = cfg(outageScenario, {}, { outage: { start: 0, duration: Infinity } }, { duration: 60_000 });

describe('rng', () => {
  it('is deterministic per seed and uniform-ish', () => {
    const a = createRng(42);
    const b = createRng(42);
    const xs = Array.from({ length: 1000 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b.next()));
    expect(createRng(43).next()).not.toBe(xs[0]);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(sum(xs) / xs.length).toBeCloseTo(0.5, 1);
  });

  it('exponential has the requested mean', () => {
    const r = createRng(7);
    const n = 100_000;
    let total = 0;
    for (let i = 0; i < n; i++) total += r.exponential(70);
    expect(total / n).toBeGreaterThan(68);
    expect(total / n).toBeLessThan(72);
  });
});

describe('simulate', () => {
  it('is deterministic for a seed', () => {
    const c = cfg(outageScenario, { policy: policies.fullJitter });
    expect(simulate(c)).toEqual(simulate(c));
    expect(simulate({ ...c, seed: 2 }).summary).not.toEqual(simulate(c).summary);
  });

  it('with no outage and ample capacity every job completes on its first attempt', () => {
    const c = cfg(
      outageScenario,
      { policy: policies.exponential, timeout: 60_000 },
      { concurrency: 1000, serviceTime: 20, queueLimit: 100_000, outage: null, rateLimit: null },
      { duration: 30_000 },
    );
    const r = simulateDetailed(c);
    expect(r.summary.jobs).toBeGreaterThan(11_000);
    expect(r.summary.amplification).toBe(1);
    expect(r.summary.abandoned).toBe(0);
    expect(r.summary.completed + r.stats.unfinished).toBe(r.summary.jobs);
    expect(sum(r.buckets.map((b) => b.retries))).toBe(0);
    expect(r.summary.recoveryTime).toBeNull();
    expect(r.summary.peakLoadFactor).toBeLessThan(1.3);
  });

  it("'none' never retries", () => {
    const r = simulate(cfg(outageScenario, { policy: policies.none, maxAttempts: 8 }));
    expect(sum(r.buckets.map((b) => b.retries))).toBe(0);
    expect(r.summary.amplification).toBe(1);
    expect(r.summary.abandoned).toBeGreaterThan(0);
  });

  it('caps exponential delays, and jittered delays stay within bounds', () => {
    const rand = createRng(1).next;
    const exp: RetryPolicy = { kind: 'exponential', base: 100, cap: 500 };
    expect([1, 2, 3, 4, 5, 30].map((n) => policyDelay(exp, n, 0, rand))).toEqual([100, 200, 400, 500, 500, 500]);
    const full: RetryPolicy = { kind: 'full-jitter', base: 100, cap: 500 };
    const decor: RetryPolicy = { kind: 'decorrelated-jitter', base: 100, cap: 500 };
    let prev = 100;
    for (let n = 1; n < 200; n++) {
      const d = policyDelay(full, n, 0, rand);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(Math.min(500, 100 * 2 ** (n - 1)));
      prev = policyDelay(decor, n, prev, rand);
      expect(prev).toBeGreaterThanOrEqual(100);
      expect(prev).toBeLessThanOrEqual(500);
    }

    // In the simulation: against a server that is always down, the gap between attempts of a job is exactly the
    // capped exponential delay (503s are immediate, so nothing else adds time).
    const lastSend = new Map<number, number>();
    const gaps: number[][] = [];
    simulateDetailed(cfg(alwaysDown, { policy: exp, maxAttempts: 6 }, {}, { duration: 10_000 }), {
      onSend({ t, job, attempt }) {
        if (attempt > 1) (gaps[attempt] ??= []).push(t - lastSend.get(job)!);
        lastSend.set(job, t);
      },
    });
    for (const [attempt, expected] of [[2, 100], [3, 200], [4, 400], [5, 500], [6, 500]]) {
      expect(gaps[attempt].length).toBeGreaterThan(0);
      for (const g of gaps[attempt]) expect(g).toBeCloseTo(expected, 6);
    }
  });

  it('immediate retries during an outage amplify load far more than full jitter', () => {
    // A short 3 s outage, so the backoff schedule matters.
    const outage = { start: 30_000, duration: 3_000 };
    const jitter: RetryPolicy = { kind: 'full-jitter', base: 1000, cap: 30_000 };
    const sentDuringOutage = (policy: RetryPolicy) => {
      const r = simulate(cfg(outageScenario, { policy }, { outage }, { duration: 60_000 }));
      return { sent: sum(r.buckets.filter((b) => b.t >= 30_000 && b.t < 33_000).map((b) => b.sent)), peak: r.summary.peakLoadFactor };
    };
    const imm = sentDuringOutage(policies.immediate);
    const jit = sentDuringOutage(jitter);
    expect(imm.sent).toBeGreaterThan(2.5 * jit.sent);
    expect(imm.peak).toBeGreaterThan(7);
    expect(imm.peak).toBeGreaterThan(2 * jit.peak);
  });

  it('respects Retry-After when honored', () => {
    const retryAfter = 1000;
    const check = (honorRetryAfter: boolean) => {
      const last429 = new Map<number, number>();
      let violations = 0;
      let retriesAfter429 = 0;
      simulateDetailed(
        cfg(rateLimitScenario, { policy: policies.fullJitter, honorRetryAfter }, { retryAfter }, { duration: 30_000 }),
        {
          onEnd({ t, job, outcome }) {
            if (outcome === 'rateLimited') last429.set(job, t);
            else last429.delete(job);
          },
          onSend({ t, job, attempt }) {
            const at = last429.get(job);
            if (attempt > 1 && at !== undefined) {
              retriesAfter429++;
              if (t - at < retryAfter - 1e-9) violations++;
            }
          },
        },
      );
      return { violations, retriesAfter429 };
    };
    const honored = check(true);
    expect(honored.retriesAfter429).toBeGreaterThan(1000);
    expect(honored.violations).toBe(0);
    // The check is meaningful: without honoring, early retries happen.
    expect(check(false).violations).toBeGreaterThan(1000);
  });

  it('a retry budget bounds amplification to about 1 + budget under sustained failure', () => {
    const unbounded = simulate(cfg(alwaysDown, { policy: policies.immediate, maxAttempts: 8 }));
    expect(unbounded.summary.amplification).toBe(8);
    for (const budget of [0.1, 0.2]) {
      for (const policy of [policies.immediate, policies.fullJitter]) {
        const r = simulateDetailed(cfg(alwaysDown, { policy, maxAttempts: 8, retryBudget: budget }));
        expect(r.summary.amplification).toBeGreaterThan(1 + budget * 0.8);
        expect(r.summary.amplification).toBeLessThan(1 + budget * 1.1);
        expect(r.stats.abandonedByBudget).toBeGreaterThan(0);
      }
    }
  });

  it('keeps processing work whose client timed out (wasted work)', () => {
    const r = simulateDetailed(cfg(outageScenario, { policy: policies.fixed }));
    expect(r.stats.wastedServiceMs).toBeGreaterThan(0);
    expect(r.stats.lateResponses).toBeGreaterThan(0);
    expect(sum(r.buckets.map((b) => b.timedOut))).toBeGreaterThan(0);
  });

  it('accounts every job: completed + abandoned + unfinished = jobs; sent = first attempts + retries', () => {
    for (const policy of Object.values(policies)) {
      const r = simulateDetailed(cfg(outageScenario, { policy, retryBudget: 0.1 }));
      const s = r.summary;
      expect(s.completed + s.abandoned + r.stats.unfinished).toBe(s.jobs);
      expect(sum(r.buckets.map((b) => b.firstAttempts))).toBe(s.jobs);
      for (const b of r.buckets) expect(b.sent).toBe(b.firstAttempts + b.retries);
      expect(sum(r.buckets.map((b) => b.sent))).toBe(r.stats.attempts);
      expect(r.buckets.at(-1)!.inFlightJobs).toBe(r.stats.unfinished);
    }
  });

  it('runs 100k jobs in well under a second', () => {
    const c = cfg(outageScenario, { policy: policies.fullJitter }, {}, { duration: 250_000 });
    simulate({ ...c, duration: 10_000 }); // warm up the JIT
    const t0 = performance.now();
    const r = simulate(c);
    const elapsed = performance.now() - t0;
    expect(r.summary.jobs).toBeGreaterThan(95_000);
    expect(elapsed).toBeLessThan(1000);
  });
});
