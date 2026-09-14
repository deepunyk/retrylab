import { useCallback, useEffect, useRef, useState } from 'react';

const PLAY_MS = 6000;

/** Reveal fraction 0..1 for the replay animation. Starts fully revealed. */
export function usePlayback() {
  const [reveal, setReveal] = useState(1);
  const [playing, setPlaying] = useState(false);
  const frame = useRef(0);

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    setPlaying(false);
  }, []);

  const play = useCallback((from?: number) => {
    cancelAnimationFrame(frame.current);
    setPlaying(true);
    const start = Math.max(0, Math.min(1, from ?? 0));
    setReveal(start);
    const t0 = performance.now();
    const tick = (now: number) => {
      const r = Math.min(1, start + (now - t0) / PLAY_MS);
      setReveal(r);
      if (r < 1) frame.current = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    frame.current = requestAnimationFrame(tick);
  }, []);

  const scrub = useCallback(
    (r: number) => {
      stop();
      setReveal(r);
    },
    [stop],
  );

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return { reveal, playing, play, stop, scrub };
}
