// Discrete-event simulation of many clients retrying jobs against one rate-limited, capacity-limited API.
//
// Model (all times in ms of simulated time; the network adds no latency):
// - Jobs arrive as a Poisson process at `jobsPerSecond`; each is assigned to a uniformly random client.
// - Every attempt reaches the server instantly. The server checks, in order:
//     1. outage active            -> 503 immediately
//     2. shared token bucket empty -> 429 immediately, with Retry-After = server.retryAfter
//     3. queue full (all workers busy and `queueLimit` waiting) -> 503 immediately
//   otherwise the attempt starts on a free worker or waits in a FIFO queue. Service time is exponential
//   with mean `serviceTime`.
// - Client timeout: if an accepted attempt has no response after `timeout`, the client counts it as timed out
//   and moves on. The server does not know: the attempt stays queued and is still processed later. That work
//   is wasted, and it is what keeps an overloaded server overloaded (metastable failure).
// - An outage only affects admission. Work accepted before the outage keeps being processed.
// - After a failure (429, 503, timeout) the job retries after the policy's delay, unless it has used
//   `maxAttempts` attempts or the retry budget refuses, in which case the job is abandoned.
// - Retry budget: one budget shared by the whole client population (as if the clients shared a retry
//   limiter, or each had an identical budget and similar traffic). Over a sliding 10 s window, a retry is
//   allowed only while retries < max(1, budget * firstAttempts). The minimum of 1 lets a retry through when
//   there were almost no first attempts in the window. A retry is charged to the budget when it is
//   decided (scheduled), not when it is sent.
// - The simulation stops at `duration`; jobs still in flight then are neither completed nor abandoned.

import { createRng } from './rng';
import type { Bucket, Config, Result, RetryPolicy, Summary, Simulate } from './types';

/** Outcome of one attempt, as seen by the client. */
export type AttemptOutcome = 'ok' | 'rateLimited' | 'unavailable' | 'timedOut';

/** Optional hooks for tests and analysis. Not used by the UI. */
export interface TraceHooks {
  onSend?(e: { t: number; job: number; client: number; attempt: number }): void;
  onEnd?(e: { t: number; job: number; client: number; attempt: number; outcome: AttemptOutcome }): void;
  onAbandon?(e: { t: number; job: number; client: number; attempts: number; reason: 'maxAttempts' | 'budget' }): void;
}

/** Extra numbers the contract's Result does not carry. */
export interface ExtraStats {
  attempts: number;
  /** Worker time spent on all attempts that finished service before the end of the run, ms. */
  serviceMs: number;
  /** Of serviceMs, time spent on attempts whose client had already timed out, ms. */
  wastedServiceMs: number;
  /** Responses that came back after the client had given up on the attempt. */
  lateResponses: number;
  /** Jobs abandoned because the retry budget refused the retry. */
  abandonedByBudget: number;
  /** Jobs still in flight when the run ended. */
  unfinished: number;
}

export interface DetailedResult extends Result {
  stats: ExtraStats;
}

const BUDGET_WINDOW = 10_000;
const WARMUP_BUCKETS = 5;

// Event types
const EV_ARRIVAL = 0;
const EV_SEND = 1; // payload: job id (a retry)
const EV_SERVICE_DONE = 2; // payload: attempt id
const EV_TIMEOUT = 3; // payload: attempt id

// Attempt status
const AT_PENDING = 0;
const AT_DONE = 1;
const AT_TIMED_OUT = 2;

/** Binary min-heap of events keyed by (time, insertion order), so equal times run in a deterministic order. */
class EventHeap {
  time = new Float64Array(1024);
  seq = new Float64Array(1024);
  type = new Uint8Array(1024);
  payload = new Int32Array(1024);
  size = 0;
  private counter = 0;

