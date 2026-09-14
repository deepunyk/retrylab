// Runs both lanes off the main thread so typing in a field never stalls on a simulation.
import { simulate } from '../engine';
import type { Config, Result } from '../engine/types';

export interface SimRequest {
  id: number;
  a: Config;
  b: Config;
}

export interface SimResponse {
  id: number;
  a: Result;
  b: Result;
}

self.onmessage = (e: MessageEvent<SimRequest>) => {
  const { id, a, b } = e.data;
  const res: SimResponse = { id, a: simulate(a), b: simulate(b) };
  self.postMessage(res);
};
