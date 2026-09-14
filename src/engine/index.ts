// Public entry point of the simulation engine. No React or DOM imports anywhere under src/engine.
export type * from './types';
export { simulate, simulateDetailed, policyDelay } from './simulate';
export type { AttemptOutcome, TraceHooks, ExtraStats, DetailedResult } from './simulate';
export { createRng } from './rng';
export type { Rng } from './rng';
export {
  presets,
  presetInfo,
  defaultConfig,
  policies,
  outageScenario,
  rateLimitScenario,
} from './presets';
export type { PresetName } from './presets';
