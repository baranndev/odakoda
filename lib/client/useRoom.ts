"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { Ack, AiItem, AiState, Channel, DocState, Member, Message, PomodoroState, Role, RoomExtended, RoomSnapshot, VoiceState } from "@/lib/shared/types";

/** kicked: çıkarıldı ve odaya yasaklandı · removed: çıkarıldı, linkle tekrar katılabilir */
export type ExitReason = "expired" | "kicked" | "removed" | "unauthorized" | "not_found" | "full" | "left" | "banned" | "closed" | "maintenance";

type AckRes<T> = Parameters<Ack<T>>[0];

export interface RoomState {
  snapshot: RoomSnapshot | null;
  channels: Channel[];
  members: Member[];
  me: Member | null;
  pomodoro: PomodoroState | null;
  messages: Record<string, Message[]>;
  voice: VoiceState[];
  doc: DocState | null;
  ai: AiState | null;
  connected: boolean;
  /** Planlanmış ya da başlamış site bakımı */
  /** Son Pass uzatması (kutlama animasyonu için); `seq` her uzatmada artar */
  extended: (RoomExtended & { seq: number }) | null;
  maintenance: { phase: "scheduled" | "active"; startsAt: number; endsAt: number; message: string; kickAll: boolean } | null;
}

export function useRoom(roomId: string, token: string, onExit: (r: ExitReason, message?: string) => void) {
  const [state, setState] = useState<RoomState>({
    snapshot: null,
    channels: [],
    members: [],
    me: null,
    pomodoro: null,
    messages: {},
    voice: [],
    doc: null,
    ai: null,
    connected: false,
    extended: null,
    maintenance: null,
  });
  const [offset, setOffset] = useState(0);
  const socketRef = useRef<Socket | null>(null);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const loadedRef = useRef(new Set<string>());

  useEffect(() => {
    const socket = io({ path: "/socket.io", auth: { roomId, token }, transports: ["websocket", "polling"] });
    socketRef.current = socket;
    let exited = false;
    const exit = (r: ExitReason, message?: string) => {
      if (exited) return;
      exited = true;
      socket.disconnect();
      exitRef.current(r, message);
    };

    socket.on("connect_error", (err) => {
      const map: Record<string, ExitReason> = {
        unauthorized: "unauthorized",
        room_not_found: "expired",
        kicked: "kicked",
        removed: "removed",
        room_full: "full",
      };
      if (err.message === "maintenance") return exit("maintenance");
      if (err.message === "banned") return exit("banned", (err as Error & { data?: { message?: string } }).data?.message);
      if (map[err.message]) exit(map[err.message]);
    });

    socket.on("connect", () => setState((s) => ({ ...s, connected: true })));
    socket.on("disconnect", () => setState((s) => ({ ...s, connected: false })));

    socket.on("room:snapshot", (snap: RoomSnapshot) => {
      setOffset(snap.serverNow - Date.now());
      loadedRef.current.clear();
      setState((s) => ({
        ...s,
        snapshot: snap,
        channels: snap.channels,
        members: snap.members,
        me: snap.me,
        pomodoro: snap.pomodoro,
        voice: snap.voice,
        doc: snap.doc,
        ai: snap.ai,
        messages: {},
      }));
    });
    socket.on("room:error", () => exit("expired"));
    socket.on("room:expired", () => exit("expired"));
    socket.on("me:kicked", (p?: { banned?: boolean }) => exit(p?.banned === false ? "removed" : "kicked"));
    socket.on("me:banned", (p: { message?: string }) => exit("banned", p?.message));
    socket.on("room:closed", () => exit("closed"));
    socket.on("site:maintenance", (m: RoomState["maintenance"]) => setState((s) => ({ ...s, maintenance: m })));
    socket.on("site:maintenance:start", (p: { message?: string }) => exit("maintenance", p?.message));
    socket.on("me:role", (role: Role) => setState((s) => (s.me ? { ...s, me: { ...s.me, role } } : s)));

    socket.on("members:update", (members: Member[]) =>
      setState((s) => {
        const me = s.me ? members.find((m) => m.id === s.me!.id) : undefined;
        return { ...s, members, me: me ? { ...me, online: true } : s.me };
      }),
    );
    socket.on("channel:created", (ch: Channel) =>
      setState((s) => (s.channels.some((c) => c.id === ch.id) ? s : { ...s, channels: [...s.channels, ch] })),
    );
    socket.on("channel:deleted", ({ channelId }: { channelId: string }) =>
      setState((s) => ({ ...s, channels: s.channels.filter((c) => c.id !== channelId) })),
    );
    socket.on("message:new", (msg: Message) =>
      setState((s) => {
        const list = s.messages[msg.channelId];
        if (!list) return s; // henüz yüklenmemiş kanal: açılınca geçmişle birlikte gelir
        if (list.some((m) => m.id === msg.id)) return s;
        return { ...s, messages: { ...s.messages, [msg.channelId]: [...list, msg] } };
      }),
    );
    socket.on("message:deleted", ({ channelId, messageId }: { channelId: string; messageId: string }) =>
      setState((s) => {
        const list = s.messages[channelId];
        if (!list) return s;
        return { ...s, messages: { ...s.messages, [channelId]: list.filter((m) => m.id !== messageId) } };
      }),
    );
    socket.on("voice:update", (voice: VoiceState[]) => setState((s) => ({ ...s, voice })));
    socket.on("doc:state", (doc: DocState | null) => setState((s) => ({ ...s, doc })));

    // Yapay zekâ asistanı: yeni soru, akan cevap parçaları, bitiş ve kota durumu
    const patchAi = (fn: (ai: AiState) => AiState) => setState((s) => (s.ai ? { ...s, ai: fn(s.ai) } : s));
    socket.on("ai:item", (item: AiItem) =>
      patchAi((ai) => (ai.items.some((i) => i.id === item.id) ? ai : { ...ai, items: [...ai.items, item].slice(-30) })),
    );
    socket.on("ai:delta", ({ id, delta }: { id: string; delta: string }) =>
      patchAi((ai) => ({ ...ai, items: ai.items.map((i) => (i.id === id ? { ...i, answer: i.answer + delta } : i)) })),
    );
    socket.on("ai:done", ({ id, status, answer }: Pick<AiItem, "id" | "status" | "answer">) =>
      patchAi((ai) => ({ ...ai, items: ai.items.map((i) => (i.id === id ? { ...i, status, answer } : i)) })),
    );
    socket.on("ai:state", (st: Omit<AiState, "items">) => patchAi((ai) => ({ ...ai, ...st })));
    socket.on("pomodoro:update", (p: PomodoroState) => setState((s) => ({ ...s, pomodoro: p })));
    socket.on("room:extended", (e: RoomExtended) =>
      setState((s) => ({
        ...s,
        snapshot: s.snapshot ? { ...s.snapshot, room: { ...s.snapshot.room, expiresAt: e.expiresAt } } : s.snapshot,
        extended: { ...e, seq: (s.extended?.seq ?? 0) + 1 },
      })),
    );
    // Site yönetimi süreyi uzattı (Pass kutlaması olmadan; duyuru ayrıca "admin:notice" ile gelir)
    socket.on("room:expires", (expiresAt: number) =>
      setState((s) => (s.snapshot ? { ...s, snapshot: { ...s.snapshot, room: { ...s.snapshot.room, expiresAt } } } : s)),
    );
    socket.on("room:locked", (locked: boolean) =>
      setState((s) => (s.snapshot ? { ...s, snapshot: { ...s.snapshot, room: { ...s.snapshot.room, locked } } } : s)),
    );

    return () => {
      exited = true;
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [roomId, token]);

  const call = useCallback(<T = unknown>(event: string, payload: unknown = {}) => {
    return new Promise<AckRes<T>>((resolve) => {
      const s = socketRef.current;
      if (!s?.connected) return resolve({ ok: false, error: "Bağlantı yok. Yeniden bağlanılıyor…" });
      s.timeout(10_000).emit(event, payload, (err: Error | null, res: AckRes<T>) =>
        resolve(err ? { ok: false, error: "Sunucu yanıt vermedi." } : res),
      );
    });
  }, []);

  /** Sunucudan gelen tekil olaylara abone olur (ör. moderatör sesini kapattı). */
  const subscribe = useCallback((event: string, fn: (...args: any[]) => void) => {
    const s = socketRef.current;
    s?.on(event, fn);
    return () => void s?.off(event, fn);
  }, []);

  /** Yanıt beklemeyen, kaybolabilecek anlık olaylar (tahta taslakları, imleçler). */
  const emit = useCallback((event: string, payload: unknown) => {
    const s = socketRef.current;
    if (s?.connected) s.volatile.emit(event, payload);
  }, []);

  const loadHistory = useCallback(
    async (channelId: string) => {
      if (loadedRef.current.has(channelId)) return;
      loadedRef.current.add(channelId);
      const res = await call<Message[]>("channel:history", { channelId });
      if (!res.ok) {
        loadedRef.current.delete(channelId);
        return;
      }
      setState((s) => {
        // Yükleme sırasında gelen yeni mesajları kaybetme
        const live = s.messages[channelId] ?? [];
        const ids = new Set(res.data!.map((m) => m.id));
        return { ...s, messages: { ...s.messages, [channelId]: [...res.data!, ...live.filter((m) => !ids.has(m.id))] } };
      });
    },
    [call],
  );

  return useMemo(
    () => ({ ...state, offset, call, emit, loadHistory, subscribe }),
    [state, offset, call, emit, loadHistory, subscribe],
  );
}

/** Sunucu saatine göre şimdi (ms). */
export function useNow(offset: number, interval = 1000) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    const t = setInterval(() => setNow(Date.now() + offset), interval);
    return () => clearInterval(t);
  }, [offset, interval]);
  return now;
}