  push(t: number, type: number, payload: number): void {
    if (this.size === this.time.length) this.grow();
    const s = this.counter++;
    let i = this.size++;
    const { time, seq } = this;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (time[p] < t || (time[p] === t && seq[p] < s)) break;
      this.move(p, i);
      i = p;
    }
    time[i] = t;
    seq[i] = s;
    this.type[i] = type;
    this.payload[i] = payload;
  }

  /** Removes the root. Read time[0]/type[0]/payload[0] before calling. */
  pop(): void {
    const n = --this.size;
    if (n === 0) return;
    const { time, seq } = this;
    const t = time[n];
    const s = seq[n];
    const ty = this.type[n];
    const pl = this.payload[n];
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      if (l >= n) break;
      const r = l + 1;
      let c = l;
      if (r < n && (time[r] < time[l] || (time[r] === time[l] && seq[r] < seq[l]))) c = r;
      if (t < time[c] || (t === time[c] && s < seq[c])) break;
      this.move(c, i);
      i = c;
    }
    time[i] = t;
    seq[i] = s;
    this.type[i] = ty;
    this.payload[i] = pl;
  }

  private move(from: number, to: number): void {
    this.time[to] = this.time[from];
    this.seq[to] = this.seq[from];
    this.type[to] = this.type[from];
    this.payload[to] = this.payload[from];
  }

  private grow(): void {
    const n = this.time.length * 2;
    const time = new Float64Array(n);
    time.set(this.time);
    const seq = new Float64Array(n);
    seq.set(this.seq);
    const type = new Uint8Array(n);
    type.set(this.type);
    const payload = new Int32Array(n);
    payload.set(this.payload);
    this.time = time;
    this.seq = seq;
    this.type = type;
    this.payload = payload;
  }
}

