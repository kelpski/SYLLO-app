import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { loadTimer, saveTimer } from "./store";
import * as T from "./timer";

/**
 * React binding for the focus timer. Re-renders once per second only while a segment runs and
 * re-derives everything from timestamps on foreground, so it is exact after backgrounding.
 * TODO(stage2): sync finished sessions to `study_sessions` via the offline queue; drive the
 * Live Activity (`createLiveActivity`) and schedule the phase-end local notification from
 * `view.endsAt`.
 */
export function useFocusTimer() {
  const [state, setState] = useState<T.TimerState>(T.initialTimerState);
  const [now, setNow] = useState(() => Date.now());
  const [ready, setReady] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    let alive = true;
    void loadTimer().then((s) => {
      if (!alive) return;
      loaded.current = true;
      setState(T.advance(s, Date.now()));
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (loaded.current) void saveTimer(state);
  }, [state]);

  const ticking = state.status === "running" || state.status === "break";
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setState((s) => T.advance(s, t));
    }, 1000);
    return () => clearInterval(id);
  }, [ticking]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      const t = Date.now();
      setNow(t);
      setState((prev) => T.advance(prev, t));
    });
    return () => sub.remove();
  }, []);

  const act = useCallback((fn: (s: T.TimerState, t: number) => T.TimerState) => {
    const t = Date.now();
    setNow(t);
    setState((s) => fn(s, t));
  }, []);

  return {
    ready,
    state,
    view: T.view(state, now),
    start: (config: T.TimerConfig, opts?: T.StartOptions) => act((_, t) => T.start(config, t, opts)),
    pause: () => act(T.pause),
    resume: () => act(T.resume),
    skip: () => act(T.skip),
    stop: () => act(T.stop),
    reset: () => act(() => T.reset()),
  };
}
