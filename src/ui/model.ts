import type { ClientConfig, RetryPolicy } from './engine';

export type PolicyKind = RetryPolicy['kind'];

/** Editable lane settings: keeps base/cap around even while a policy that ignores them is selected. */
export interface LaneSettings {
  kind: PolicyKind;
  base: number;
  cap: number;
  maxAttempts: number;
  honorRetryAfter: boolean;
  retryBudget: number | null;
  timeout: number;
}

export const POLICY_LABELS: Record<PolicyKind, string> = {
  none: 'No retries',
  immediate: 'Immediate',
  fixed: 'Fixed delay',
  exponential: 'Exponential',
  'full-jitter': 'Full jitter',
  'decorrelated-jitter': 'Decorrelated jitter',
};

export const POLICY_KINDS = Object.keys(POLICY_LABELS) as PolicyKind[];

export function usesBase(kind: PolicyKind): boolean {
  return kind !== 'none' && kind !== 'immediate';
}

export function usesCap(kind: PolicyKind): boolean {
  return kind === 'exponential' || kind === 'full-jitter' || kind === 'decorrelated-jitter';
}

export function toPolicy(s: LaneSettings): RetryPolicy {
  switch (s.kind) {
    case 'none':
    case 'immediate':
      return { kind: s.kind };
    case 'fixed':
      return { kind: 'fixed', base: s.base };
    default:
      return { kind: s.kind, base: s.base, cap: Math.max(s.cap, s.base) };
  }
}

export function toClient(s: LaneSettings): ClientConfig {
  return {
    policy: toPolicy(s),
    maxAttempts: s.kind === 'none' ? 1 : s.maxAttempts,
    honorRetryAfter: s.honorRetryAfter,
    retryBudget: s.retryBudget,
    timeout: s.timeout,
  };
}

export function fromClient(c: ClientConfig, fallback?: LaneSettings): LaneSettings {
  const p = c.policy;
  return {
    kind: p.kind,
    base: 'base' in p ? p.base : (fallback?.base ?? 100),
    cap: 'cap' in p ? p.cap : (fallback?.cap ?? 10000),
    maxAttempts: c.maxAttempts,
    honorRetryAfter: c.honorRetryAfter,
    retryBudget: c.retryBudget,
    timeout: c.timeout,
  };
}

export function describeLane(s: LaneSettings): string {
  const parts = [POLICY_LABELS[s.kind]];
  if (s.retryBudget !== null) parts.push(`${Math.round(s.retryBudget * 100)}% budget`);
  if (s.honorRetryAfter && s.kind !== 'none') parts.push('Retry-After');
  return parts.join(' + ');
}
