"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import { CODE_LIMITS, type CodeFile, type CodeFileMeta, type CodeSyncReply } from "@/lib/shared/code";
import type { Member } from "@/lib/shared/types";

type AckRes<T> = { ok: true; data?: T } | { ok: false; error: string };
type Call = <T = unknown>(event: string, payload?: unknown) => Promise<AckRes<T>>;
type Subscribe = (event: string, fn: (...args: any[]) => void) => () => void;
type Emit = (event: string, payload: unknown) => void;

/** Başkalarından (sunucudan) gelen değişikliklerin kaynağı */
export const REMOTE = "remote";
const OFFLINE = /^(Bağlantı yok|Sunucu yanıt vermedi)/;

/** Üye kimliğinden sabit bir imleç rengi */
const COLORS = ["#ff7a45", "#3ad8a0", "#5b8cff", "#c77dff", "#ffc145", "#ff5d8f", "#2ec4d6", "#9ccc65"];
export function memberColor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

const toU8 = (v: unknown) => (v instanceof Uint8Array ? v : new Uint8Array(v as ArrayBuffer));

export function readFiles(doc: Y.Doc): CodeFile[] {
  const meta = doc.getMap<CodeFileMeta>("meta");
  const out: CodeFile[] = [];
  meta.forEach((m, id) => {
    if (m && typeof m.name === "string") out.push({ id, name: m.name, order: Number(m.order) || 0 });
  });
  return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

const fileText = (doc: Y.Doc, id: string) => doc.getText("f:" + id);

function newFileId() {
  const a = "abcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}

export function totalChars(doc: Y.Doc) {
  return readFiles(doc).reduce((t, f) => t + fileText(doc, f.id).length, 0);
}

/**
 * Odanın ortak kod belgesi. Sahne açıkken bağlı kalır; kapanınca belge bırakılır,
 * yeniden açılınca sunucudan eşitlenir.
 */
export function useCodeDoc({
  call,
  subscribe,
  emit,
  me,
  members,
  toast,
}: {
  call: Call;
  subscribe: Subscribe;
  emit: Emit;
  me: Member;
  members: Member[];
  toast: (text: string, tone?: "error" | "ok") => void;
}) {
  const [gen, setGen] = useState(0);
  const [inst, setInst] = useState<{ doc: Y.Doc; awareness: Awareness } | null>(null);
  const [ready, setReady] = useState(false);
  const [locked, setLocked] = useState(false);
  const [files, setFiles] = useState<CodeFile[]>([]);

  const membersRef = useRef(members);
  membersRef.current = members;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const meRef = useRef(me);
  meRef.current = me;
  /** Yjs istemci kimliği → onu gönderen üye (sunucu doğrular) */
  const owners = useRef(new Map<number, string>());

  const reset = useCallback(() => {
    setReady(false);
    setGen((g) => g + 1);
  }, []);

  // Her kuşakta yeni belge: sunucunun reddettiği bir değişiklik yerelde kalmasın
  useEffect(() => {
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    const me = meRef.current;
    const color = memberColor(me.id);
    awareness.setLocalStateField("user", { name: me.nickname, color, colorLight: color + "33", memberId: me.id });
    setInst({ doc, awareness });
    let alive = true;
    let pending: Uint8Array[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    let syncing = false;

    const refresh = () => setFiles(readFiles(doc));
    const meta = doc.getMap("meta");
    meta.observe(refresh);
    refresh();

    const flush = async () => {
      timer = null;
      if (!pending.length) return;
      const update = pending.length === 1 ? pending[0] : Y.mergeUpdates(pending);
      pending = [];
      if (update.byteLength > CODE_LIMITS.updateBytes) {
        toastRef.current("Değişiklik çok büyük. Daha küçük parçalar hâlinde yapıştır.");
        return reset();
      }
      const res = await call("code:update", { update });
      if (!alive || res.ok) return;
      // Bağlantı koptuysa yeniden bağlanınca eşitlemede gönderilir
      if (OFFLINE.test(res.error)) return;
      toastRef.current(res.error);
      reset();
    };

    const onLocal = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      pending.push(update);
      if (!timer) timer = setTimeout(() => void flush(), 40);
    };
    doc.on("update", onLocal);

    const sync = async () => {
      if (syncing) return;
      syncing = true;
      const res = await call<CodeSyncReply>("code:sync", { vector: Y.encodeStateVector(doc) });
      syncing = false;
      if (!alive) return;
      if (!res.ok) {
        if (!OFFLINE.test(res.error)) toastRef.current(res.error);
        return;
      }
      Y.applyUpdate(doc, toU8(res.data!.update), REMOTE);
      setLocked(res.data!.locked);
      // Bağlantı yokken yapılan değişiklikler
      const mine = Y.encodeStateAsUpdate(doc, toU8(res.data!.vector));
      if (mine.byteLength > 2) {
        pending.push(mine);
        void flush();
      }
      setReady(true);
      emit("code:aw", encodeAwarenessUpdate(awareness, [doc.clientID]));
    };
    void sync();

    const offUpdate = subscribe("code:update", (u: unknown) => Y.applyUpdate(doc, toU8(u), REMOTE));
    const offLocked = subscribe("code:locked", (l: boolean) => setLocked(l));
    const offConnect = subscribe("connect", () => void sync());

    // İmleçler
    const offAw = subscribe("code:aw", ({ memberId, u }: { memberId: string; u: unknown }) => {
      const before = new Set(awareness.getStates().keys());
      applyAwarenessUpdate(awareness, toU8(u), REMOTE);
      for (const [client, state] of awareness.getStates()) {
        if (client === doc.clientID) continue;
        if (!before.has(client) && !owners.current.has(client)) owners.current.set(client, memberId);
        const owner = owners.current.get(client);
        // Gösterilen ad, sunucunun bildirdiği üyeden gelir (ad sahteciliği olmasın)
        if (owner === memberId && state && typeof state === "object") {
          const m = membersRef.current.find((x) => x.id === memberId);
          const color = memberColor(memberId);
          (state as { user?: unknown }).user = { name: m?.nickname ?? "Üye", color, colorLight: color + "33", memberId };
        }
      }
    });
    const offGone = subscribe("code:gone", (memberId: string) => {
      const gone = [...owners.current].filter(([, m]) => m === memberId).map(([c]) => c);
      if (gone.length) removeAwarenessStates(awareness, gone, REMOTE);
    });
    const onAw = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === REMOTE) return;
      const changed = [...added, ...updated, ...removed];
      if (changed.includes(doc.clientID)) emit("code:aw", encodeAwarenessUpdate(awareness, [doc.clientID]));
    };
    awareness.on("update", onAw);
    // Sessiz kalan imleçler 30 sn sonra kaybolmasın diye ara ara yenile
    const ping = setInterval(() => emit("code:aw", encodeAwarenessUpdate(awareness, [doc.clientID])), 15_000);

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      void flush();
      clearInterval(ping);
      meta.unobserve(refresh);
      doc.off("update", onLocal);
      awareness.off("update", onAw);
      // Başkalarının ekranından imlecimi kaldır
      removeAwarenessStates(awareness, [doc.clientID], "local");
      emit("code:aw", encodeAwarenessUpdate(awareness, [doc.clientID]));
      offUpdate();
      offLocked();
      offConnect();
      offAw();
      offGone();
      awareness.destroy();
      doc.destroy();
    };
  }, [gen, call, subscribe, emit, reset]);

  const doc = inst?.doc ?? null;

  // ---------- Dosya işlemleri ----------

  const addFile = useCallback(
    (name: string, text = "") => {
      if (!doc) return null;
      const list = readFiles(doc);
      if (list.length >= CODE_LIMITS.files) return toast(`En fazla ${CODE_LIMITS.files} dosya olabilir.`), null;
      if (list.some((f) => f.name.toLowerCase() === name.toLowerCase())) return toast("Bu adda bir dosya zaten var."), null;
      if (totalChars(doc) + text.length > CODE_LIMITS.totalChars) return toast("Kod belgesi dolu."), null;
      const id = newFileId();
      const order = list.reduce((m, f) => Math.max(m, f.order), 0) + 1;
      doc.transact(() => {
        doc.getMap<CodeFileMeta>("meta").set(id, { name, order });
        if (text) fileText(doc, id).insert(0, text);
      });
      return id;
    },
    [doc, toast],
  );

  const renameFile = useCallback(
    (id: string, name: string) => {
      if (!doc) return false;
      const meta = doc.getMap<CodeFileMeta>("meta");
      const m = meta.get(id);
      if (!m) return false;
      if (readFiles(doc).some((f) => f.id !== id && f.name.toLowerCase() === name.toLowerCase())) {
        toast("Bu adda bir dosya zaten var.");
        return false;
      }
      meta.set(id, { ...m, name });
      return true;
    },
    [doc, toast],
  );

  const deleteFile = useCallback(
    (id: string) => {
      if (!doc) return;
      doc.transact(() => {
        doc.getMap("meta").delete(id);
        const t = fileText(doc, id);
        if (t.length) t.delete(0, t.length);
      });
    },
    [doc],
  );

  const setLock = useCallback(
    async (l: boolean) => {
      const res = await call("code:lock", { locked: l });
      if (!res.ok) return toast(res.error);
      setLocked(l);
      toast(l ? "Kod editörü kilitlendi: yalnızca sen ve moderatörler yazabilir." : "Kod editörü herkese açıldı.", "ok");
    },
    [call, toast],
  );

  return {
    doc,
    awareness: inst?.awareness ?? null,
    gen,
    ready: ready && !!inst,
    locked,
    files,
    text: (id: string) => (doc ? fileText(doc, id) : null),
    addFile,
    renameFile,
    deleteFile,
    setLock,
  };
}

export type CodeDocApi = ReturnType<typeof useCodeDoc>;
