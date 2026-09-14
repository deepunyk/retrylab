import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import type { Bucket, Result } from './engine';
import { fmtMs, fmtNum } from './format';
import { SERIES, perSecond } from './series';

export interface Scales {
  /** Top of the attempts axis, attempts per second. */
  yMax: number;
  /** Top of the queue axis, requests waiting. */
  qMax: number;
}

interface Props {
  result: Result;
  scales: Scales;
  /** 0..1 share of the run that is revealed (playback). */
  reveal: number;
  hover: number | null;
  onHover: (i: number | null) => void;
  label: string;
}

const M = { l: 44, r: 14, t: 14 };
const GAP = 26;
const Q_H = 46;
const AXIS_H = 22;

/** Tracks the rendered width so the SVG is drawn at 1:1 pixels and text stays readable on phones. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Timeline({ result, scales, reveal, hover, onHover, label }: Props) {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const [wrapRef, W] = useWidth(640);
  const MAIN_H = Math.round(Math.min(200, Math.max(150, W * 0.3)));
  const H = M.t + MAIN_H + GAP + Q_H + AXIS_H;
  const PW = W - M.l - M.r;
  const Q_TOP = M.t + MAIN_H + GAP;
  const { config, buckets } = result;
  const dur = config.duration;
  const x = (t: number) => M.l + (Math.min(t, dur) / dur) * PW;
  const y = (v: number) => M.t + MAIN_H - (Math.min(v, scales.yMax) / scales.yMax) * MAIN_H;
  const yq = (v: number) => Q_TOP + Q_H - (Math.min(v, scales.qMax) / scales.qMax) * Q_H;

  // Stacked step areas, bottom to top.
  const cum = buckets.map(() => 0);
  const layers = SERIES.map((s) => {
    const lower = cum.slice();
    buckets.forEach((b, i) => (cum[i] += perSecond(b[s.key], config.bucket)));
    const upper = cum.slice();
    let d = '';
    buckets.forEach((b, i) => {
      const x0 = x(b.t);
      const x1 = x(b.t + config.bucket);
      d += `${i === 0 ? 'M' : 'L'}${x0.toFixed(1)},${y(upper[i]).toFixed(1)}L${x1.toFixed(1)},${y(upper[i]).toFixed(1)}`;
    });
    for (let i = buckets.length - 1; i >= 0; i--) {
      const b = buckets[i];
      d += `L${x(b.t + config.bucket).toFixed(1)},${y(lower[i]).toFixed(1)}L${x(b.t).toFixed(1)},${y(lower[i]).toFixed(1)}`;
    }
    return { ...s, d: d + 'Z' };
  });

  let queuePath = '';
  buckets.forEach((b, i) => {
    queuePath += `${i === 0 ? 'M' : 'L'}${x(b.t + config.bucket / 2).toFixed(1)},${yq(b.serverQueue).toFixed(1)}`;
  });
  const queueArea = `${queuePath}L${x(buckets.at(-1)!.t + config.bucket / 2).toFixed(1)},${Q_TOP + Q_H}L${x(config.bucket / 2).toFixed(1)},${Q_TOP + Q_H}Z`;

  const capacity = (config.server.concurrency / config.server.serviceTime) * 1000;
  const rate = config.server.rateLimit?.perSecond ?? null;
  const outage = config.server.outage;
  const revealX = M.l + PW * reveal;
  const revealT = dur * reveal;

  const ticks = [0, 0.5, 1].map((f) => f * scales.yMax);
  const step = pickTimeStep(dur, W);
  const timeTicks: number[] = [];
  for (let t = 0; t <= dur + 1; t += step) timeTicks.push(t);

  const idxAt = (e: PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    const t = ((vx - M.l) / PW) * dur;
    if (t < 0 || t > dur || t > revealT) return null;
    return Math.min(buckets.length - 1, Math.floor(t / config.bucket));
  };

  const hb = hover !== null ? buckets[hover] : undefined;

  return (
    <div className="timeline" ref={wrapRef}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${label}: attempts per second by outcome over ${fmtMs(dur)}, with server queue below`}
        onPointerMove={(e) => onHover(idxAt(e))}
        onPointerDown={(e) => onHover(idxAt(e))}
        onPointerLeave={(e) => e.pointerType === 'mouse' && onHover(null)}
      >
        <defs>
          <clipPath id={`clip-${uid}`}>
            <rect x={M.l} y={0} width={Math.max(0, revealX - M.l)} height={H} />
          </clipPath>
          <pattern id={`hatch-${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" className="hatch-line" />
          </pattern>
        </defs>

        {outage && (
          <g className="outage">
            <rect x={x(outage.start)} y={M.t} width={x(outage.start + outage.duration) - x(outage.start)} height={MAIN_H} fill={`url(#hatch-${uid})`} />
            <rect x={x(outage.start)} y={M.t} width={x(outage.start + outage.duration) - x(outage.start)} height={MAIN_H} className="outage-fill" />
            <rect x={x(outage.start)} y={Q_TOP} width={x(outage.start + outage.duration) - x(outage.start)} height={Q_H} className="outage-fill" />
            <text x={x(outage.start) + 4} y={M.t + 26} className="chart-note">
              outage
            </text>
          </g>
        )}

        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'axis-base' : 'grid'} />
            <text x={M.l - 6} y={y(v) + 3.5} className="tick" textAnchor="end">
              {fmtNum(v)}
            </text>
          </g>
        ))}


        <text x={M.l + 4} y={M.t + 11} className="chart-note">
          attempts/s by outcome
        </text>
        <g clipPath={`url(#clip-${uid})`}>
          {layers.map((l) => (
            <path key={l.key} d={l.d} className={`area ${l.cls}`} />
          ))}
          <path d={queueArea} className="queue-area" />
          <path d={queuePath} className="queue-line" />
        </g>

        {capacity <= scales.yMax ? (
          <>
            <line x1={M.l} x2={W - M.r} y1={y(capacity)} y2={y(capacity)} className="capacity-line" />
            <text x={W - M.r} y={y(capacity) - 5} className="chart-note" textAnchor="end">
              server capacity {fmtNum(capacity)}/s
            </text>
          </>
        ) : (
          <text x={W - M.r} y={M.t + 11} className="chart-note" textAnchor="end">
            server capacity {fmtNum(capacity)}/s (above chart)
          </text>
        )}
        {rate !== null && rate < scales.yMax && Math.abs(y(rate) - y(capacity)) > 12 && (
          <>
            <line x1={M.l} x2={W - M.r} y1={y(rate)} y2={y(rate)} className="rate-line" />
            <text x={W - M.r} y={y(rate) - 5} className="chart-note" textAnchor="end">
              rate limit {fmtNum(rate)}/s
            </text>
          </>
        )}

        <line x1={M.l} x2={W - M.r} y1={Q_TOP + Q_H} y2={Q_TOP + Q_H} className="axis-base" />
        <line x1={M.l} x2={W - M.r} y1={Q_TOP} y2={Q_TOP} className="grid" />
        <text x={M.l - 6} y={Q_TOP + 4} className="tick" textAnchor="end">
          {fmtNum(scales.qMax)}
        </text>
        <text x={M.l + 4} y={Q_TOP - 5} className="chart-note">
          server queue (requests waiting)
        </text>

        {timeTicks.map((t) => (
          <text key={t} x={x(t)} y={H - 6} className="tick" textAnchor={t === 0 ? 'start' : t >= dur ? 'end' : 'middle'}>
            {t === 0 ? '0' : `${Math.round(t / 1000)}s`}
          </text>
        ))}

        {reveal > 0 && reveal < 1 && <line x1={revealX} x2={revealX} y1={M.t} y2={Q_TOP + Q_H} className="playhead" />}

        {hb && (
          <rect x={x(hb.t)} y={M.t} width={Math.max(1, x(hb.t + config.bucket) - x(hb.t))} height={Q_TOP + Q_H - M.t} className="hover-band" />
        )}
      </svg>
      {hb && <Tooltip bucket={hb} bucketMs={config.bucket} left={(x(hb.t + config.bucket / 2) / W) * 100} />}
    </div>
  );
}

function Tooltip({ bucket: b, bucketMs, left }: { bucket: Bucket; bucketMs: number; left: number }) {
  const flip = left > 60;
  const ps = (n: number) => fmtNum(perSecond(n, bucketMs));
  const unit = bucketMs === 1000 ? '' : ' /s';
  return (
    <div className={`tooltip${flip ? ' is-flipped' : ''}`} style={{ left: `${left}%` }} role="status">
      <div className="tooltip-head">
        {fmtMs(b.t)} – {fmtMs(b.t + bucketMs)}
      </div>
      <table>
        <tbody>
          <tr>
            <th>Sent{unit}</th>
            <td>{ps(b.sent)}</td>
          </tr>
          <tr className="sub">
            <th>first / retry</th>
            <td>
              {ps(b.firstAttempts)} / {ps(b.retries)}
            </td>
          </tr>
          {SERIES.map((s) => (
            <tr key={s.key}>
              <th>
                <i className={`swatch ${s.cls}`} />
                {s.label}
              </th>
              <td>{ps(b[s.key])}</td>
            </tr>
          ))}
          <tr>
            <th>Abandoned jobs</th>
            <td>{fmtNum(b.abandoned)}</td>
          </tr>
          <tr>
            <th>Server queue</th>
            <td>{fmtNum(b.serverQueue)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function pickTimeStep(dur: number, width: number): number {
  const max = width < 480 ? 5 : 8;
  for (const s of [5000, 10000, 15000, 30000, 60000, 120000]) if (dur / s <= max) return s;
  return 300000;
}
