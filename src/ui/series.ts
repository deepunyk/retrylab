import type { Bucket } from './engine';

export const SERIES = [
  { key: 'ok', label: 'OK', cls: 's-ok' },
  { key: 'rateLimited', label: '429 rate limited', cls: 's-429' },
  { key: 'unavailable', label: '503 unavailable', cls: 's-503' },
  { key: 'timedOut', label: 'Timed out', cls: 's-to' },
] as const satisfies readonly { key: keyof Bucket; label: string; cls: string }[];

export function perSecond(count: number, bucketMs: number): number {
  return (count * 1000) / bucketMs;
}

