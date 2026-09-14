// Named scenarios for the UI and the benchmark. Each is a complete Config.
import type { Config, RetryPolicy } from './types';

const SECOND = 1000;

/**
 * Healthy server: 40 workers x 70 ms mean service = ~571 req/s capacity, so 400 jobs/s is ~70% utilisation.
 * Queue limit 2000 means a full queue is ~3.5 s of waiting, longer than the 2 s client timeout.
 * A 20 s outage starts at t=30 s; the run lasts 120 s.
 */
export const outageScenario: Config = {
  clients: 200,
  jobsPerSecond: 400,
  client: {
    policy: { kind: 'exponential', base: 100, cap: 30 * SECOND },
    maxAttempts: 8,
    honorRetryAfter: false,
    retryBudget: null,
    timeout: 2 * SECOND,
  },
  server: {
    concurrency: 40,
    serviceTime: 70,
    queueLimit: 2000,
    rateLimit: null,
    retryAfter: 1 * SECOND,
    outage: { start: 30 * SECOND, duration: 20 * SECOND },
  },
  duration: 120 * SECOND,
  bucket: 1 * SECOND,
  seed: 1,
};

/**
 * Rate-limit squeeze: the server has plenty of capacity (100 workers x 20 ms = 5000 req/s) but a shared token
 * bucket of 300 req/s (burst 300). Clients offer 390 jobs/s, 1.3x the limit, for the whole run.
 */
export const rateLimitScenario: Config = {
  clients: 200,
  jobsPerSecond: 390,
  client: {
    policy: { kind: 'exponential', base: 100, cap: 30 * SECOND },
    maxAttempts: 8,
    honorRetryAfter: false,
    retryBudget: null,
    timeout: 2 * SECOND,
  },
  server: {
    concurrency: 100,
    serviceTime: 20,
    queueLimit: 2000,
    rateLimit: { perSecond: 300, burst: 300 },
    retryAfter: 1 * SECOND,
    outage: null,
  },
  duration: 120 * SECOND,
  bucket: 1 * SECOND,
  seed: 1,
};

export const policies = {
  none: { kind: 'none' },
  immediate: { kind: 'immediate' },
  fixed: { kind: 'fixed', base: 1 * SECOND },
  exponential: { kind: 'exponential', base: 100, cap: 30 * SECOND },
  fullJitter: { kind: 'full-jitter', base: 100, cap: 30 * SECOND },
  decorrelatedJitter: { kind: 'decorrelated-jitter', base: 100, cap: 30 * SECOND },
} satisfies Record<string, RetryPolicy>;

function withClient(base: Config, client: Partial<Config['client']>): Config {
  return { ...base, client: { ...base.client, ...client } };
}

function withServer(base: Config, server: Partial<Config['server']>): Config {
  return { ...base, server: { ...base.server, ...server } };
}

export type PresetName =
  | 'healthy'
  | 'outage'
  | 'outageFullJitter'
  | 'outageFixed'
  | 'outageBudget'
  | 'outageShortQueue'
  | 'rateLimit'
  | 'rateLimitHonorRetryAfter';

/** Named scenarios. Keys are stable identifiers; see presetInfo for labels and what each shows. */
export const presets: Record<PresetName, Config> = {
  healthy: withServer(withClient(outageScenario, { policy: policies.fullJitter }), { outage: null }),
  outage: withClient(outageScenario, { policy: policies.exponential }),
  outageFullJitter: withClient(outageScenario, { policy: policies.fullJitter }),
  outageFixed: withClient(outageScenario, { policy: policies.fixed }),
  outageBudget: withClient(outageScenario, { policy: policies.fullJitter, retryBudget: 0.1 }),
  outageShortQueue: withServer(withClient(outageScenario, { policy: policies.exponential }), { queueLimit: 1000 }),
  rateLimit: withClient(rateLimitScenario, { policy: policies.exponential, honorRetryAfter: false }),
  rateLimitHonorRetryAfter: withClient(rateLimitScenario, { policy: policies.exponential, honorRetryAfter: true }),
};

export const presetInfo: Record<PresetName, { name: string; description: string }> = {
  healthy: {
    name: 'Healthy, no outage',
    description:
      'Server at ~70% utilisation with no outage: every job succeeds on its first attempt and retries never fire.',
  },
  outage: {
    name: 'Outage, exponential backoff',
    description:
      'A 20 s outage with exponential backoff (100 ms base, 8 attempts). Retried jobs pile up during the outage and hit the server together when it returns; the queue fills past the timeout and the server stays down long after the outage ends.',
  },
  outageFullJitter: {
    name: 'Outage, full jitter',
    description:
      'Same outage with full jitter. Jitter spreads retries out in time but does not reduce how many there are, so the server still does not recover in this scenario.',
  },
  outageFixed: {
    name: 'Outage, fixed 1 s retries',
    description:
      'Same outage with a fixed 1 s retry delay: synchronised waves of retries keep the queue full and the server stays saturated after the outage.',
  },
  outageBudget: {
    name: 'Outage, full jitter + 10% retry budget',
    description:
      'Same outage with full jitter and a 10% retry budget: retries are capped at ~10% of traffic, so the server recovers within seconds of the outage ending.',
  },
  outageShortQueue: {
    name: 'Outage, short queue',
    description:
      'Exponential backoff again, but the queue limit is 1000 (~1.75 s of waiting, under the 2 s timeout). Served requests are no longer already timed out, so the server recovers on its own.',
  },
  rateLimit: {
    name: 'Rate limit, Retry-After ignored',
    description:
      'Offered load is 1.3x a 300 req/s rate limit. Clients back off exponentially from 100 ms and ignore Retry-After, so many retries land as more 429s.',
  },
  rateLimitHonorRetryAfter: {
    name: 'Rate limit, Retry-After honored',
    description:
      'Same rate limit, but clients wait at least the 1 s Retry-After after a 429. Under a squeeze that never ends this barely changes the request volume: each job still makes up to 8 attempts, they just come later.',
  },
};

/** The scenario the UI opens with: the outage with exponential backoff, the common default. */
export const defaultConfig: Config = presets.outage;
