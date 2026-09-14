import { presets, policies, type ClientConfig, type Config } from './engine';

/** A UI preset: one shared scenario plus a client setup for each lane. Built from the engine's named presets. */
export interface Scenario {
  id: string;
  label: string;
  caption: string;
  config: Config;
  a: ClientConfig;
  b: ClientConfig;
}

const outageExpo = presets.outage.client;
const outageBudget = presets.outageBudget.client;

export const SCENARIOS: Scenario[] = [
  {
    id: 'outage-storm',
    label: 'Outage storm',
    caption:
      'A 20 s outage. Watch A after the hatched band: its backed-off retries return together, the queue sits full, and requests time out while waiting. B caps retries at 10% of new work and is serving normally within seconds.',
    config: presets.outage,
    a: outageExpo,
    b: outageBudget,
  },
  {
    id: 'jitter-alone',
    label: 'Jitter is not enough',
    caption:
      'Both lanes use full jitter; only B has a retry budget. Jitter spreads the retries out in time but not in number, so A still never climbs out. Compare the red and violet after the outage.',
    config: presets.outageFullJitter,
    a: presets.outageFullJitter.client,
    b: outageBudget,
  },
  {
    id: 'immediate',
    label: 'Immediate retries',
    caption:
      'A retries with no delay at all. Watch the spike in the outage band: every attempt is spent within milliseconds, so jobs are abandoned and the server is never buried. Wasteful, but not the worst case here.',
    config: presets.outage,
    a: { ...outageExpo, policy: policies.immediate },
    b: outageBudget,
  },
  {
    id: 'short-timeouts',
    label: 'Short timeouts',
    caption:
      'Same exponential backoff, different timeout. With 2 s (A) a full queue means work finishes after the client stopped waiting, and is retried. With 5 s (B) the queue drains. Watch the violet band.',
    config: presets.outage,
    a: outageExpo,
    b: { ...outageExpo, timeout: 5000 },
  },
  {
    id: 'rate-limit',
    label: 'Rate-limit squeeze',
    caption:
      'No outage: clients offer 1.3× a 300/s rate limit for the whole run. A backs off from 100 ms and ignores Retry-After, so most retries come back as 429s. B honors Retry-After with jitter and a budget.',
    config: presets.rateLimit,
    a: presets.rateLimit.client,
    b: { ...presets.rateLimit.client, policy: policies.fullJitter, honorRetryAfter: true, retryBudget: 0.1 },
  },
];

export const DEFAULT_SCENARIO = SCENARIOS[0];
