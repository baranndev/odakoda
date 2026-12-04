import { exec, one, rows } from "./db";
import {
  BOARD_COLORS,
  BOARD_H,
  BOARD_HIGHLIGHTS,
  BOARD_MAX_ITEMS_PER_PAGE,
  BOARD_MAX_PAGES,
  BOARD_TEXT_MAX,
  BOARD_W,
  DOC_MAX_H,
  DOC_MAX_PAGES,
  type BoardItem,
  type BoardKind,
  type BoardState,
} from "../lib/shared/types";

/**
 * Beyaz tahta. Her öğe (çizgi, şekil, yazı) ayrı bir satırdır; oda silinince CASCADE ile silinir.
 * Tahta içerikleri activity_logs'a YAZILMAZ (mesaj içeriği gibi).
 */

const KINDS: BoardKind[] = ["pen", "highlighter", "line", "arrow", "rect", "ellipse", "text"];
const SHAPES: BoardKind[] = ["line", "arrow", "rect", "ellipse"];
const ID_RE = /^[A-Za-z0-9_-]{8,24}$/;
const MAX_STROKE_NUMBERS = 6000;

export class BoardError extends Error {}

const clampX = (v: number) => Math.round(Math.min(BOARD_W + 200, Math.max(-200, v)) * 10) / 10;
const clampY = (v: number, maxH: number) => Math.round(Math.min(maxH + 200, Math.max(-200, v)) * 10) / 10;

/**
 * İstemciden gelen öğeyi doğrular ve temizler. `partial` taslaklar (çizim sürerken) içindir:
 * nokta sayısı az olabilir.
 */
export function sanitizeItem(
  raw: unknown,
  memberId: string,
  pages: number,
  partial = false,
  /** Sahnede açık belgenin kimliği: belge üzerine çizim yalnızca açık belgeye yapılabilir */
  openDoc: string | null = null,
): BoardItem {
  if (!raw || typeof raw !== "object") throw new BoardError("Geçersiz öğe.");
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? "");
  if (!ID_RE.test(id)) throw new BoardError("Geçersiz öğe kimliği.");
  const kind = r.kind as BoardKind;
  if (!KINDS.includes(kind)) throw new BoardError("Geçersiz araç.");
  const doc = r.doc ? String(r.doc) : "";
  if (doc && doc !== openDoc) throw new BoardError("Bu belge artık sahnede değil.");
  const page = Number(r.page);
  const maxPage = doc ? DOC_MAX_PAGES : pages;
  if (!Number.isInteger(page) || page < 0 || page >= maxPage) throw new BoardError("Geçersiz sayfa.");
  const maxH = doc ? DOC_MAX_H : BOARD_H;

  const palette: readonly string[] = kind === "highlighter" ? BOARD_HIGHLIGHTS : BOARD_COLORS;
  const color = String(r.color ?? "");
  if (!palette.includes(color)) throw new BoardError("Geçersiz renk.");
  const size = Number(r.size);
  if (!Number.isFinite(size) || size < 1 || size > 96) throw new BoardError("Geçersiz kalınlık.");

  if (!Array.isArray(r.points)) throw new BoardError("Geçersiz koordinat.");
  const nums = r.points.slice(0, MAX_STROKE_NUMBERS).map(Number);
  if (nums.some((n) => !Number.isFinite(n))) throw new BoardError("Geçersiz koordinat.");
  const points = nums.map((n, i) => (i % 2 === 0 ? clampX(n) : clampY(n, maxH)));
  if (points.length % 2) points.pop();

  if (kind === "pen" || kind === "highlighter") {
    if (points.length < (partial ? 2 : 2)) throw new BoardError("Çizgi çok kısa.");
  } else if (SHAPES.includes(kind)) {
    if (points.length !== 4) throw new BoardError("Geçersiz şekil.");
  } else if (points.length !== 2) throw new BoardError("Geçersiz yazı konumu.");

  const item: BoardItem = { id, page, memberId, kind, color, size: Math.round(size * 10) / 10, points };
  if (doc) item.doc = doc;
  if (kind === "text") {
    const text = String(r.text ?? "")
      .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
      .slice(0, BOARD_TEXT_MAX);
    if (!partial && !text.trim()) throw new BoardError("Boş yazı eklenemez.");
    item.text = text;
  }
  return item;
}

