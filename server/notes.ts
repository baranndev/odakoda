import { exec, one, rows } from "./db";
import { getAttachment, toAttachment, type MemberRow } from "./rooms";
import { cleanText, newId } from "./util";
import {
  NOTE_DRAW_W,
  NOTE_LIMITS,
  canModerate,
  type NoteBlock,
  type NoteDrawing,
  type NoteKind,
  type NoteStroke,
} from "../lib/shared/types";

/**
 * Odanın ortak not defteri: sıralı bloklar (metin, resim, çizim).
 * Herkes ekleyip düzenleyebilir; bloğu yalnızca ekleyen kişi ya da oda sahibi/moderatör silebilir.
 * Oda silinince bloklar da (CASCADE) ve resim dosyaları da (oda klasörüyle) silinir.
 */

export class NoteError extends Error {}

interface NoteRow {
  id: string;
  room_id: string;
  position: number;
  kind: NoteKind;
  data: string;
  author_id: string;
  author_name: string;
  updated_name: string;
  updated_at: number;
}

interface NoteData {
  text?: string;
  attachmentId?: string;
  drawing?: NoteDrawing;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Çizimi doğrular: renk, kalınlık, nokta sayısı ve tuval sınırları */
export function sanitizeDrawing(raw: unknown): NoteDrawing {
  const d = raw as Partial<NoteDrawing> | null;
  if (!d || typeof d !== "object" || !Array.isArray(d.strokes)) throw new NoteError("Çizim geçersiz.");
  const h = Math.round(Number(d.h));
  if (!(h >= NOTE_LIMITS.drawH.min && h <= NOTE_LIMITS.drawH.max)) throw new NoteError("Çizim boyutu geçersiz.");
  if (d.strokes.length > NOTE_LIMITS.strokes) throw new NoteError("Çizimde çok fazla çizgi var.");
  let total = 0;
  const strokes: NoteStroke[] = [];
  for (const s of d.strokes as Partial<NoteStroke>[]) {
    if (!s || typeof s.c !== "string" || !HEX.test(s.c) || !Array.isArray(s.p) || s.p.length < 2 || s.p.length % 2) continue;
    const w = Math.min(40, Math.max(1, Number(s.w) || 3));
    const p: number[] = [];
    for (let i = 0; i < s.p.length; i += 2) {
      const x = Number(s.p[i]);
      const y = Number(s.p[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      p.push(Math.round(Math.min(NOTE_DRAW_W, Math.max(0, x)) * 10) / 10, Math.round(Math.min(h, Math.max(0, y)) * 10) / 10);
    }
    total += p.length / 2;
    if (total > NOTE_LIMITS.points) throw new NoteError("Çizim çok büyük. Biraz sadeleştirip tekrar dene.");
    if (p.length >= 2) strokes.push({ c: s.c.toLowerCase(), w, p });
  }
  return { h, strokes };
}

async function toBlock(r: NoteRow): Promise<NoteBlock> {
  let d: NoteData = {};
  try {
    d = JSON.parse(r.data) as NoteData;
  } catch {}
  const att = r.kind === "image" && d.attachmentId ? await getAttachment(d.attachmentId) : undefined;
  return {
    id: r.id,
    kind: r.kind,
    text: d.text ?? "",
    image: att ? toAttachment(att) : null,
    drawing: r.kind === "drawing" ? (d.drawing ?? { h: 500, strokes: [] }) : null,
    position: Number(r.position),
    authorId: r.author_id,
    authorName: r.author_name,
    updatedName: r.updated_name,
    updatedAt: Number(r.updated_at),
  };
}

const getRow = (roomId: string, id: string) =>
  one<NoteRow>("SELECT * FROM note_blocks WHERE room_id = ? AND id = ?", [roomId, String(id)]);

export async function listNotes(roomId: string): Promise<NoteBlock[]> {
  const list = await rows<NoteRow>("SELECT * FROM note_blocks WHERE room_id = ? ORDER BY position, created_at", [roomId]);
  return Promise.all(list.map(toBlock));
}

export async function addNote(
  roomId: string,
  me: MemberRow,
  p: { kind?: unknown; after?: unknown; text?: unknown; attachmentId?: unknown; drawing?: unknown },
): Promise<NoteBlock> {
  const kind = p.kind as NoteKind;
  if (!["text", "image", "drawing"].includes(kind)) throw new NoteError("Geçersiz not türü.");
  const count = await one<{ n: number }>("SELECT COUNT(*) n FROM note_blocks WHERE room_id = ?", [roomId]);
  if (Number(count?.n) >= NOTE_LIMITS.blocks) throw new NoteError(`Not defteri en fazla ${NOTE_LIMITS.blocks} bölüm olabilir.`);

  const data: NoteData = {};
  if (kind === "text") data.text = cleanText(p.text, NOTE_LIMITS.text);
  else data.text = cleanText(p.text, NOTE_LIMITS.caption);
  if (kind === "image") {
    const a = await getAttachment(String(p.attachmentId ?? ""));
    if (!a || a.room_id !== roomId || a.kind !== "image") throw new NoteError("Resim bulunamadı.");
    data.attachmentId = a.id;
    // Dosya artık kullanılıyor: sohbete ikinci kez eklenemez, sahipsiz sayılmaz
    await exec("UPDATE attachments SET used = 1 WHERE id = ?", [a.id]);
  }
  if (kind === "drawing") data.drawing = sanitizeDrawing(p.drawing);

  // Sıra: belirtilen bloğun hemen altı, yoksa en son
  let position: number;
  const after = p.after ? await getRow(roomId, String(p.after)) : undefined;
  if (after) {
    const next = await one<{ position: number }>(
      "SELECT position FROM note_blocks WHERE room_id = ? AND position > ? ORDER BY position LIMIT 1",
      [roomId, after.position],
    );
    position = next ? (Number(after.position) + Number(next.position)) / 2 : Number(after.position) + 1;
  } else {
    const last = await one<{ m: number | null }>("SELECT MAX(position) m FROM note_blocks WHERE room_id = ?", [roomId]);
    position = (last?.m == null ? 0 : Number(last.m)) + 1;
  }

  const now = Date.now();
  const id = newId();
  await exec(
    `INSERT INTO note_blocks (id, room_id, position, kind, data, author_id, author_name, updated_name, updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, roomId, position, kind, JSON.stringify(data), me.id, me.nickname, me.nickname, now, now],
  );
  return toBlock((await getRow(roomId, id))!);
}

export async function updateNote(roomId: string, me: MemberRow, p: { id?: unknown; text?: unknown; drawing?: unknown }) {
  const row = await getRow(roomId, String(p.id ?? ""));
  if (!row) throw new NoteError("Bu not bölümü silinmiş.");
  let data: NoteData = {};
  try {
    data = JSON.parse(row.data) as NoteData;
  } catch {}
  if (p.text !== undefined) data.text = cleanText(p.text, row.kind === "text" ? NOTE_LIMITS.text : NOTE_LIMITS.caption);
  if (p.drawing !== undefined) {
    if (row.kind !== "drawing") throw new NoteError("Bu bölüm çizim değil.");
    data.drawing = sanitizeDrawing(p.drawing);
  }
  await exec("UPDATE note_blocks SET data = ?, updated_name = ?, updated_at = ? WHERE id = ?", [
    JSON.stringify(data),
    me.nickname,
    Date.now(),
    row.id,
  ]);
  return toBlock((await getRow(roomId, row.id))!);
}

export async function deleteNote(roomId: string, me: MemberRow, id: unknown) {
  const row = await getRow(roomId, String(id ?? ""));
  if (!row) return null;
  if (row.author_id !== me.id && !canModerate(me.role))
    throw new NoteError("Bu bölümü yalnızca ekleyen kişi ya da oda sahibi/moderatör silebilir.");
  await exec("DELETE FROM note_blocks WHERE id = ?", [row.id]);
  return row.id;
}

/** Bloğu bir üste ya da bir alta taşır (komşusuyla yer değiştirir). Değişen iki bloğu döndürür. */
export async function moveNote(roomId: string, id: unknown, dir: unknown) {
  const row = await getRow(roomId, String(id ?? ""));
  if (!row) throw new NoteError("Bu not bölümü silinmiş.");
  const up = dir === -1;
  const other = await one<NoteRow>(
    `SELECT * FROM note_blocks WHERE room_id = ? AND position ${up ? "<" : ">"} ? ORDER BY position ${up ? "DESC" : "ASC"} LIMIT 1`,
    [roomId, row.position],
  );
  if (!other) return [];
  await exec("UPDATE note_blocks SET position = ? WHERE id = ?", [other.position, row.id]);
  await exec("UPDATE note_blocks SET position = ? WHERE id = ?", [row.position, other.id]);
  return Promise.all([getRow(roomId, row.id), getRow(roomId, other.id)]).then((r) => Promise.all(r.map((x) => toBlock(x!))));
}
