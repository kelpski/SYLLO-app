"use client";

import { createStudySession, setSubtaskCompleted } from "@syllo/database";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Textarea,
  Checkbox,
  cn,
  useToast,
} from "@syllo/ui";
import { Maximize2, Minimize2, Pause, Play, SkipForward, Square, Volume2, VolumeX } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { useInvalidate, useTask, useTasks } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { chime, createAmbientPlayer, type AmbientPlayer, type NoiseKind } from "@/lib/study/ambient";
import { STUDY_ROOT, useStudyApi } from "@/lib/study/queries";
import {
  TIMER_STORAGE_KEY,
  advance,
  estimatedFinish,
  finish,
  focusMs,
  formatClock,
  initialTimer,
  parseTimerState,
  pause,
  phaseElapsedMs,
  phaseTargetMs,
  remainingMs,
  reset,
  resume,
  serialize,
  setMode,
  settle,
  start,
  type TimerMode,
  type TimerState,
} from "@/lib/study/timer";
import { useST } from "@/lib/study/use-st";
import { NONE } from "./common";
import { ignoreFailure } from "@/lib/ignore-failure";

const UUID = /^[0-9a-f-]{36}$/i;

/** Timer state persisted to localStorage on every change; time is always derived from timestamps. */
function usePersistentTimer(initialTaskId: string | null) {
  const [state, setState] = useState<TimerState>(() => initialTimer("pomodoro", { taskId: initialTaskId }));
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const saved = parseTimerState(localStorage.getItem(TIMER_STORAGE_KEY));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore after hydration
    if (saved && (saved.sessionStartedAt !== null || !initialTaskId)) setState(saved);
    else if (saved) setState({ ...saved, taskId: initialTaskId });
    setLoaded(true);
  }, [initialTaskId]);
  useEffect(() => {
    if (loaded) localStorage.setItem(TIMER_STORAGE_KEY, serialize(state));
  }, [state, loaded]);
  // Another tab changed the timer → follow it.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== TIMER_STORAGE_KEY) return;
      const next = parseTimerState(e.newValue);
      if (next) setState(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return [state, setState, loaded] as const;
}