/** FIFO of numbers with amortised O(1) push/shift. */
class Fifo {
  private items: number[] = [];
  private head = 0;
  get length(): number {
    return this.items.length - this.head;
  }
  push(x: number): void {
    this.items.push(x);
  }
  shift(): number {
    const x = this.items[this.head++];
    if (this.head > 4096 && this.head * 2 > this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
    return x;
  }
  peek(): number {
    return this.items[this.head];
  }
}

/**
 * The policy's delay before retrying after attempt number `attempt` (1-based) failed.
 * `prev` is the previous delay for decorrelated jitter (start with `base`).
 */
export function policyDelay(policy: RetryPolicy, attempt: number, prev: number, rand: () => number): number {
  switch (policy.kind) {
    case 'none':
    case 'immediate':
      return 0;
    case 'fixed':
      return policy.base;
    case 'exponential':
      return Math.min(policy.cap, policy.base * 2 ** (attempt - 1));
    case 'full-jitter':
      return rand() * Math.min(policy.cap, policy.base * 2 ** (attempt - 1));
    case 'decorrelated-jitter': {
      const hi = Math.max(policy.base, prev * 3);
      return Math.min(policy.cap, policy.base + rand() * (hi - policy.base));
    }
  }
}

export function simulateDetailed(config: Config, hooks: TraceHooks = {}): DetailedResult {
  const { client, server, duration, bucket: bucketMs } = config;
  const rng = createRng(config.seed);
  const rand = rng.next;
  const policy = client.policy;
  const maxAttempts = policy.kind === 'none' ? 1 : Math.max(1, Math.floor(client.maxAttempts));
  const decorrelatedBase = policy.kind === 'decorrelated-jitter' ? policy.base : 0;

  const nBuckets = Math.max(1, Math.ceil(duration / bucketMs));
  const buckets: Bucket[] = new Array(nBuckets);
  for (let i = 0; i < nBuckets; i++) {
    buckets[i] = {
      t: i * bucketMs,
      sent: 0,
      firstAttempts: 0,
      retries: 0,
      ok: 0,
      rateLimited: 0,
      unavailable: 0,
      timedOut: 0,
      abandoned: 0,
      completed: 0,
      serverQueue: 0,
      inFlightJobs: 0,
    };
  }
  const bucketAt = (t: number): Bucket => buckets[Math.min(nBuckets - 1, Math.floor(t / bucketMs))];

  // Jobs
  const jobClient: number[] = [];
  const jobFirst: number[] = [];
  const jobAttempts: number[] = [];
  const jobPrevDelay: number[] = [];
  const latencies: number[] = [];
  let inFlightJobs = 0;
  let completed = 0;
  let abandoned = 0;
  let abandonedByBudget = 0;

  // Attempts
  const attJob: number[] = [];
  const attNo: number[] = [];
  const attStatus: number[] = [];
  const attServiceStart: number[] = [];
  let attempts = 0;

  // Server
  const queue = new Fifo();
  let busy = 0;
  const concurrency = Math.max(1, Math.floor(server.concurrency));
  const queueLimit = Math.max(0, server.queueLimit);
  const rateLimit = server.rateLimit;
  let tokens = rateLimit ? rateLimit.burst : 0;
  let tokensAt = 0;
  const outageStart = server.outage ? server.outage.start : Infinity;
  const outageEnd = server.outage ? server.outage.start + server.outage.duration : -Infinity;
  let serviceMs = 0;
  let wastedServiceMs = 0;
  let lateResponses = 0;

  // Retry budget: timestamps of first attempts and retries inside the sliding window.
  const budget = client.retryBudget;
  const budgetFirst = new Fifo();
  const budgetRetries = new Fifo();

  const heap = new EventHeap();

  const startService = (att: number, t: number): void => {
    busy++;
    attServiceStart[att] = t;
    heap.push(t + rng.exponential(server.serviceTime), EV_SERVICE_DONE, att);
  };

  const abandon = (job: number, t: number, reason: 'maxAttempts' | 'budget'): void => {
    abandoned++;
    if (reason === 'budget') abandonedByBudget++;
    inFlightJobs--;
    bucketAt(t).abandoned++;
    hooks.onAbandon?.({ t, job, client: jobClient[job], attempts: jobAttempts[job], reason });
  };

  const fail = (att: number, t: number, outcome: AttemptOutcome): void => {
    const job = attJob[att];
    const n = attNo[att];
    const b = bucketAt(t);
    if (outcome === 'rateLimited') b.rateLimited++;
    else if (outcome === 'unavailable') b.unavailable++;
    else b.timedOut++;
    hooks.onEnd?.({ t, job, client: jobClient[job], attempt: n, outcome });

    if (n >= maxAttempts) {
      abandon(job, t, 'maxAttempts');
      return;
    }
    if (budget !== null) {
      const from = t - BUDGET_WINDOW;
      while (budgetFirst.length > 0 && budgetFirst.peek() <= from) budgetFirst.shift();
      while (budgetRetries.length > 0 && budgetRetries.peek() <= from) budgetRetries.shift();
      if (budgetRetries.length >= Math.max(1, budget * budgetFirst.length)) {
        abandon(job, t, 'budget');
        return;
      }
      budgetRetries.push(t);
    }
    let delay = policyDelay(policy, n, jobPrevDelay[job], rand);
    if (policy.kind === 'decorrelated-jitter') jobPrevDelay[job] = delay;
    if (outcome === 'rateLimited' && client.honorRetryAfter) delay = Math.max(delay, server.retryAfter);
    heap.push(t + delay, EV_SEND, job);
  };

  const send = (job: number, t: number): void => {
    const n = ++jobAttempts[job];
    const att = attempts++;
    attJob.push(job);
    attNo.push(n);
    attStatus.push(AT_PENDING);
    attServiceStart.push(-1);
    const b = bucketAt(t);
    b.sent++;
    if (n === 1) b.firstAttempts++;
    else b.retries++;
    hooks.onSend?.({ t, job, client: jobClient[job], attempt: n });

    if (t >= outageStart && t < outageEnd) {
      attStatus[att] = AT_DONE;
      fail(att, t, 'unavailable');
      return;
    }
    if (rateLimit) {
      tokens = Math.min(rateLimit.burst, tokens + ((t - tokensAt) * rateLimit.perSecond) / 1000);
      tokensAt = t;
      if (tokens < 1) {
        attStatus[att] = AT_DONE;
        fail(att, t, 'rateLimited');
        return;
      }
      tokens -= 1;
    }
    if (busy < concurrency) {
      startService(att, t);
    } else if (queue.length < queueLimit) {
      queue.push(att);
    } else {
      attStatus[att] = AT_DONE;
      fail(att, t, 'unavailable');
      return;
    }
    heap.push(t + client.timeout, EV_TIMEOUT, att);
  };

  let curBucket = 0;
  const closeBucketsBefore = (t: number): void => {
    while (curBucket < nBuckets && t >= (curBucket + 1) * bucketMs) {
      buckets[curBucket].serverQueue = queue.length;
      buckets[curBucket].inFlightJobs = inFlightJobs;
      curBucket++;
    }
  };

  const meanInterarrival = config.jobsPerSecond > 0 ? 1000 / config.jobsPerSecond : Infinity;
  const clients = Math.max(1, Math.floor(config.clients));
  const firstArrival = rng.exponential(meanInterarrival);
  if (firstArrival < duration) heap.push(firstArrival, EV_ARRIVAL, 0);

  while (heap.size > 0) {
    const t = heap.time[0];
    if (t >= duration) break;
    const type = heap.type[0];
    const payload = heap.payload[0];
    heap.pop();
    closeBucketsBefore(t);

    switch (type) {
      case EV_ARRIVAL: {
        const job = jobFirst.length;
        jobClient.push(rng.int(clients));
        jobFirst.push(t);
        jobAttempts.push(0);
        jobPrevDelay.push(decorrelatedBase);
        inFlightJobs++;
        if (budget !== null) budgetFirst.push(t);
        const next = t + rng.exponential(meanInterarrival);
        if (next < duration) heap.push(next, EV_ARRIVAL, 0);
        send(job, t);
        break;
      }
      case EV_SEND:
        send(payload, t);
        break;
      case EV_SERVICE_DONE: {
        const att = payload;
        busy--;
        const spent = t - attServiceStart[att];
        serviceMs += spent;
        if (attStatus[att] === AT_PENDING) {
          attStatus[att] = AT_DONE;
          const job = attJob[att];
          const b = bucketAt(t);
          b.ok++;
          b.completed++;
          completed++;
          inFlightJobs--;
          latencies.push(t - jobFirst[job]);
          hooks.onEnd?.({ t, job, client: jobClient[job], attempt: attNo[att], outcome: 'ok' });
        } else {
          wastedServiceMs += spent;
          lateResponses++;
        }
        if (queue.length > 0) startService(queue.shift(), t);
        break;
      }
      case EV_TIMEOUT: {
        const att = payload;
        if (attStatus[att] === AT_PENDING) {
          attStatus[att] = AT_TIMED_OUT;
          fail(att, t, 'timedOut');
        }
        break;
      }
    }
  }
  closeBucketsBefore(Infinity);

  const jobs = jobFirst.length;
  const summary: Summary = {
    jobs,
    completed,
    abandoned,
    amplification: jobs > 0 ? attempts / jobs : 0,
    p50: percentile(latencies, 0.5),
    p99: percentile(latencies, 0.99),
    peakLoadFactor: peakLoadFactor(buckets, config),
    recoveryTime: recoveryTime(buckets, config),
  };

  return {
    config,
    buckets,
    summary,
    stats: {
      attempts,
      serviceMs,
      wastedServiceMs,
      lateResponses,
      abandonedByBudget,
      unfinished: inFlightJobs,
    },
  };
}

export const simulate: Simulate = (config) => {
  const { config: c, buckets, summary } = simulateDetailed(config);
  return { config: c, buckets, summary };
};

/** Nearest-rank percentile; 0 when there are no values. */
function percentile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[rank];
}