type BoardRow = { data: string; member_id: string };

export async function getBoard(roomId: string): Promise<BoardState> {
  const room = await one<{ board_pages: number; board_locked: number }>(
    "SELECT board_pages, board_locked FROM rooms WHERE id = ?",
    [roomId],
  );
  const list = await rows<BoardRow>("SELECT data, member_id FROM board_items WHERE room_id = ? ORDER BY seq", [roomId]);
  return {
    pages: room?.board_pages ?? 1,
    locked: !!room?.board_locked,
    items: list.map((r) => JSON.parse(r.data) as BoardItem),
  };
}

export async function boardMeta(roomId: string) {
  const r = await one<{ board_pages: number; board_locked: number }>("SELECT board_pages, board_locked FROM rooms WHERE id = ?", [roomId]);
  return { pages: r?.board_pages ?? 1, locked: !!r?.board_locked };
}

export async function addItem(roomId: string, item: BoardItem) {
  const c = await one<{ n: number }>("SELECT COUNT(*) n FROM board_items WHERE room_id = ? AND doc = ? AND page = ?", [
    roomId,
    item.doc ?? "",
    item.page,
  ]);
  if ((c?.n ?? 0) >= BOARD_MAX_ITEMS_PER_PAGE) throw new BoardError("Bu sayfa doldu. Yeni bir sayfa aç.");
  try {
    await exec("INSERT INTO board_items (id, room_id, doc, page, member_id, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [
      item.id,
      roomId,
      item.doc ?? "",
      item.page,
      item.memberId,
      JSON.stringify(item),
      Date.now(),
    ]);
  } catch (err) {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") throw new BoardError("Bu öğe zaten var.");
    throw err;
  }
}

export async function deleteItems(roomId: string, ids: string[]) {
  const clean = ids.filter((i) => ID_RE.test(i)).slice(0, 500);
  if (!clean.length) return [];
  const found = await rows<{ id: string }>("SELECT id FROM board_items WHERE room_id = ? AND id IN (?)", [roomId, clean]);
  if (!found.length) return [];
  const list = found.map((f) => f.id);
  await exec("DELETE FROM board_items WHERE room_id = ? AND id IN (?)", [roomId, list]);
  return list;
}

export async function clearPage(roomId: string, page: number, doc = "") {
  await exec("DELETE FROM board_items WHERE room_id = ? AND doc = ? AND page = ?", [roomId, doc, page]);
}

// ---------- Sahnedeki belge ----------

type DocRow = { doc_attachment_id: string | null; doc_page: number; doc_presenter: string | null; filename: string | null };

export async function getDoc(roomId: string) {
  const r = await one<DocRow>(
    `SELECT r.doc_attachment_id, r.doc_page, r.doc_presenter, a.filename
       FROM rooms r LEFT JOIN attachments a ON a.id = r.doc_attachment_id
      WHERE r.id = ?`,
    [roomId],
  );
  if (!r?.doc_attachment_id || !r.filename) return null;
  return {
    attachmentId: r.doc_attachment_id,
    filename: r.filename,
    url: `/api/files/${r.doc_attachment_id}`,
    page: r.doc_page,
    presenterId: r.doc_presenter ?? "",
  };
}

export async function setDoc(roomId: string, attachmentId: string | null, presenterId: string | null) {
  await exec("UPDATE rooms SET doc_attachment_id = ?, doc_page = 0, doc_presenter = ? WHERE id = ?", [attachmentId, presenterId, roomId]);
}

export async function setDocPage(roomId: string, page: number) {
  await exec("UPDATE rooms SET doc_page = ? WHERE id = ?", [page, roomId]);
}

export async function addPage(roomId: string) {
  const { pages } = await boardMeta(roomId);
  if (pages >= BOARD_MAX_PAGES) throw new BoardError(`En fazla ${BOARD_MAX_PAGES} sayfa açılabilir.`);
  await exec("UPDATE rooms SET board_pages = board_pages + 1 WHERE id = ?", [roomId]);
  return pages + 1;
}

export async function setBoardLocked(roomId: string, locked: boolean) {
  await exec("UPDATE rooms SET board_locked = ? WHERE id = ?", [locked ? 1 : 0, roomId]);
}
