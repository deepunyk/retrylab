import type { CSSProperties } from 'react';
import { fmtMs } from './format';
import { SERIES } from './series';

interface Props {
  reveal: number;
  playing: boolean;
  duration: number;
  onPlay: () => void;
  onStop: () => void;
  onScrub: (r: number) => void;
}

export function Playback({ reveal, playing, duration, onPlay, onStop, onScrub }: Props) {
  return (
    <div className="playback">
      <div className="transport">
        <button type="button" className="play" onClick={playing ? onStop : onPlay} aria-label={playing ? 'Pause replay' : 'Replay the run'}>
          {playing ? (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="3.5" y="3" width="3" height="10" rx="1" />
              <rect x="9.5" y="3" width="3" height="10" rx="1" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4.5 2.8v10.4a.6.6 0 0 0 .9.5l8.3-5.2a.6.6 0 0 0 0-1L5.4 2.3a.6.6 0 0 0-.9.5z" />
            </svg>
          )}
          <span>{playing ? 'Pause' : 'Replay'}</span>
        </button>
        <input
          type="range"
          className="scrubber"
          min={0}
          max={1000}
          value={Math.round(reveal * 1000)}
          onChange={(e) => onScrub(Number(e.target.value) / 1000)}
          aria-label="Simulated time shown"
          style={{ '--fill': `${reveal * 100}%` } as CSSProperties}
        />
        <span className="clock">
          {fmtMs(duration * reveal)} <span>/ {fmtMs(duration)}</span>
        </span>
      </div>
      <ul className="legend" aria-label="Legend">
        {SERIES.map((s) => (
          <li key={s.key}>
            <i className={`swatch ${s.cls}`} />
            {s.label}
          </li>
        ))}
        <li>
          <i className="key-line key-capacity" />
          Server capacity
        </li>
        <li>
          <i className="key-hatch" />
          Outage
        </li>
        <li>
          <i className="key-line key-queue" />
          Queue
        </li>
      </ul>
    </div>
  );
}
