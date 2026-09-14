import { FieldGroup, NumberField, Toggle } from './Controls';
import { outageScenario, rateLimitScenario, type Config, type ServerConfig } from './engine';

interface Props {
  scenario: Config;
  onChange: (c: Config) => void;
}

const DEFAULT_RATE = rateLimitScenario.server.rateLimit ?? { perSecond: 300, burst: 300 };
const DEFAULT_OUTAGE = outageScenario.server.outage ?? { start: 30000, duration: 20000 };

export function ScenarioControls({ scenario: c, onChange }: Props) {
  const setTop = <K extends keyof Config>(k: K, v: Config[K]) => onChange({ ...c, [k]: v });
  const setServer = (patch: Partial<ServerConfig>) => onChange({ ...c, server: { ...c.server, ...patch } });
  const rate = c.server.rateLimit;
  const outage = c.server.outage;
  const capacity = (c.server.concurrency / c.server.serviceTime) * 1000;
  const load = c.jobsPerSecond / capacity;
  return (
    <div className="scenario">
      <FieldGroup title="Traffic">
        <NumberField label="Clients" value={c.clients} min={1} max={10000} onChange={(v) => setTop('clients', Math.round(v))} />
        <NumberField label="New jobs" unit="/s" value={c.jobsPerSecond} min={1} max={5000} onChange={(v) => setTop('jobsPerSecond', v)} />
        <NumberField label="Run for" unit="s" scale={1000} value={c.duration} min={10} max={600} step={10} onChange={(v) => setTop('duration', v)} />
      </FieldGroup>
      <FieldGroup
        title="Server"
        aside={
          <span className={`group-note${load > 0.9 ? ' is-warn' : ''}`}>
            capacity {Math.round(capacity)}/s · {Math.round(load * 100)}% busy
          </span>
        }
      >
        <NumberField label="Concurrency" value={c.server.concurrency} min={1} max={2000} onChange={(v) => setServer({ concurrency: Math.round(v) })} />
        <NumberField label="Service time" unit="ms" value={c.server.serviceTime} min={1} max={30000} step={10} onChange={(v) => setServer({ serviceTime: v })} />
        <NumberField label="Queue limit" value={c.server.queueLimit} min={0} max={100000} step={10} onChange={(v) => setServer({ queueLimit: Math.round(v) })} />
      </FieldGroup>
      <FieldGroup
        title="Rate limit"
        aside={<Toggle label={rate ? 'On' : 'Off'} checked={!!rate} onChange={(on) => setServer({ rateLimit: on ? DEFAULT_RATE : null })} />}
      >
        <NumberField label="Tokens" unit="/s" value={rate?.perSecond ?? DEFAULT_RATE.perSecond} min={1} max={10000} disabled={!rate} onChange={(v) => rate && setServer({ rateLimit: { ...rate, perSecond: v } })} />
        <NumberField label="Burst" value={rate?.burst ?? DEFAULT_RATE.burst} min={1} max={10000} disabled={!rate} onChange={(v) => rate && setServer({ rateLimit: { ...rate, burst: Math.round(v) } })} />
        <NumberField label="Retry-After" unit="s" scale={1000} value={c.server.retryAfter} min={0} max={120} step={0.5} disabled={!rate} onChange={(v) => setServer({ retryAfter: v })} />
      </FieldGroup>
      <FieldGroup
        title="Outage"
        aside={<Toggle label={outage ? 'On' : 'Off'} checked={!!outage} onChange={(on) => setServer({ outage: on ? DEFAULT_OUTAGE : null })} />}
      >
        <NumberField label="Starts at" unit="s" scale={1000} value={outage?.start ?? DEFAULT_OUTAGE.start} min={0} max={600} disabled={!outage} onChange={(v) => outage && setServer({ outage: { ...outage, start: v } })} />
        <NumberField label="Lasts" unit="s" scale={1000} value={outage?.duration ?? DEFAULT_OUTAGE.duration} min={0.1} max={600} disabled={!outage} onChange={(v) => outage && setServer({ outage: { ...outage, duration: v } })} />
      </FieldGroup>
    </div>
  );
}
