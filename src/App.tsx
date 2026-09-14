import { useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import type { Config } from './ui/engine';
import { niceMax } from './ui/format';
import { Footer } from './ui/Footer';
import { Header } from './ui/Header';
import { Lane } from './ui/Lane';
import { compareLanes } from './ui/metrics';
import { fromClient, toClient, type LaneSettings } from './ui/model';
import { Playback } from './ui/Playback';
import { PolicyExplainer } from './ui/PolicyExplainer';
import { Presets } from './ui/Presets';
import { ScenarioControls } from './ui/ScenarioControls';
import { DEFAULT_SCENARIO, SCENARIOS, type Scenario } from './ui/scenarios';
import type { Scales } from './ui/Timeline';
import { perSecond } from './ui/series';
import { usePlayback } from './ui/usePlayback';
import { useSimulation } from './ui/useSimulation';

export default function App() {
  const [presetId, setPresetId] = useState<string | null>(DEFAULT_SCENARIO.id);
  const [base, setBase] = useState<Config>(DEFAULT_SCENARIO.config);
  const [laneA, setLaneA] = useState<LaneSettings>(() => fromClient(DEFAULT_SCENARIO.a));
  const [laneB, setLaneB] = useState<LaneSettings>(() => fromClient(DEFAULT_SCENARIO.b));
  const [hover, setHover] = useState<number | null>(null);

  const configA = useMemo(() => ({ ...base, client: toClient(laneA) }), [base, laneA]);
  const configB = useMemo(() => ({ ...base, client: toClient(laneB) }), [base, laneB]);
  const { results, busy } = useSimulation(configA, configB);
  const playback = usePlayback();

  // Play the story once when the first results arrive; after that the full view stays put.
  const played = useRef(false);
  useEffect(() => {
    if (!results || played.current) return;
    played.current = true;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) playback.play(0);
  }, [results, playback]);

  const pick = (s: Scenario) => {
    setPresetId(s.id);
    setBase(s.config);
    setLaneA(fromClient(s.a, laneA));
    setLaneB(fromClient(s.b, laneB));
    setHover(null);
    playback.play(0);
  };
  const custom = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPresetId(null);
  };

  const scales: Scales = useMemo(() => {
    if (!results) return { yMax: 1, qMax: 1 };
    let top = base.server.rateLimit?.perSecond ?? 0;
    let q = 1;
    for (const r of [results.a, results.b])
      for (const b of r.buckets) {
        top = Math.max(top, perSecond(b.ok + b.rateLimited + b.unavailable + b.timedOut, r.config.bucket));
        q = Math.max(q, b.serverQueue);
      }
    // Keep the capacity line on the chart unless it would squash the traffic into a sliver.
    const capacity = (base.server.concurrency / base.server.serviceTime) * 1000;
    if (capacity <= top * 1.6) top = Math.max(top, capacity);
    return { yMax: niceMax(top * 1.04), qMax: niceMax(q) };
  }, [results, base]);

  const wins = useMemo(() => (results ? compareLanes(results.a, results.b) : {}), [results]);
  const bucketCount = results?.a.buckets.length ?? 0;
  const hoverIdx = hover !== null && hover < bucketCount ? hover : null;

  return (
    <div className="page">
      <Header />
      <main>
        <Presets scenarios={SCENARIOS} active={presetId} onPick={pick} />
        <section className="scenario-panel" aria-labelledby="scenario-title">
          <h2 id="scenario-title" className="panel-title">
            Shared scenario
          </h2>
          <ScenarioControls scenario={base} onChange={custom(setBase)} />
        </section>
        <div className="stage">
          <Playback
            reveal={playback.reveal}
            playing={playback.playing}
            duration={base.duration}
            onPlay={() => playback.play(playback.reveal >= 1 ? 0 : playback.reveal)}
            onStop={playback.stop}
            onScrub={playback.scrub}
          />
          <div className={`lanes${busy && results ? ' is-busy' : ''}`}>
            <Lane id="A" settings={laneA} onSettings={custom(setLaneA)} result={results?.a ?? null} scales={scales} reveal={playback.reveal} hover={hoverIdx} onHover={setHover} wins={wins} />
            <Lane id="B" settings={laneB} onSettings={custom(setLaneB)} result={results?.b ?? null} scales={scales} reveal={playback.reveal} hover={hoverIdx} onHover={setHover} wins={wins} />
          </div>
          <p className="stage-note">Both lanes share the same y-scale and the same random seed, so the only difference is the client settings.</p>
        </div>
        <PolicyExplainer />
      </main>
      <Footer />
    </div>
  );
}