/**
 * Highest `sent` in any bucket divided by the mean `sent` per bucket in the healthy period: the buckets before
 * the outage starts, skipping the first WARMUP_BUCKETS. Without an outage, all buckets after warm-up.
 * If that period is empty, falls back to the expected first-attempt rate.
 */
function peakLoadFactor(buckets: Bucket[], config: Config): number {
  const outage = config.server.outage;
  const end = outage ? outage.start : Infinity;
  let sum = 0;
  let n = 0;
  let peak = 0;
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    if (b.sent > peak) peak = b.sent;
    // Only whole buckets that end before the outage starts (and before the run ends).
    if (i >= WARMUP_BUCKETS && b.t + config.bucket <= end && b.t + config.bucket <= config.duration) {
      sum += b.sent;
      n++;
    }
  }
  const baseline = n > 0 ? sum / n : (config.jobsPerSecond * config.bucket) / 1000;
  return baseline > 0 ? peak / baseline : 0;
}

/**
 * ms from the end of the outage to the start of the first bucket that begins a run of 3 consecutive healthy
 * buckets. Healthy: completed jobs per second >= 90% of jobsPerSecond and server queue at bucket end < 10% of
 * queueLimit. Only buckets starting at or after the outage end count, so the resolution is one bucket.
 */
function recoveryTime(buckets: Bucket[], config: Config): number | null {
  const outage = config.server.outage;
  if (!outage) return null;
  const end = outage.start + outage.duration;
  const minCompleted = 0.9 * config.jobsPerSecond * (config.bucket / 1000);
  const maxQueue = 0.1 * config.server.queueLimit;
  let run = 0;
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    if (b.t < end || b.t + config.bucket > config.duration) continue;
    const healthy = b.completed >= minCompleted && (b.serverQueue < maxQueue || b.serverQueue === 0);
    run = healthy ? run + 1 : 0;
    if (run === 3) return buckets[i - 2].t - end;
  }
  return null;
}
