import { useId, useState, type ReactNode } from 'react';

interface NumberFieldProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Display/edit in a different unit than stored, e.g. seconds for a value stored in ms. */
  scale?: number;
  disabled?: boolean;
  hint?: string;
}

export function NumberField({ label, value, onChange, unit, min = 0, max = 1e9, step = 1, scale = 1, disabled, hint }: NumberFieldProps) {
  const id = useId();
  const shown = round(value / scale);
  const [draft, setDraft] = useState(String(shown));
  const [synced, setSynced] = useState(shown);
  if (synced !== shown) {
    // The value changed from outside (preset, clamp): show it instead of the stale draft.
    setSynced(shown);
    setDraft(String(shown));
  }
  const commit = (text: string) => {
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n)) return;
    const clamped = Math.min(max, Math.max(min, n));
    onChange(clamped * scale);
  };
  return (
    <label className="field" htmlFor={id} title={hint}>
      <span className="field-label">{label}</span>
      <span className={`field-input${disabled ? ' is-disabled' : ''}`}>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          value={draft}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= min && n <= max) onChange(n * scale);
          }}
          onBlur={(e) => {
            commit(e.target.value);
            setDraft(String(shown));
          }}
        />
        {unit && <span className="field-unit">{unit}</span>}
      </span>
    </label>
  );
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`toggle${disabled ? ' is-disabled' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}

interface SegmentedProps<T> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}

export function Segmented<T>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            className={o.value === value ? 'is-on' : ''}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SelectField({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <label className="field field-wide" htmlFor={id}>
      <span className="field-label">{label}</span>
      <span className="field-input">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

export function FieldGroup({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <fieldset className="group">
      <legend>
        {title}
        {aside}
      </legend>
      <div className="group-fields">{children}</div>
    </fieldset>
  );
}
