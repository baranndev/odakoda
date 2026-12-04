import * as Y from "yjs";
import { exec, one } from "./db";
import { CODE_LIMITS, type CodeFileMeta, type CodeSyncReply } from "../lib/shared/code";

/**
 * Odanın ortak kod belgesi (Yjs). Bellekte tutulur, birkaç saniyede bir veritabanına yazılır.
 * Kod sunucuda hiç çalışmaz: yalnızca metin eşitlenir.
 * Oda silinince satır (CASCADE) da silinir.
 */

export class CodeError extends Error {}

interface Entry {
  doc: Y.Doc;
  locked: boolean;
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  lastUse: number;
  /** Belge sınırı aştıysa (ör. kötü niyetli güncellemeler) yeni değişiklik kabul edilmez */
  full: boolean;
}

const SAVE_MS = 3_000;
const IDLE_MS = 10 * 60_000;
/** Kodlanmış belge bu boyutu aşarsa (silinmiş metin izleri dahil) yeni değişiklik alınmaz */
const MAX_STATE_BYTES = 1_500_000;
export const SERVER_ORIGIN = "server";

const entries = new Map<string, Entry>();
const loading = new Map<string, Promise<Entry>>();

/** Sunucunun yaptığı düzeltmeler (sınır aşımı) herkese gönderilir */
let broadcastFix: (roomId: string, update: Uint8Array) => void = () => {};
export const setCodeBroadcast = (fn: typeof broadcastFix) => void (broadcastFix = fn);

async function load(roomId: string): Promise<Entry> {
  const row = await one<{ state: Buffer; locked: number }>("SELECT state, locked FROM code_docs WHERE room_id = ?", [roomId]);
  const doc = new Y.Doc();
  if (row?.state?.length) {
    try {
      Y.applyUpdate(doc, new Uint8Array(row.state));
    } catch (err) {
      console.error("[code] bozuk belge, boş başlatılıyor", roomId, err);
    }
  }
  const e: Entry = { doc, locked: row?.locked === 1, dirty: false, timer: null, lastUse: Date.now(), full: false };
  doc.on("update", (update: Uint8Array, origin: unknown) => {
    scheduleSave(roomId, e);
    if (origin === SERVER_ORIGIN) broadcastFix(roomId, update);
  });
  return e;
}

async function get(roomId: string): Promise<Entry> {
  const e = entries.get(roomId);
  if (e) {
    e.lastUse = Date.now();
    return e;
  }
  let p = loading.get(roomId);
  if (!p) {
    p = load(roomId).finally(() => loading.delete(roomId));
    loading.set(roomId, p);
    void p.then((x) => entries.set(roomId, x));
  }
  return p;
}

function scheduleSave(roomId: string, e: Entry) {
  e.dirty = true;
  if (e.timer) return;
  e.timer = setTimeout(() => void save(roomId, e), SAVE_MS);
}

async function save(roomId: string, e: Entry) {
  if (e.timer) clearTimeout(e.timer);
  e.timer = null;
  if (!e.dirty) return;
  e.dirty = false;
  const state = Y.encodeStateAsUpdate(e.doc);
  if (state.length > MAX_STATE_BYTES) e.full = true;
  try {
    await exec(
      `INSERT INTO code_docs (room_id, state, locked, updated_at) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE state = VALUES(state), locked = VALUES(locked), updated_at = VALUES(updated_at)`,
      [roomId, Buffer.from(state), e.locked ? 1 : 0, Date.now()],
    );
  } catch (err) {
    // Oda silinmişse (yabancı anahtar) sessizce bırak
    if ((err as { code?: string }).code !== "ER_NO_REFERENCED_ROW_2") console.error("[code] kaydedilemedi", roomId, err);
  }
}

function toBytes(v: unknown, max: number): Uint8Array {
  if (v instanceof Uint8Array) {
    if (v.byteLength > max) throw new CodeError("Değişiklik çok büyük. Daha küçük parçalar hâlinde yapıştır.");
    return v;
  }
  if (v instanceof ArrayBuffer) return toBytes(new Uint8Array(v), max);
  throw new CodeError("Geçersiz değişiklik.");
}

export async function codeSync(roomId: string, vector: unknown): Promise<CodeSyncReply> {
  const e = await get(roomId);
  let sv: Uint8Array | undefined;
  try {
    sv = vector == null ? undefined : toBytes(vector, 64 * 1024);
  } catch {
    sv = undefined;
  }
  let update: Uint8Array;
  try {
    update = Y.encodeStateAsUpdate(e.doc, sv);
  } catch {
    update = Y.encodeStateAsUpdate(e.doc);
  }
  return { update, vector: Y.encodeStateVector(e.doc), locked: e.locked };
}

/** Sınırları sunucu tarafında da uygula: fazla dosyaları kaldır, uzun dosyaları kırp. */
function enforce(doc: Y.Doc) {
  const meta = doc.getMap<CodeFileMeta>("meta");
  const ids = [...meta.keys()];
  const fix: (() => void)[] = [];
  if (ids.length > CODE_LIMITS.files) {
    const extra = ids
      .map((id) => ({ id, order: Number(meta.get(id)?.order) || 0 }))
      .sort((a, b) => a.order - b.order)
      .slice(CODE_LIMITS.files);
    fix.push(() => extra.forEach(({ id }) => meta.delete(id)));
  }
  let total = 0;
  for (const id of ids) {
    const m = meta.get(id);
    if (!m || typeof m !== "object" || typeof m.name !== "string") {
      fix.push(() => meta.delete(id));
      continue;
    }
    const t = doc.getText("f:" + id);
    const room = Math.min(CODE_LIMITS.fileChars, Math.max(0, CODE_LIMITS.totalChars - total));
    if (t.length > room) fix.push(() => t.delete(room, t.length - room));
    total += Math.min(t.length, room);
  }
  if (fix.length) doc.transact(() => fix.forEach((f) => f()), SERVER_ORIGIN);
}

/** Bir üyenin değişikliğini uygular. Kilitliyse yalnızca oda sahibi/moderatör yazabilir. */
export async function codeUpdate(roomId: string, raw: unknown, canWrite: (locked: boolean) => boolean) {
  const e = await get(roomId);
  if (!canWrite(e.locked)) throw new CodeError("Kod editörü kilitli: yalnızca oda sahibi ve moderatörler yazabilir.");
  if (e.full) throw new CodeError("Kod belgesi çok büyüdü. Gereksiz dosyaları silip yeniden dene.");
  const update = toBytes(raw, CODE_LIMITS.updateBytes);
  try {
    Y.applyUpdate(e.doc, update, "member");
  } catch {
    throw new CodeError("Değişiklik uygulanamadı.");
  }
  enforce(e.doc);
  return update;
}

export async function codeLocked(roomId: string) {
  return (await get(roomId)).locked;
}

export async function setCodeLock(roomId: string, locked: boolean) {
  const e = await get(roomId);
  e.locked = locked;
  e.dirty = true;
  await save(roomId, e);
}

/** Uzun süre kullanılmayan belgeleri bellekten çıkar (önce kaydedilir) */
setInterval(() => {
  const now = Date.now();
  for (const [roomId, e] of entries) {
    if (now - e.lastUse < IDLE_MS) continue;
    void save(roomId, e).then(() => {
      if (Date.now() - e.lastUse >= IDLE_MS) {
        entries.delete(roomId);
        e.doc.destroy();
      }
    });
  }
}, 60_000).unref();

/** Kapanışta bekleyen değişiklikleri yaz */
export async function flushCode() {
  await Promise.all([...entries].map(([roomId, e]) => save(roomId, e)));
}
