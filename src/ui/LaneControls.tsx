import { NumberField, Segmented, SelectField, Toggle } from './Controls';
import { POLICY_KINDS, POLICY_LABELS, usesBase, usesCap, type LaneSettings, type PolicyKind } from './model';

interface Props {
  settings: LaneSettings;
  onChange: (s: LaneSettings) => void;
}

const BUDGETS = [
  { value: null, label: 'Off' },
  { value: 0.1, label: '10%' },
  { value: 0.2, label: '20%' },
];

export function LaneControls({ settings: s, onChange }: Props) {
  const set = <K extends keyof LaneSettings>(k: K, v: LaneSettings[K]) => onChange({ ...s, [k]: v });
  const retries = s.kind !== 'none';
  return (
    <div className="lane-controls">
      <SelectField
        label="Retry policy"
        value={s.kind}
        options={POLICY_KINDS.map((k) => ({ value: k, label: POLICY_LABELS[k] }))}
        onChange={(v) => set('kind', v as PolicyKind)}
      />
      <NumberField label="Base delay" unit="ms" value={s.base} min={1} max={60000} step={10} disabled={!usesBase(s.kind)} onChange={(v) => set('base', v)} />
      <NumberField label="Cap" unit="s" scale={1000} value={s.cap} min={0.01} max={300} step={0.5} disabled={!usesCap(s.kind)} onChange={(v) => set('cap', v)} />
      <NumberField label="Max attempts" value={s.maxAttempts} min={1} max={20} disabled={!retries} onChange={(v) => set('maxAttempts', Math.round(v))} />
      <NumberField label="Timeout" unit="s" scale={1000} value={s.timeout} min={0.05} max={120} step={0.5} onChange={(v) => set('timeout', v)} />
      <Segmented label="Retry budget" value={s.retryBudget} options={BUDGETS} onChange={(v) => set('retryBudget', v)} />
      <div className="field field-toggle">
        <Toggle label="Honor Retry-After" checked={s.honorRetryAfter} disabled={!retries} onChange={(v) => set('honorRetryAfter', v)} />
      </div>
    </div>
  );
}
