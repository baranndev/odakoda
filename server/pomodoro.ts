import { rows } from "./db";
import { savePomodoro, toPomodoro, getRoom, type RoomRow } from "./rooms";
import { POMODORO_BREAK_MS, POMODORO_FOCUS_MS, type PomodoroPhase, type PomodoroState } from "../lib/shared/types";

const duration = (p: PomodoroPhase) => (p === "focus" ? POMODORO_FOCUS_MS : POMODORO_BREAK_MS);
const timers = new Map<string, NodeJS.Timeout>();

type Broadcast = (roomId: string, state: PomodoroState) => void;
let broadcast: Broadcast = () => {};

export function setPomodoroBroadcast(fn: Broadcast) {
  broadcast = fn;
}

function schedule(roomId: string, state: PomodoroState) {
  clearTimeout(timers.get(roomId));
  timers.delete(roomId);
  if (!state.running || state.endsAt == null) return;
  const delay = Math.max(0, state.endsAt - Date.now());
  timers.set(
    roomId,
    setTimeout(() => void advance(roomId), delay + 50),
  );
}

/** Faz bittiğinde kendiliğinden bir sonraki faza geçer (odak → mola → odak ...). */
async function advance(roomId: string) {
  timers.delete(roomId);
  const room = await getRoom(roomId);
  if (!room) return;
  const s = toPomodoro(room);
  if (!s.running || s.endsAt == null || s.endsAt > Date.now() + 100) return schedule(roomId, s);
  const next = nextPhase(s, true);
  await commit(roomId, next);
}

function nextPhase(s: PomodoroState, keepRunning: boolean): PomodoroState {
  const phase: PomodoroPhase = s.phase === "focus" ? "break" : "focus";
  const cycles = s.phase === "focus" ? s.cycles + 1 : s.cycles;
  const remainingMs = duration(phase);
  return {
    phase,
    cycles,
    running: keepRunning,
    remainingMs,
    endsAt: keepRunning ? Date.now() + remainingMs : null,
  };
}

async function commit(roomId: string, s: PomodoroState) {
  await savePomodoro(roomId, s);
  schedule(roomId, s);
  broadcast(roomId, s);
  return s;
}

export type PomodoroAction = "start" | "pause" | "reset" | "skip";

export async function applyPomodoro(room: RoomRow, action: PomodoroAction) {
  const s = toPomodoro(room);
  const now = Date.now();
  switch (action) {
    case "start":
      if (s.running) return s;
      return commit(room.id, { ...s, running: true, endsAt: now + s.remainingMs });
    case "pause":
      if (!s.running || s.endsAt == null) return s;
      return commit(room.id, { ...s, running: false, endsAt: null, remainingMs: Math.max(0, s.endsAt - now) });
    case "reset":
      return commit(room.id, { phase: "focus", running: false, endsAt: null, remainingMs: POMODORO_FOCUS_MS, cycles: s.cycles });
    case "skip":
      return commit(room.id, nextPhase(s, s.running));
  }
}

/** Sunucu yeniden başlarsa çalışan sayaçları yeniden zamanlar. */
export async function restorePomodoros() {
  const list = await rows<RoomRow>("SELECT * FROM rooms WHERE pomo_running = 1 AND expires_at > ?", [Date.now()]);
  for (const r of list) schedule(r.id, toPomodoro(r));
}

export function clearPomodoro(roomId: string) {
  clearTimeout(timers.get(roomId));
  timers.delete(roomId);
}