export function FocusMode() {
  const st = useST();
  const fmt = useFormat();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const params = useSearchParams();
  const paramTask = params.get("taskId");
  const [timer, setTimer, loaded] = usePersistentTimer(paramTask && UUID.test(paramTask) ? paramTask : null);
  const [now, setNow] = useState(() => Date.now());
  const tasks = useTasks("all");
  const task = useTask(timer.taskId);
  const [ending, setEnding] = useState<{ focusedMinutes: number; endedAt: number } | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [noise, setNoise] = useState<NoiseKind | "off">("off");
  const [volume, setVolume] = useState(30);
  const playerRef = useRef<AmbientPlayer | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const lastStatus = useRef(timer.status);

  // Tick: only re-renders; all values are computed from timestamps.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    const onVisible = () => setNow(Date.now());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Close a phase exactly at its end (also after the tab slept).
  useEffect(() => {
    const settled = settle(timer, now);
    if (settled !== timer) setTimer(settled);
  }, [now, timer, setTimer]);

  useEffect(() => {
    if (lastStatus.current === "running" && timer.status === "phase_done") {
      chime();
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification(timer.phase === "focus" ? st("focus.notifyFocusDone") : st("focus.notifyBreakDone"));
      }
    }
    lastStatus.current = timer.status;
  }, [timer.status, timer.phase, st]);

  useEffect(() => {
    const rem = remainingMs(timer, now);
    const label = timer.status === "running" && rem !== null ? `${formatClock(rem)} · ${st("focus.title")}` : null;
    if (label) document.title = label;
  }, [timer, now, st]);

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === boxRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      playerRef.current?.stop();
    };
  }, []);

  const setAmbient = (kind: NoiseKind | "off") => {
    setNoise(kind);
    playerRef.current ??= createAmbientPlayer();
    if (kind === "off") playerRef.current?.stop();
    else {
      playerRef.current?.setVolume(volume / 100);
      playerRef.current?.play(kind);
    }
  };

  const update = useCallback((fn: (s: TimerState, now: number) => TimerState) => setTimer((s) => fn(s, Date.now())), [setTimer]);

  const begin = async () => {
    const t = Date.now();
    const first = timer.sessionStartedAt === null;
    update(start);
    if (typeof Notification !== "undefined" && Notification.permission === "default") void ignoreFailure(Notification.requestPermission(), "notification permission prompt");
    if (first && timer.phase === "focus") {
      const minutes = Math.round((phaseTargetMs(timer) ?? 60 * 60_000) / 60_000);
      try {
        const s = await createStudySession(db, {
          task_id: timer.taskId,
          subject_id: task.data?.subject_id ?? null,
          title: task.data?.title ?? st("focus.sessionTitle"),
          starts_at: new Date(t).toISOString(),
          ends_at: new Date(t + minutes * 60_000).toISOString(),
          planned_minutes: Math.max(1, minutes),
          status: "in_progress",
          started_at: new Date(t).toISOString(),
          is_flexible: false,
        });
        setTimer((cur) => ({ ...cur, sessionId: s.id }));
      } catch {
        // Offline or no permission: the session is saved when it ends.
      }
    }
  };

  const end = () => {
    const res = finish(timer, Date.now());
    setTimer(res.state);
    setEnding({ focusedMinutes: res.focusedMinutes, endedAt: res.endedAt });
  };

  const toggleFullscreen = async () => {
    if (document.fullscreenElement) await ignoreFailure(document.exitFullscreen(), "exit fullscreen");
    else await boxRef.current?.requestFullscreen().catch(() => setFullscreen((v) => !v));
  };

  const target = phaseTargetMs(timer);
  const rem = remainingMs(timer, now);
  const elapsed = phaseElapsedMs(timer, now);
  const finishAt = estimatedFinish(timer, now);
  const focused = focusMs(timer, now);
  const idle = timer.status === "idle" && timer.sessionStartedAt === null;
  const progress = target ? elapsed / target : 0;
  const subtasks = task.data?.task_subtasks ?? [];

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={st("focus.title")} description={st("focus.subtitle")} />
      <div ref={boxRef} className={cn("grid gap-6 lg:grid-cols-[1fr_320px]", fullscreen && "fixed inset-0 z-50 place-content-center overflow-auto bg-background p-8 lg:grid-cols-1")}>
        <Card className={cn("flex flex-col items-center gap-6 p-8", fullscreen && "border-0 shadow-none")}>
          {idle ? (
            <SegmentedControl
              aria-label={st("focus.mode")}
              value={timer.mode}
              onValueChange={(m: TimerMode) => setTimer((s) => setMode(s, m))}
              options={(["pomodoro", "custom", "stopwatch"] as const).map((m) => ({ value: m, label: st(`focus.modes.${m}`) }))}
            />
          ) : (
            <Badge variant={timer.phase === "focus" ? "primary" : "success"} size="md">
              {st(`focus.phases.${timer.phase}`)}
              {timer.mode === "pomodoro" ? ` · ${st("focus.cycle", { count: timer.cycles + (timer.phase === "focus" ? 1 : 0) })}` : ""}
            </Badge>
          )}

          <div className="relative grid size-64 place-items-center">
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
              <circle cx="50" cy="50" r="46" className="fill-none stroke-background-secondary" strokeWidth="4" />
              {target && progress > 0 ? <circle cx="50" cy="50" r="46" className={cn("fill-none", timer.phase === "focus" ? "stroke-primary" : "stroke-success")} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${progress * 289} 289`} /> : null}
            </svg>
            <div className="text-center" role="timer" aria-live="off">
              <p className="text-[56px] font-semibold tabular-nums tracking-tight">{loaded ? formatClock(rem ?? elapsed) : "--:--"}</p>
              <p className="text-small text-foreground-muted">
                {timer.status === "phase_done"
                  ? st("focus.phaseDone")
                  : finishAt
                    ? st("focus.finishAt", { time: fmt.time(new Date(finishAt)) })
                    : timer.mode === "stopwatch" && !idle
                      ? st("focus.elapsed")
                      : ""}
              </p>
            </div>
          </div>

          {idle ? (
            timer.mode === "custom" ? (
              <Field label={st("focus.minutes")}>
                <Input type="number" min={1} max={600} value={timer.customMinutes} onChange={(e) => setTimer((s) => ({ ...s, customMinutes: Math.max(1, Math.min(600, Number(e.target.value) || 1)) }))} className="w-28 text-center" />
              </Field>
            ) : timer.mode === "pomodoro" ? (
              <div className="grid grid-cols-3 gap-3">
                {(["focusMinutes", "breakMinutes", "longBreakMinutes"] as const).map((k) => (
                  <Field key={k} label={st(`focus.pomodoro.${k}`)}>
                    <Input type="number" min={1} max={180} value={timer.pomodoro[k]} onChange={(e) => setTimer((s) => ({ ...s, pomodoro: { ...s.pomodoro, [k]: Math.max(1, Math.min(180, Number(e.target.value) || 1)) } }))} className="w-20 text-center" />
                  </Field>
                ))}
              </div>
            ) : null
          ) : null}

          <div className="flex flex-wrap justify-center gap-2">
            {timer.status === "running" ? (
              <Button size="lg" variant="secondary" leadingIcon={<Pause />} onClick={() => update(pause)}>
                {st("focus.pause")}
              </Button>
            ) : timer.status === "phase_done" && timer.mode === "pomodoro" ? (
              <Button size="lg" leadingIcon={<Play />} onClick={() => update((s, n) => advance(s, n))}>
                {timer.phase === "focus" ? st("focus.startBreak") : st("focus.startFocus")}
              </Button>
            ) : timer.status !== "phase_done" ? (
              <Button size="lg" leadingIcon={<Play />} onClick={() => (idle ? void begin() : update(resume))}>
                {idle ? st("focus.start") : st("focus.resume")}
              </Button>
            ) : null}
            {timer.mode === "pomodoro" && !idle && timer.status !== "phase_done" ? (
              <Button size="lg" variant="ghost" leadingIcon={<SkipForward />} onClick={() => update((s, n) => advance(s, n, s.status === "running"))}>
                {timer.phase === "focus" ? st("focus.skipToBreak") : st("focus.skipBreak")}
              </Button>
            ) : null}
            {!idle ? (
              <Button size="lg" variant="outline" leadingIcon={<Square />} onClick={end}>
                {st("focus.stop")}
              </Button>
            ) : null}
            <Button size="lg" variant="ghost" leadingIcon={fullscreen ? <Minimize2 /> : <Maximize2 />} onClick={() => void toggleFullscreen()} aria-pressed={fullscreen}>
              {fullscreen ? st("focus.exitFullscreen") : st("focus.fullscreen")}
            </Button>
          </div>
          {!idle ? <p className="text-small text-foreground-secondary">{st("focus.focusedSoFar", { time: fmt.duration(Math.floor(focused / 60_000)) })}</p> : null}
        </Card>

        <div className={cn("space-y-4", fullscreen && "mx-auto w-full max-w-md")}>
          <Card className="space-y-3 p-4">
            <h2 className="text-small font-semibold">{st("focus.workingOn")}</h2>
            <Select value={timer.taskId ?? NONE} onValueChange={(v) => setTimer((s) => ({ ...s, taskId: v === NONE ? null : v }))} disabled={!idle}>
              <SelectTrigger aria-label={st("focus.chooseTask")}>
                <SelectValue placeholder={st("focus.chooseTask")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{st("focus.noTask")}</SelectItem>
                {(tasks.data ?? []).map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {task.data ? (
              <p className="text-caption text-foreground-muted">
                {task.data.estimated_minutes ? st("focus.estimate", { time: fmt.duration(task.data.estimated_minutes) }) : st("focus.noEstimate")}
                {task.data.actual_minutes ? ` · ${st("focus.spent", { time: fmt.duration(task.data.actual_minutes) })}` : ""}
              </p>
            ) : null}
            {subtasks.length ? (
              <ul className="space-y-1.5">
                {subtasks.map((s) => (
                  <li key={s.id}>
                    <label className="flex items-start gap-2 text-small">
                      <Checkbox
                        checked={s.is_completed}
                        onCheckedChange={async (v) => {
                          await setSubtaskCompleted(db, s.id, v === true).catch(() => toast({ title: st("errors.server.description"), variant: "error" }));
                          await invalidate("task", "tasks");
                        }}
                      />
                      <span className={cn(s.is_completed && "text-foreground-muted line-through")}>{s.title}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
          <Card className="space-y-2 p-4">
            <h2 className="text-small font-semibold">{st("focus.notes")}</h2>
            <Textarea rows={4} value={timer.notes} onChange={(e) => setTimer((s) => ({ ...s, notes: e.target.value.slice(0, 5000) }))} placeholder={st("focus.notesPlaceholder")} aria-label={st("focus.notes")} />
          </Card>
          <Card className="space-y-3 p-4">
            <h2 className="flex items-center gap-2 text-small font-semibold">
              {noise === "off" ? <VolumeX aria-hidden className="size-4" /> : <Volume2 aria-hidden className="size-4" />} {st("focus.ambient")}
            </h2>
            <SegmentedControl
              aria-label={st("focus.ambient")}
              size="sm"
              value={noise}
              onValueChange={setAmbient}
              options={(["off", "white", "pink", "brown"] as const).map((n) => ({ value: n, label: st(`focus.noise.${n}`) }))}
            />
            <Slider
              value={[volume]}
              min={0}
              max={100}
              step={5}
              thumbLabels={[st("focus.volume")]}
              onValueChange={(v) => {
                setVolume(v[0] ?? 0);
                playerRef.current?.setVolume((v[0] ?? 0) / 100);
              }}
              disabled={noise === "off"}
            />
            <p className="text-caption text-foreground-muted">{st("focus.ambientNote")}</p>
          </Card>
        </div>
      </div>

      {ending ? (
        <EndSessionDialog
          timer={timer}
          focusedMinutes={ending.focusedMinutes}
          endedAt={ending.endedAt}
          taskTitle={task.data?.title ?? null}
          taskProgress={task.data?.progress_percent ?? 0}
          plannedMinutes={timer.mode === "stopwatch" ? null : Math.round((timer.mode === "custom" ? timer.customMinutes : timer.pomodoro.focusMinutes))}
          onCancel={() => setEnding(null)}
          onDone={async (another) => {
            setEnding(null);
            playerRef.current?.stop();
            setNoise("off");
            await invalidate(STUDY_ROOT, "tasks", "task", "calendar");
            // Another session starts right away; its study_sessions row is written when it ends.
            setTimer((s) => (another ? start(reset(s), Date.now()) : reset(s)));
          }}
        />
      ) : null}
    </div>
  );
}

function EndSessionDialog({
  timer,
  focusedMinutes,
  endedAt,
  taskTitle,
  taskProgress,
  plannedMinutes,
  onCancel,
  onDone,
}: {
  timer: TimerState;
  focusedMinutes: number;
  endedAt: number;
  taskTitle: string | null;
  taskProgress: number;
  plannedMinutes: number | null;
  onCancel: () => void;
  onDone: (another: boolean) => Promise<void>;
}) {
  const st = useST();
  const fmt = useFormat();
  const api = useStudyApi();
  const { toast } = useToast();
  const [completed, setCompleted] = useState<"yes" | "no">("no");
  const [progress, setProgress] = useState(taskProgress);
  const [estimate, setEstimate] = useState<"accurate" | "longer" | "shorter">("accurate");
  const [remaining, setRemaining] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (another: boolean) => {
    setSaving(true);
    try {
      const rem = Number(remaining);
      await api.post("/api/v1/focus/complete", {
        sessionId: timer.sessionId,
        taskId: timer.taskId,
        title: taskTitle,
        startedAt: new Date(timer.sessionStartedAt ?? endedAt - focusedMinutes * 60_000).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        focusedMinutes,
        plannedMinutes,
        taskCompleted: Boolean(timer.taskId) && completed === "yes",
        progressPercent: timer.taskId && completed === "no" ? progress : null,
        estimate: timer.taskId ? estimate : null,
        remainingMinutes: timer.taskId && completed === "no" && remaining.trim() && Number.isFinite(rem) ? Math.round(rem) : null,
        notes: timer.notes.trim() || null,
      });
      toast({ title: st("focus.saved", { time: fmt.duration(focusedMinutes) }), variant: "success" });
      await onDone(another);
    } catch {
      toast({ title: st("errors.server.description"), variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent closeLabel={st("common.actions.close")}>
        <DialogHeader>
          <DialogTitle>{st("focus.completed")}</DialogTitle>
          <DialogDescription>{taskTitle ? st("focus.completedSummary", { duration: fmt.duration(focusedMinutes), title: taskTitle }) : st("focus.focusedFor", { time: fmt.duration(focusedMinutes) })}</DialogDescription>
        </DialogHeader>
        {timer.taskId ? (
          <div className="space-y-4">
            <Field label={st("focus.end.completed")}>
              {() => <SegmentedControl aria-label={st("focus.end.completed")} value={completed} onValueChange={setCompleted} options={[{ value: "yes", label: st("common.actions.yes") }, { value: "no", label: st("focus.end.notYet") }]} />}
            </Field>
            {completed === "no" ? (
              <Field label={st("focus.end.progress", { percent: progress })}>
                {() => <Slider value={[progress]} min={0} max={100} step={5} onValueChange={(v) => setProgress(v[0] ?? 0)} thumbLabels={[st("focus.end.progressLabel")]} />}
              </Field>
            ) : null}
            <Field label={st("focus.end.estimate")}>
              {() => (
                <SegmentedControl
                  aria-label={st("focus.end.estimate")}
                  size="sm"
                  value={estimate}
                  onValueChange={setEstimate}
                  options={[
                    { value: "accurate", label: st("focus.end.accurate") },
                    { value: "longer", label: st("focus.end.longer") },
                    { value: "shorter", label: st("focus.end.shorter") },
                  ]}
                />
              )}
            </Field>
            {completed === "no" && estimate !== "accurate" ? (
              <Field label={st("focus.end.remaining")} hint={st("focus.end.remainingHint")}>
                <Input type="number" min={0} max={10080} value={remaining} onChange={(e) => setRemaining(e.target.value)} className="w-28" />
              </Field>
            ) : null}
            <p className="text-caption text-foreground-muted">{st("focus.end.actualNote", { time: fmt.duration(focusedMinutes) })}</p>
          </div>
        ) : (
          <p className="text-small text-foreground-secondary">{st("focus.end.noTask")}</p>
        )}
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={saving}>
            {st("focus.end.keepGoing")}
          </Button>
          <Button variant="outline" onClick={() => void save(true)} loading={saving}>
            {st("focus.end.another")}
          </Button>
          <Button onClick={() => void save(false)} loading={saving}>
            {st("focus.end.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
