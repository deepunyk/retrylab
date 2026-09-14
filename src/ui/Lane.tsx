import { LaneControls } from './LaneControls';
import type { Result } from './engine';
import type { LaneId } from './metrics';
import { describeLane, type LaneSettings } from './model';
import { SummaryCards } from './SummaryCards';
import { Timeline, type Scales } from './Timeline';

interface Props {
  id: LaneId;
  settings: LaneSettings;
  onSettings: (s: LaneSettings) => void;
  result: Result | null;
  scales: Scales;
  reveal: number;
  hover: number | null;
  onHover: (i: number | null) => void;
  wins: Record<string, LaneId | null>;
}

export function Lane({ id, settings, onSettings, result, scales, reveal, hover, onHover, wins }: Props) {
  return (
    <section className={`lane lane-${id.toLowerCase()}`} aria-label={`Lane ${id}`}>
      <header className="lane-head">
        <span className="lane-tag">{id}</span>
        <h2>{describeLane(settings)}</h2>
      </header>
      <LaneControls settings={settings} onChange={onSettings} />
      {result ? (
        <>
          <Timeline result={result} scales={scales} reveal={reveal} hover={hover} onHover={onHover} label={`Lane ${id}`} />
          <SummaryCards lane={id} result={result} wins={wins} />
        </>
      ) : (
        <div className="timeline is-loading">Simulating…</div>
      )}
    </section>
  );
}
