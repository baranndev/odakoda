"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Ack, BoardItem, BoardState } from "@/lib/shared/types";

type AckRes<T> = Parameters<Ack<T>>[0];
type Call = <T = unknown>(event: string, payload?: unknown) => Promise<AckRes<T>>;

export interface RemoteCursor {
  /** "" = beyaz tahta, dolu = belge kimliği */
  doc: string;
  page: number;
  x: number;
  y: number;
  t: number;
}

type HistoryEntry = { type: "add"; items: BoardItem[] } | { type: "delete"; items: BoardItem[] };

const DRAFT_TTL = 4000;
const CURSOR_TTL = 5000;

export function newBoardId() {
  const a = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  let s = "";
  const r = crypto.getRandomValues(new Uint8Array(16));
  for (const b of r) s += a[b % a.length];
  return s;
}

/**
 * Ortak tahtanın durumu. Abonelikler oda boyunca açık kalır; tahta ilk açıldığında yüklenir.
 */
export function useBoard({
  call,
  emit,
  subscribe,
  connected,
  toast,
}: {
  call: Call;
  emit: (event: string, payload: unknown) => void;
  subscribe: (event: string, fn: (...args: any[]) => void) => () => void;
  connected: boolean;
  toast: (text: string, tone?: "error" | "ok") => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [wanted, setWanted] = useState(false);
  const [pages, setPages] = useState(1);
  const [locked, setLocked] = useState(false);
  const [items, setItems] = useState<BoardItem[]>([]);
  const [page, setPage] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, BoardItem & { t: number }>>({});
  const [cursors, setCursors] = useState<Record<string, RemoteCursor>>({});
  const undo = useRef<HistoryEntry[]>([]);
  const redo = useRef<HistoryEntry[]>([]);
  const [, setHistoryTick] = useState(0);
  const loadedRef = useRef(false);
  loadedRef.current = loaded;

  const load = useCallback(async () => {
    const res = await call<BoardState>("board:state");
    if (!res.ok || !res.data) return;
    setItems(res.data.items);
    setPages(res.data.pages);
    setLocked(res.data.locked);
    setPage((p) => Math.min(p, res.data!.pages - 1));
    setLoaded(true);
  }, [call]);

  // Tahta açılınca ve bağlantı yeniden kurulunca yükle
  useEffect(() => {
    if (wanted && connected) void load();
  }, [wanted, connected, load]);

  useEffect(() => {
    const offs = [
      subscribe("board:added", (item: BoardItem) => {
        if (!loadedRef.current) return;
        setItems((list) => (list.some((i) => i.id === item.id) ? list : [...list, item]));
        setDrafts((d) => {
          if (!d[item.id]) return d;
          const { [item.id]: _gone, ...rest } = d;
          return rest;
        });
      }),
      subscribe("board:deleted", (ids: string[]) => {
        const set = new Set(ids);
        setItems((list) => list.filter((i) => !set.has(i.id)));
      }),
      subscribe("board:cleared", ({ page: p, doc = "", by }: { page: number; doc?: string; by: string }) => {
        setItems((list) => list.filter((i) => !(i.page === p && (i.doc ?? "") === doc)));
        undo.current = [];
        redo.current = [];
        setHistoryTick((t) => t + 1);
        if (loadedRef.current)
          toast(doc ? `${by}, belgenin ${p + 1}. sayfasındaki çizimleri temizledi.` : `${by}, ${p + 1}. sayfayı temizledi.`, "ok");
      }),
      subscribe("board:pages", (n: number) => setPages(n)),
      subscribe("board:locked", (v: boolean) => setLocked(v)),
      subscribe("board:goto", ({ page: p, by }: { page: number; by: string }) => {
        setPage(p);
        if (loadedRef.current) toast(`${by} herkesi ${p + 1}. sayfaya getirdi.`, "ok");
      }),
      subscribe("board:draft", (item: BoardItem) => setDrafts((d) => ({ ...d, [item.id]: { ...item, t: Date.now() } }))),
      subscribe("board:cursor", (c: { memberId: string; gone?: boolean; doc?: string; page: number; x: number; y: number }) =>
        setCursors((all) => {
          if (c.gone) {
            if (!all[c.memberId]) return all;
            const { [c.memberId]: _gone, ...rest } = all;
            return rest;
          }
          return { ...all, [c.memberId]: { doc: c.doc ?? "", page: c.page, x: c.x, y: c.y, t: Date.now() } };
        }),
      ),
    ];
    return () => offs.forEach((off) => off());
  }, [subscribe, toast]);

  // Eskiyen taslakları ve imleçleri temizle
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setDrafts((d) => {
        const keys = Object.keys(d).filter((k) => now - d[k].t > DRAFT_TTL);
        if (!keys.length) return d;
        const next = { ...d };
        keys.forEach((k) => delete next[k]);
        return next;
      });
      setCursors((c) => {
        const keys = Object.keys(c).filter((k) => now - c[k].t > CURSOR_TTL);
        if (!keys.length) return c;
        const next = { ...c };
        keys.forEach((k) => delete next[k]);
        return next;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  // ---------- Değişiklikler (iyimser: önce ekranda, sonra sunucuda) ----------

  const pushHistory = (e: HistoryEntry) => {
    undo.current.push(e);
    if (undo.current.length > 100) undo.current.shift();
    redo.current = [];
    setHistoryTick((t) => t + 1);
  };

  const sendAdd = useCallback(
    async (list: BoardItem[]) => {
      setItems((cur) => {
        const ids = new Set(cur.map((i) => i.id));
        return [...cur, ...list.filter((i) => !ids.has(i.id))];
      });
      for (const item of list) {
        const res = await call<BoardItem>("board:add", { item });
        if (!res.ok) {
          setItems((cur) => cur.filter((i) => i.id !== item.id));
          toast(res.error);
          return false;
        }
      }
      return true;
    },
    [call, toast],
  );

  const sendDelete = useCallback(
    async (list: BoardItem[]) => {
      const ids = new Set(list.map((i) => i.id));
      setItems((cur) => cur.filter((i) => !ids.has(i.id)));
      const res = await call<string[]>("board:delete", { ids: [...ids] });
      if (!res.ok) {
        setItems((cur) => [...cur, ...list]);
        toast(res.error);
        return false;
      }
      return true;
    },
    [call, toast],
  );

  const add = useCallback(
    async (item: BoardItem) => {
      if (await sendAdd([item])) pushHistory({ type: "add", items: [item] });
    },
    [sendAdd],
  );

  const remove = useCallback(
    async (list: BoardItem[]) => {
      if (!list.length) return;
      if (await sendDelete(list)) pushHistory({ type: "delete", items: list });
    },
    [sendDelete],
  );

  const doUndo = useCallback(async () => {
    const e = undo.current.pop();
    if (!e) return;
    setHistoryTick((t) => t + 1);
    const ok = e.type === "add" ? await sendDelete(e.items) : await sendAdd(e.items);
    if (ok) redo.current.push(e);
    setHistoryTick((t) => t + 1);
  }, [sendAdd, sendDelete]);

  const doRedo = useCallback(async () => {
    const e = redo.current.pop();
    if (!e) return;
    setHistoryTick((t) => t + 1);
    const ok = e.type === "add" ? await sendAdd(e.items) : await sendDelete(e.items);
    if (ok) undo.current.push(e);
    setHistoryTick((t) => t + 1);
  }, [sendAdd, sendDelete]);

  const fail = (res: AckRes<unknown>) => !res.ok && toast(res.error);

  return {
    open: useCallback(() => setWanted(true), []),
    loaded,
    pages,
    locked,
    items,
    page,
    setPage,
    drafts,
    cursors,
    canUndo: undo.current.length > 0,
    canRedo: redo.current.length > 0,
    add,
    remove,
    undo: doUndo,
    redo: doRedo,
    draft: useCallback((item: BoardItem) => emit("board:draft", item), [emit]),
    cursor: useCallback((c: { doc: string; page: number; x: number; y: number } | null) => emit("board:cursor", c), [emit]),
    addPage: useCallback(async () => {
      const res = await call<number>("board:addPage");
      if (res.ok && res.data) {
        setPages(res.data);
        setPage(res.data - 1);
      } else fail(res);
    }, [call]),
    clear: useCallback(async (p: number, doc = "") => fail(await call("board:clear", { page: p, doc })), [call]),
    setLock: useCallback(async (v: boolean) => {
      const res = await call("board:lock", { locked: v });
      if (res.ok) toast(v ? "Tahta kilitlendi: yalnızca sahip ve moderatörler çizebilir." : "Tahta herkese açıldı.", "ok");
      else fail(res);
    }, [call]),
    bringAll: useCallback(
      async (p: number) => {
        const res = await call("board:goto", { page: p });
        if (res.ok) toast(`Herkes ${p + 1}. sayfaya getirildi.`, "ok");
        else fail(res);
      },
      [call],
    ),
  };
}

export type BoardController = ReturnType<typeof useBoard>;
