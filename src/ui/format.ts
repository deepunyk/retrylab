export function fmtMs(ms: number): string {
  if (!Number.isFinite(ms)) return '–';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s - m * 60);
  return r ? `${m}m ${r}s` : `${m} min`;
}

export function fmtNum(n: number): string {
  if (n >= 10000) return `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k`;
  return Math.round(n).toLocaleString('en-US');
}

export function fmtX(n: number): string {
  return `${n < 2 ? n.toFixed(2) : n.toFixed(1)}×`;
}

export function fmtPct(n: number): string {
  if (n === 0) return '0%';
  if (n < 0.001) return '<0.1%';
  return `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
}

/** Round an axis maximum up to a friendly value. */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
