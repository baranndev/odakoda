import { cleanLine, newId } from "./util";
import { POLL_LIMITS, type PollView, type PollVoters } from "../lib/shared/types";

/**
 * Hızlı anket. Odada aynı anda tek anket olur; yalnızca bellekte tutulur (oda silinince ya da sunucu
 * yeniden başlayınca gider). Herkes yalnızca sayıları görür; kimin ne dediği sahip ve moderatörlere gider.
 */

export class PollError extends Error {}

type Poll = {
  id: string;
  question: string;
  options: string[];
  createdBy: { id: string; nickname: string };
  createdAt: number;
  endsAt: number | null;
  ended: boolean;
  /** memberId → seçilen şık ve oy anındaki takma ad */
  votes: Map<string, { option: number; nickname: string }>;
  timer: ReturnType<typeof setTimeout> | null;
};

const polls = new Map<string, Poll>();

/** Süre dolup anket kendiliğinden bitince çağrılır (socket katmanı herkese yayınlar) */
let onAutoEnd: (roomId: string) => void = () => {};
export const setPollAutoEnd = (fn: typeof onAutoEnd) => void (onAutoEnd = fn);

export const getPoll = (roomId: string) => polls.get(roomId) ?? null;

export function pollView(p: Poll): PollView {
  const counts = p.options.map(() => 0);
  for (const v of p.votes.values()) counts[v.option]++;
  return {
    id: p.id,
    question: p.question,
    options: p.options,
    counts,
    total: p.votes.size,
    createdBy: p.createdBy.nickname,
    createdAt: p.createdAt,
    endsAt: p.endsAt,
    ended: p.ended,
  };
}

export function pollVoters(p: Poll): PollVoters {
  const byOption: string[][] = p.options.map(() => []);
  for (const v of p.votes.values()) byOption[v.option].push(v.nickname);
  for (const list of byOption) list.sort((a, b) => a.localeCompare(b, "tr"));
  return { pollId: p.id, byOption };
}

export const myPollVote = (roomId: string, memberId: string) => polls.get(roomId)?.votes.get(memberId)?.option ?? null;

export function createPoll(roomId: string, by: { id: string; nickname: string }, raw: Record<string, unknown>) {
  const cur = polls.get(roomId);
  if (cur && !cur.ended) throw new PollError("Odada açık bir anket var. Önce onu bitir.");

  const question = cleanLine(raw.question, POLL_LIMITS.question.max);
  if (question.length < POLL_LIMITS.question.min) throw new PollError("Soruyu yaz.");
  const list = Array.isArray(raw.options) ? raw.options : [];
  const options = list.map((o) => cleanLine(o, POLL_LIMITS.option.max)).filter(Boolean);
  if (options.length < POLL_LIMITS.options.min) throw new PollError("En az iki şık yaz.");
  if (options.length > POLL_LIMITS.options.max) throw new PollError(`En fazla ${POLL_LIMITS.options.max} şık olabilir.`);
  if (new Set(options.map((o) => o.toLocaleLowerCase("tr"))).size !== options.length) throw new PollError("Aynı şıkkı iki kez yazdın.");
  const duration = Number(raw.durationSec ?? 0);
  if (!(POLL_LIMITS.durations as readonly number[]).includes(duration)) throw new PollError("Geçersiz süre.");

  if (cur?.timer) clearTimeout(cur.timer);
  const now = Date.now();
  const p: Poll = {
    id: newId(),
    question,
    options,
    createdBy: by,
    createdAt: now,
    endsAt: duration ? now + duration * 1000 : null,
    ended: false,
    votes: new Map(),
    timer: null,
  };
  if (duration)
    p.timer = setTimeout(() => {
      if (polls.get(roomId) !== p || p.ended) return;
      p.ended = true;
      p.timer = null;
      onAutoEnd(roomId);
    }, duration * 1000);
  polls.set(roomId, p);
  return p;
}

function openPoll(roomId: string, pollId: string) {
  const p = polls.get(roomId);
  if (!p || p.id !== pollId) throw new PollError("Bu anket artık yok.");
  return p;
}

/** Oy verir ya da oyu değiştirir; aynı şıkka tekrar basmak oyu geri alır */
export function votePoll(roomId: string, pollId: string, member: { id: string; nickname: string }, option: unknown) {
  const p = openPoll(roomId, pollId);
  if (p.ended) throw new PollError("Anket bitti, artık oy verilemez.");
  if (option === null) {
    p.votes.delete(member.id);
    return null;
  }
  const i = Number(option);
  if (!Number.isInteger(i) || i < 0 || i >= p.options.length) throw new PollError("Geçersiz şık.");
  p.votes.set(member.id, { option: i, nickname: member.nickname });
  return i;
}

export function endPoll(roomId: string, pollId: string) {
  const p = openPoll(roomId, pollId);
  if (p.ended) return p;
  p.ended = true;
  if (p.timer) clearTimeout(p.timer);
  p.timer = null;
  return p;
}

/** Bitmiş anketi herkesin ekranından kaldırır */
export function clearPoll(roomId: string, pollId: string) {
  const p = openPoll(roomId, pollId);
  if (!p.ended) throw new PollError("Önce anketi bitir.");
  polls.delete(roomId);
}

export function dropPoll(roomId: string) {
  const p = polls.get(roomId);
  if (p?.timer) clearTimeout(p.timer);
  polls.delete(roomId);
}
