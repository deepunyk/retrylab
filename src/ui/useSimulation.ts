import { useEffect, useRef, useState } from 'react';
import { simulate, type Config, type Result } from './engine';
import type { SimRequest, SimResponse } from './simWorker';

export interface LanePair {
  a: Result;
  b: Result;
}

interface Done extends LanePair {
  forA: Config;
  forB: Config;
}

/** Simulates both lanes in a Web Worker, debounced, keeping only the latest answer. */
export function useSimulation(a: Config, b: Config, delay = 150): { results: LanePair | null; busy: boolean } {
  const [done, setDone] = useState<Done | null>(null);
  const worker = useRef<Worker | null>(null);
  const pending = useRef<{ id: number; a: Config; b: Config } | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    let w: Worker | null = null;
    try {
      w = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<SimResponse>) => {
        const p = pending.current;
        if (!p || e.data.id !== p.id) return;
        setDone({ a: e.data.a, b: e.data.b, forA: p.a, forB: p.b });
      };
    } catch {
      w = null;
    }
    worker.current = w;
    return () => w?.terminate();
  }, []);

  useEffect(() => {
    const id = ++seq.current;
    pending.current = { id, a, b };
    const timer = setTimeout(
      () => {
        if (worker.current) {
          const req: SimRequest = { id, a, b };
          worker.current.postMessage(req);
        } else {
          setDone({ a: simulate(a), b: simulate(b), forA: a, forB: b });
        }
      },
      id === 1 ? 0 : delay,
    );
    return () => clearTimeout(timer);
  }, [a, b, delay]);

  return { results: done, busy: !done || done.forA !== a || done.forB !== b };
}
