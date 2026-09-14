import type { Result } from './engine';
import { METRICS, type LaneId } from './metrics';

export function SummaryCards({ lane, result, wins }: { lane: LaneId; result: Result; wins: Record<string, LaneId | null> }) {
  const s = result.summary;
  return (
    <div className="summary">
      <div className="summary-cards">
        {METRICS.map((m) => {
          const v = m.value(result);
          const won = wins[m.key] === lane;
          const lost = wins[m.key] !== null && !won;
          return (
            <div key={m.key} className={`card${won ? ' is-better' : ''}${lost ? ' is-worse' : ''}${v === Infinity ? ' is-bad' : ''}${Number.isNaN(v) ? ' is-na' : ''}`} title={m.hint}>
              <div className="card-label">{m.label}</div>
              <div className="card-row">
                <div className="card-value">{m.format(v, result)}</div>
                {won && (
                  <div className="card-badge">
                    <svg viewBox="0 0 12 12" aria-hidden="true">
                      <path d="M2.5 6.5l2.2 2.2 4.8-5" />
                    </svg>
                    better
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="summary-foot">
        {s.completed.toLocaleString('en-US')} of {s.jobs.toLocaleString('en-US')} jobs completed
      </p>
    </div>
  );
}
