// Shared contract between the simulation engine (src/engine) and the UI (src/ui).
// Engine code must not import React or the DOM. All times are in milliseconds of simulated time.

/** How a client waits before retrying a failed attempt. `base` and `cap` are in ms. */
export type RetryPolicy =
  | { kind: 'none' } // give up after the first failure
  | { kind: 'immediate' } // retry straight away
  | { kind: 'fixed'; base: number }
  | { kind: 'exponential'; base: number; cap: number } // base * 2^(attempt-1), capped
  | { kind: 'full-jitter'; base: number; cap: number } // random(0, min(cap, base * 2^(attempt-1)))
  | { kind: 'decorrelated-jitter'; base: number; cap: number }; // min(cap, random(base, prev * 3))

export interface ClientConfig {
  policy: RetryPolicy;
  /** Max attempts per job including the first. A job that fails this many times is abandoned. */
  maxAttempts: number;
  /** When the server sends Retry-After on a 429, wait at least that long. */
  honorRetryAfter: boolean;
  /**
   * Retry budget: retries allowed as a fraction of first attempts over a sliding 10s window (e.g. 0.1 = 10%).
   * null = unlimited. When the budget is spent, a failed job is abandoned instead of retried.
   */
  retryBudget: number | null;
  /** Per-attempt timeout. If the server has not answered by then, the attempt counts as failed. */
  timeout: number;
}

export interface ServerConfig {
  /** Requests the server can process concurrently. */
  concurrency: number;
  /** Mean processing time per request when healthy (exponential). */
  serviceTime: number;
  /** Max requests waiting for a worker; beyond this the server answers 503 immediately. */
  queueLimit: number;
  /** Rate limit (token bucket, shared across all clients): tokens per second and burst size. null = no rate limit. */
  rateLimit: { perSecond: number; burst: number } | null;
  /** Retry-After sent with 429s, ms. */
  retryAfter: number;
  /** Optional outage: between start and start+duration every request fails fast with 503. */
  outage: { start: number; duration: number } | null;
}

export interface Config {
  /** Number of independent clients. */
  clients: number;
  /** New jobs per second across all clients (Poisson). */
  jobsPerSecond: number;
  client: ClientConfig;
  server: ServerConfig;
  /** Total simulated duration, ms. */
  duration: number;
  /** Width of each timeline bucket, ms (e.g. 1000). */
  bucket: number;
  seed: number;
}

/** One timeline bucket. Counts are attempts that *ended* (got a response or timed out) in the bucket, except `sent`. */
export interface Bucket {
  t: number; // bucket start, ms
  sent: number; // attempts sent (first attempts + retries)
  firstAttempts: number;
  retries: number;
  ok: number;
  rateLimited: number; // 429
  unavailable: number; // 503 (outage or queue full)
  timedOut: number;
  abandoned: number; // jobs given up in this bucket
  completed: number; // jobs finished successfully in this bucket
  serverQueue: number; // server queue length at bucket end
  inFlightJobs: number; // jobs not yet finished or abandoned, at bucket end
}

export interface Summary {
  jobs: number;
  completed: number;
  abandoned: number;
  /** attempts sent / jobs */
  amplification: number;
  /** Job latency (first attempt -> success) percentiles for completed jobs, ms. */
  p50: number;
  p99: number;
  /** Highest bucket of `sent` divided by the steady-state sent rate before any outage (per bucket). */
  peakLoadFactor: number;
  /**
   * If there is an outage: ms from the end of the outage until the success rate per bucket is back within 10%
   * of jobsPerSecond and the server queue is under 10% of queueLimit for 3 consecutive buckets. null if never / no outage.
   */
  recoveryTime: number | null;
}

export interface Result {
  config: Config;
  buckets: Bucket[];
  summary: Summary;
}

/** Runs the whole simulation synchronously and deterministically (seeded). Must handle ~100k jobs in well under a second. */
export type Simulate = (config: Config) => Result;
