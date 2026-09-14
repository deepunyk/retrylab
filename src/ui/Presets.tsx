import type { Scenario } from './scenarios';

interface Props {
  scenarios: Scenario[];
  active: string | null;
  onPick: (s: Scenario) => void;
}

export function Presets({ scenarios, active, onPick }: Props) {
  const current = scenarios.find((s) => s.id === active);
  return (
    <section className="presets" aria-label="Presets">
      <div className="preset-row">
        <span className="preset-kicker">Presets</span>
        {scenarios.map((s) => (
          <button key={s.id} type="button" className={`chip${s.id === active ? ' is-on' : ''}`} aria-pressed={s.id === active} onClick={() => onPick(s)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className="preset-caption" aria-live="polite">
        {current ? current.caption : 'Custom setup. Pick a preset to reset both lanes and the scenario.'}
      </p>
    </section>
  );
}
