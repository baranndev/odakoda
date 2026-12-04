"use client";

import { useEffect, useRef } from "react";
import type { RoomState } from "./useRoom";

/**
 * Oda sonu "çalışma kartı" için kişinin bu odadaki oturum istatistikleri.
 * Yalnızca bu tarayıcı sekmesinde (sessionStorage) tutulur; sunucuya gönderilmez.
 */
export interface SessionStats {
  roomName: string;
  joinedAt: number;
  lastSeenAt: number;
  /** Oturum boyunca odada çevrimiçi görülen kişiler (ben dahil), takma adlarıyla */
  people: string[];
  myName: string;
  /** Oturum boyunca tamamlanan odak seansları */
  pomodoros: number;
  /** Oturum boyunca asistana sorulan sorular (odadaki herkes) */
  aiQuestions: number;
}

const key = (roomId: string) => `odakoda:stats:${roomId}`;

export function readSessionStats(roomId: string): SessionStats | null {
  try {
    const raw = sessionStorage.getItem(key(roomId));
    return raw ? (JSON.parse(raw) as SessionStats) : null;
  } catch {
    return null;
  }
}

function write(roomId: string, s: SessionStats) {
  try {
    sessionStorage.setItem(key(roomId), JSON.stringify(s));
  } catch {}
}

/** Oda açıkken istatistikleri toplar ve her değişiklikte sekmeye yazar. */
export function useSessionStats(roomId: string, room: Pick<RoomState, "snapshot" | "members" | "me" | "pomodoro" | "ai">) {
  const ref = useRef<{ stats: SessionStats; cyclesAtStart: number; aiSeen: Set<string> } | null>(null);
  const { snapshot, members, me, pomodoro, ai } = room;

  // İlk anlık görüntüde başlat; aynı sekmede yeniden bağlanınca önceki oturumu sürdür
  useEffect(() => {
    if (!snapshot || ref.current) return;
    const prev = readSessionStats(roomId);
    // Ayrılıp sonra geri gelindiyse aradaki süre çalışma süresine sayılmasın
    if (prev) {
      const gap = Date.now() - prev.lastSeenAt;
      if (gap > 60_000) prev.joinedAt += gap;
    }
    const stats: SessionStats = prev ?? {
      roomName: snapshot.room.name,
      joinedAt: Date.now(),
      lastSeenAt: Date.now(),
      people: [],
      myName: snapshot.me.nickname,
      pomodoros: 0,
      aiQuestions: 0,
    };
    ref.current = {
      stats,
      cyclesAtStart: snapshot.pomodoro.cycles - stats.pomodoros,
      aiSeen: new Set(snapshot.ai.items.map((i) => i.id)),
    };
    write(roomId, stats);
  }, [snapshot, roomId]);

  useEffect(() => {
    const r = ref.current;
    if (!r) return;
    const s = r.stats;
    for (const m of members) if (m.online && !s.people.includes(m.nickname)) s.people.push(m.nickname);
    if (me) {
      s.myName = me.nickname;
      if (!s.people.includes(me.nickname)) s.people.push(me.nickname);
    }
    if (pomodoro) s.pomodoros = Math.max(s.pomodoros, pomodoro.cycles - r.cyclesAtStart);
    for (const i of ai?.items ?? []) {
      if (r.aiSeen.has(i.id)) continue;
      r.aiSeen.add(i.id);
      if (i.action === "ask" && i.status !== "note") s.aiQuestions++;
    }
    s.lastSeenAt = Date.now();
    write(roomId, s);
  }, [members, me, pomodoro, ai, roomId]);

  // Odada sessizce oturan kişinin süresi de güncel kalsın
  useEffect(() => {
    const t = setInterval(() => {
      const r = ref.current;
      if (!r) return;
      r.stats.lastSeenAt = Date.now();
      write(roomId, r.stats);
    }, 15000);
    return () => clearInterval(t);
  }, [roomId]);
}
