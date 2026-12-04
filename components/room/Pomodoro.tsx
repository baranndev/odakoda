"use client";

import { useEffect, useRef } from "react";
import { Pause, Play, RotateCcw, SkipForward, Coffee, Brain, ChevronDown, X } from "lucide-react";
import { cn } from "../ui";
import { formatClock } from "@/lib/client/session";
import { POMODORO_BREAK_MS, POMODORO_FOCUS_MS, type PomodoroState } from "@/lib/shared/types";

/** Faz değişiminde kısa, yumuşak bir zil sesi. */
function chime(kind: "focus" | "break") {
  try {
    const ctx = new AudioContext();
    const notes = kind === "break" ? [659.25, 783.99, 1046.5] : [523.25, 659.25];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 1);
    });
    setTimeout(() => ctx.close(), 1600);
  } catch {}
}

export function remainingOf(p: PomodoroState, now: number) {
  return p.running && p.endsAt != null ? Math.max(0, p.endsAt - now) : p.remainingMs;
}

/** Faz değişince zil çalar. Panel kapalıyken de çalışsın diye panelden ayrı. */
export function usePomodoroChime(state: PomodoroState | null) {
  const prevPhase = useRef(state?.phase);
  useEffect(() => {
    if (!state) return;
    if (prevPhase.current !== undefined && prevPhase.current !== state.phase && state.running) chime(state.phase);
    prevPhase.current = state.phase;
  }, [state?.phase, state?.running]);
}

/** Panel kapatıldığında yerinde duran ince şerit: süreyi gösterir, tıklayınca paneli geri açar. */
export function PomodoroPill({ state, now, onOpen }: { state: PomodoroState; now: number; onOpen: () => void }) {
  const isFocus = state.phase === "focus";
  return (
    <button
      onClick={onOpen}
      title="Pomodoro'yu göster"
      className="group flex w-full items-center gap-2.5 rounded-2xl border border-line-soft bg-panel-2 px-4 py-3 text-left transition hover:border-line hover:bg-panel-3/60"
    >
      <span className={cn("size-2 shrink-0 rounded-full", isFocus ? "bg-focus" : "bg-break", state.running && "animate-pulse")} />
      <span className="text-[13px] font-semibold text-fg-2">Pomodoro</span>
      <span className="font-mono text-[13px] tabular-nums text-fg">{formatClock(remainingOf(state, now))}</span>
      <span className="text-[12px] text-muted">{isFocus ? "Odak" : "Mola"}{state.running ? "" : " · duraklatıldı"}</span>
      <span className="ml-auto inline-flex items-center gap-1 text-[12px] text-muted group-hover:text-fg-2">
        Göster <ChevronDown className="size-3.5" />
      </span>
    </button>
  );
}

export function PomodoroPanel({
  state,
  now,
  canControl,
  onAction,
  onClose,
}: {
  state: PomodoroState;
  now: number;
  canControl: boolean;
  onAction: (a: "start" | "pause" | "reset" | "skip") => void;
  onClose?: () => void;
}) {
  const remaining = remainingOf(state, now);
  const total = state.phase === "focus" ? POMODORO_FOCUS_MS : POMODORO_BREAK_MS;
  const progress = 1 - remaining / total;
  const isFocus = state.phase === "focus";

  const R = 84;
  const C = 2 * Math.PI * R;
  const color = isFocus ? "var(--color-focus)" : "var(--color-break)";

  return (
    <section className="relative overflow-hidden rounded-2xl border border-line-soft bg-panel-2 p-5">
      <div className={cn("absolute -right-16 -top-16 size-56 opacity-50 blur-2xl", isFocus ? "glow-focus" : "glow-break")} />
      <div className="relative flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-fg-2">Pomodoro</h3>
        <div className="flex items-center gap-1">
          <span className="text-[12px] text-muted">{state.cycles} seans tamamlandı</span>
          {onClose && (
            <button
              onClick={onClose}
              title="Pomodoro'yu gizle"
              aria-label="Pomodoro'yu gizle"
              className="-mr-1.5 grid size-7 place-items-center rounded-md text-muted transition hover:bg-panel-3 hover:text-fg"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      <div className="relative mx-auto mt-3 grid w-fit place-items-center">
        <svg width="200" height="200" viewBox="0 0 200 200" className="-rotate-90">
          <circle cx="100" cy="100" r={R} fill="none" stroke="#1f2534" strokeWidth="9" />
          <circle
            cx="100"
            cy="100"
            r={R}
            fill="none"
            stroke={color}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - Math.min(1, Math.max(0, progress)))}
            style={{ transition: "stroke-dashoffset 1s linear, stroke .4s", filter: `drop-shadow(0 0 10px ${color})` }}
          />
        </svg>
        <div className="absolute text-center">
          <p className="font-mono text-[42px] font-semibold leading-none tabular-nums tracking-tight">{formatClock(remaining)}</p>
          <p
            className={cn(
              "mt-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.22em]",
              isFocus ? "text-focus" : "text-break",
            )}
          >
            {isFocus ? <Brain className="size-3.5" /> : <Coffee className="size-3.5" />}
            {isFocus ? "Odak" : "Mola"}
          </p>
          {!state.running && <p className="mt-1 text-[11px] text-muted">Duraklatıldı</p>}
        </div>
      </div>

      {canControl ? (
        <div className="relative mt-4 flex items-center justify-center gap-2">
          <IconBtn label="Sıfırla" onClick={() => onAction("reset")}>
            <RotateCcw className="size-4" />
          </IconBtn>
          <button
            onClick={() => onAction(state.running ? "pause" : "start")}
            className={cn(
              "inline-flex h-11 min-w-32 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-[#120a06] transition active:scale-[0.98]",
              isFocus ? "bg-focus hover:brightness-110" : "bg-break hover:brightness-110",
            )}
          >
            {state.running ? <Pause className="size-4" /> : <Play className="size-4" />}
            {state.running ? "Duraklat" : "Başlat"}
          </button>
          <IconBtn label={isFocus ? "Molaya geç" : "Odağa geç"} onClick={() => onAction("skip")}>
            <SkipForward className="size-4" />
          </IconBtn>
        </div>
      ) : (
        <p className="relative mt-4 text-center text-[12px] text-muted">Sayacı oda sahibi ve moderatörler yönetir.</p>
      )}
    </section>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className="grid size-11 place-items-center rounded-xl border border-line bg-panel-3 text-fg-2 transition hover:text-fg"
    >
      {children}
    </button>
  );
}
