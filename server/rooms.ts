import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { exec, one, rows } from "./db";
import { config, uploadsDir } from "./config";
import { presence } from "./presence";
import { newId, newRoomId, newToken, sha256 } from "./util";
import {
  POMODORO_FOCUS_MS,
  isRoomCategory,
  type PublicRoom,
  type RoomCategory,
  type Attachment,
  type AttachmentKind,
  type Channel,
  type ChannelType,
  type Member,
  type Message,
  type PomodoroState,
  type Role,
  type RoomBan,
  type RoomInfo,
} from "../lib/shared/types";

// ---------- Satır tipleri ----------

export interface RoomRow {
  id: string;
  name: string;
  created_at: number;
  expires_at: number;
  pomo_phase: "focus" | "break";
  pomo_running: number;
  pomo_ends_at: number | null;
  pomo_remaining_ms: number;
  pomo_cycles: number;
  empty_since: number | null;
  locked: number;
  is_public: number;
  category: string | null;
}

export interface MemberRow {
  id: string;
  room_id: string;
  nickname: string;
  role: Role;
  ip: string;
  kicked: number;
  created_at: number;
}

interface ChannelRow {
  id: string;
  room_id: string;
  name: string;
  type: ChannelType;
  position: number;
}

export interface AttachmentRow {
  id: string;
  room_id: string;
  member_id: string;
  kind: AttachmentKind;
  mime: string;
  filename: string;
  size: number;
  sha256: string;
  storage_path: string;
  used: number;
}

interface MessageRow {
  id: string;
  room_id: string;
  channel_id: string;
  member_id: string;
  nickname: string;
  content: string;
  attachment_id: string | null;
  created_at: number;
  a_id: string | null;
  a_kind: AttachmentKind | null;
  a_mime: string | null;
  a_filename: string | null;
  a_size: number | null;
}

// ---------- Dönüştürücüler ----------

export const toRoomInfo = (r: RoomRow): RoomInfo => ({
  id: r.id,
  name: r.name,
  createdAt: Number(r.created_at),
  expiresAt: Number(r.expires_at),
  locked: !!r.locked,
  isPublic: !!r.is_public,
  category: isRoomCategory(r.category) ? r.category : null,
});

export const toPomodoro = (r: RoomRow): PomodoroState => ({
  phase: r.pomo_phase,
  running: !!r.pomo_running,
  endsAt: r.pomo_ends_at == null ? null : Number(r.pomo_ends_at),
  remainingMs: Number(r.pomo_remaining_ms),
  cycles: Number(r.pomo_cycles),
});

const toChannel = (r: ChannelRow): Channel => ({ id: r.id, name: r.name, type: r.type, position: r.position });

export const fileUrl = (id: string) => `/api/files/${id}`;

export const toAttachment = (a: Pick<AttachmentRow, "id" | "kind" | "mime" | "filename" | "size">): Attachment => ({
  id: a.id,
  kind: a.kind,
  mime: a.mime,
  filename: a.filename,
  size: Number(a.size),
  url: fileUrl(a.id),
});

const toMessage = (r: MessageRow): Message => ({
  id: r.id,
  channelId: r.channel_id,
  memberId: r.member_id,
  nickname: r.nickname,
  content: r.content,
  createdAt: Number(r.created_at),
  attachment: r.a_id
    ? toAttachment({ id: r.a_id, kind: r.a_kind!, mime: r.a_mime!, filename: r.a_filename!, size: r.a_size! })
    : null,
});

// ---------- Odalar ----------

export async function getRoom(id: string) {
  const r = await one<RoomRow>("SELECT * FROM rooms WHERE id = ?", [id]);
  if (!r || Number(r.expires_at) <= Date.now()) return undefined;
  return r;
}

export async function createRoom(
  name: string,
  nickname: string,
  ip: string,
  opts: { isPublic: boolean; category: RoomCategory | null } = { isPublic: false, category: null },
) {
  const now = Date.now();
  const roomId = newRoomId();
  await exec(
    // Kurucu bağlanana kadar oda "boş" sayılır: sekmeyi hiç açmazsa 5 dk sonra silinir.
    `INSERT INTO rooms (id, name, created_at, expires_at, pomo_remaining_ms, empty_since, is_public, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [roomId, name, now, now + config.roomLifetimeMs, POMODORO_FOCUS_MS, now, opts.isPublic ? 1 : 0, opts.isPublic ? opts.category : null],
  );
  publicCache = null;
  await exec(
    `INSERT INTO channels (id, room_id, name, type, position, created_at) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)`,
    [newId(), roomId, "genel", "text", 0, now, newId(), roomId, "Çalışma Salonu", "voice", 1, now],
  );
  const { memberId, token } = await addMember(roomId, nickname, "owner", ip);
  return { roomId, memberId, token };
}

export async function addMember(roomId: string, nickname: string, role: Role, ip: string) {
  const memberId = newId();
  const token = newToken();
  await exec(
    `INSERT INTO members (id, room_id, nickname, role, token_hash, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [memberId, roomId, nickname, role, sha256(token), ip, Date.now()],
  );
  return { memberId, token };
}

export async function isBanned(roomId: string, ip: string) {
  return !!(await one("SELECT 1 FROM room_bans WHERE room_id = ? AND ip = ?", [roomId, ip]));
}

export async function nicknameTaken(roomId: string, nickname: string) {
  return !!(await one(
    "SELECT 1 FROM members WHERE room_id = ? AND kicked = 0 AND LOWER(nickname) = LOWER(?)",
    [roomId, nickname],
  ));
}

export async function memberByToken(token: string) {
  return one<MemberRow>("SELECT * FROM members WHERE token_hash = ?", [sha256(token)]);
}

export async function getMember(id: string) {
  return one<MemberRow>("SELECT * FROM members WHERE id = ?", [id]);
}

export async function listMembers(roomId: string): Promise<Member[]> {
  const online = presence.onlineIds(roomId);
  const list = await rows<MemberRow>(
    "SELECT * FROM members WHERE room_id = ? AND kicked = 0 ORDER BY created_at ASC",
    [roomId],
  );
  return list.map((m) => ({ id: m.id, nickname: m.nickname, role: m.role, online: online.has(m.id) }));
}

export async function setRole(memberId: string, role: Role) {
  await exec("UPDATE members SET role = ? WHERE id = ?", [role, memberId]);
}

/**
 * Üyeyi odadan çıkarır. ban=true ise IP adresi bu odaya yasaklanır (yasak kaldırılana ya da oda silinene
 * kadar geri giremez); değilse link ile yeniden katılabilir.
 */
export async function kickMember(m: MemberRow, ban: boolean) {
  await exec("UPDATE members SET kicked = 1 WHERE id = ?", [m.id]);
  if (ban)
    await exec(
      `INSERT INTO room_bans (room_id, ip, nickname, banned_at) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE nickname = VALUES(nickname), banned_at = VALUES(banned_at)`,
      [m.room_id, m.ip, m.nickname, Date.now()],
    );
}

// Yasak listesinde IP gösterilmez: her yasak, sunucu her açıldığında değişen gizli bir tuzla üretilmiş
// bir kimlikle anılır (moderatörler kimlikten IP'yi geri çıkaramaz).
const BAN_SALT = crypto.randomBytes(16).toString("hex");
const banKey = (roomId: string, ip: string) => sha256(`${BAN_SALT}:${roomId}:${ip}`).slice(0, 24);

type BanRow = { ip: string; nickname: string | null; banned_at: number | null; old_nick: string | null };

async function banRows(roomId: string) {
  return rows<BanRow>(
    `SELECT b.ip, b.nickname, b.banned_at,
       (SELECT m.nickname FROM members m WHERE m.room_id = b.room_id AND m.ip = b.ip AND m.kicked = 1
         ORDER BY m.created_at DESC LIMIT 1) AS old_nick
     FROM room_bans b WHERE b.room_id = ? ORDER BY b.banned_at DESC`,
    [roomId],
  );
}

/** Odanın yasaklıları (en yeni önce). Eski kayıtlarda takma ad, çıkarılan üyeden bulunur. */
export async function listBans(roomId: string): Promise<RoomBan[]> {
  return (await banRows(roomId)).map((b) => ({
    id: banKey(roomId, b.ip),
    nickname: b.nickname ?? b.old_nick ?? "Bilinmeyen kişi",
    bannedAt: b.banned_at ? Number(b.banned_at) : null,
  }));
}

/** Yasağı kaldırır; kaldırılan kişinin takma adını döner (bulunamazsa null). */
export async function unban(roomId: string, id: string) {
  const row = (await banRows(roomId)).find((b) => banKey(roomId, b.ip) === id);
  if (!row) return null;
  await exec("DELETE FROM room_bans WHERE room_id = ? AND ip = ?", [roomId, row.ip]);
  return row.nickname ?? row.old_nick ?? "Bilinmeyen kişi";
}

export async function removeMember(memberId: string) {
  await exec("DELETE FROM members WHERE id = ?", [memberId]);
}

// ---------- Kanallar ----------

export async function listChannels(roomId: string) {
  const list = await rows<ChannelRow>("SELECT * FROM channels WHERE room_id = ? ORDER BY position ASC", [roomId]);
  return list.map(toChannel);
}

export async function getChannel(roomId: string, channelId: string) {
  const r = await one<ChannelRow>("SELECT * FROM channels WHERE id = ? AND room_id = ?", [channelId, roomId]);
  return r ? toChannel(r) : undefined;
}

export async function createChannel(roomId: string, name: string, type: ChannelType) {
  const max = await one<{ p: number | null }>("SELECT MAX(position) AS p FROM channels WHERE room_id = ?", [roomId]);
  const ch: Channel = { id: newId(), name, type, position: (max?.p ?? -1) + 1 };
  await exec(
    "INSERT INTO channels (id, room_id, name, type, position, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [ch.id, roomId, ch.name, ch.type, ch.position, Date.now()],
  );
  return ch;
}

export async function countChannels(roomId: string, type?: ChannelType) {
  const r = await one<{ c: number }>(
    `SELECT COUNT(*) AS c FROM channels WHERE room_id = ?${type ? " AND type = ?" : ""}`,
    type ? [roomId, type] : [roomId],
  );
  return Number(r?.c ?? 0);
}

export async function deleteChannel(roomId: string, channelId: string) {
  const atts = await rows<AttachmentRow>(
    `SELECT a.* FROM attachments a JOIN messages m ON m.attachment_id = a.id WHERE m.channel_id = ? AND m.room_id = ?`,
    [channelId, roomId],
  );
  await exec("DELETE FROM channels WHERE id = ? AND room_id = ?", [channelId, roomId]);
  for (const a of atts) await deleteAttachment(a);
}

// ---------- Mesajlar ----------

const MESSAGE_SELECT = `
  SELECT m.*, a.id AS a_id, a.kind AS a_kind, a.mime AS a_mime, a.filename AS a_filename, a.size AS a_size
  FROM messages m LEFT JOIN attachments a ON a.id = m.attachment_id`;

export async function listMessages(channelId: string, limit = 150) {
  const list = await rows<MessageRow>(
    `${MESSAGE_SELECT} WHERE m.channel_id = ? ORDER BY m.created_at DESC LIMIT ?`,
    [channelId, limit],
  );
  return list.reverse().map(toMessage);
}

export async function getMessage(roomId: string, messageId: string) {
  const r = await one<MessageRow>(`${MESSAGE_SELECT} WHERE m.id = ? AND m.room_id = ?`, [messageId, roomId]);
  return r ? toMessage(r) : undefined;
}

export async function insertMessage(
  roomId: string,
  channelId: string,
  member: MemberRow,
  content: string,
  attachment: AttachmentRow | null,
) {
  const msg: Message = {
    id: newId(),
    channelId,
    memberId: member.id,
    nickname: member.nickname,
    content,
    createdAt: Date.now(),
    attachment: attachment ? toAttachment(attachment) : null,
  };
  await exec(
    `INSERT INTO messages (id, room_id, channel_id, member_id, nickname, content, attachment_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [msg.id, roomId, channelId, member.id, member.nickname, content, attachment?.id ?? null, msg.createdAt],
  );
  if (attachment) await exec("UPDATE attachments SET used = 1 WHERE id = ?", [attachment.id]);
  return msg;
}

export async function deleteMessage(roomId: string, messageId: string) {
  const r = await one<{ attachment_id: string | null }>(
    "SELECT attachment_id FROM messages WHERE id = ? AND room_id = ?",
    [messageId, roomId],
  );
  await exec("DELETE FROM messages WHERE id = ? AND room_id = ?", [messageId, roomId]);
  if (r?.attachment_id) {
    const a = await getAttachment(r.attachment_id);
    if (a) await deleteAttachment(a);
  }
}

// ---------- Dosyalar ----------

export function roomUploadDir(roomId: string) {
  return path.join(uploadsDir, roomId);
}

export async function getAttachment(id: string) {
  return one<AttachmentRow>("SELECT * FROM attachments WHERE id = ?", [id]);
}

export async function insertAttachment(a: AttachmentRow) {
  await exec(
    `INSERT INTO attachments (id, room_id, member_id, kind, mime, filename, size, sha256, storage_path, used, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    [a.id, a.room_id, a.member_id, a.kind, a.mime, a.filename, a.size, a.sha256, a.storage_path, Date.now()],
  );
}

async function deleteAttachment(a: AttachmentRow) {
  await exec("DELETE FROM attachments WHERE id = ?", [a.id]);
  await fs.rm(a.storage_path, { force: true }).catch(() => {});
}

// ---------- Pomodoro ----------

export async function savePomodoro(roomId: string, p: PomodoroState) {
  await exec(
    `UPDATE rooms SET pomo_phase = ?, pomo_running = ?, pomo_ends_at = ?, pomo_remaining_ms = ?, pomo_cycles = ? WHERE id = ?`,
    [p.phase, p.running ? 1 : 0, p.endsAt, Math.max(0, Math.round(p.remainingMs)), p.cycles, roomId],
  );
}

// ---------- Kilit ve doluluk ----------

export async function setLocked(roomId: string, locked: boolean) {
  await exec("UPDATE rooms SET locked = ? WHERE id = ?", [locked ? 1 : 0, roomId]);
}

/** Odada son kişi de ayrıldı: 5 dakikalık bekleme başlar. */
export async function markEmpty(roomId: string) {
  await exec("UPDATE rooms SET empty_since = ? WHERE id = ? AND empty_since IS NULL", [Date.now(), roomId]);
}

/** Biri bağlandı: bekleme iptal. */
export async function markOccupied(roomId: string) {
  await exec("UPDATE rooms SET empty_since = NULL WHERE id = ?", [roomId]);
}

/** Sunucu yeni açıldığında kimse bağlı değildir; istemciler yeniden bağlandıkça bu temizlenir. */
export async function markAllEmpty() {
  await exec("UPDATE rooms SET empty_since = ? WHERE empty_since IS NULL", [Date.now()]);
}

// ---------- Silme ----------

export type ExpireReason = "time" | "empty";

export async function listExpiredRooms(emptyGraceMs: number, now = Date.now()) {
  const list = await rows<{ id: string; expires_at: number; empty_since: number | null }>(
    "SELECT id, expires_at, empty_since FROM rooms WHERE expires_at <= ? OR (empty_since IS NOT NULL AND empty_since <= ?)",
    [now, now - emptyGraceMs],
  );
  return list.map((r) => ({ id: r.id, reason: (Number(r.expires_at) <= now ? "time" : "empty") as ExpireReason }));
}

/** Odayı ve ona bağlı tüm geçici verileri (üyeler, kanallar, mesajlar, dosyalar) siler. */
export async function purgeRoom(roomId: string) {
  await exec("DELETE FROM rooms WHERE id = ?", [roomId]);
  await fs.rm(roomUploadDir(roomId), { recursive: true, force: true }).catch(() => {});
  presence.dropRoom(roomId);
}

/** Sunucu kapalıyken süresi dolmuş odalardan kalan sahipsiz klasörleri temizler. */
export async function sweepOrphanUploads() {
  const dirs = await fs.readdir(uploadsDir).catch(() => [] as string[]);
  if (!dirs.length) return;
  const alive = new Set((await rows<{ id: string }>("SELECT id FROM rooms")).map((r) => r.id));
  for (const d of dirs) {
    if (!alive.has(d)) await fs.rm(path.join(uploadsDir, d), { recursive: true, force: true }).catch(() => {});
  }
}

// ---------- Herkese açık odalar ----------

/** Listede gösterilmeyecek kadar az süresi kalan odalar (ms) */
const PUBLIC_MIN_LEFT_MS = 3 * 60 * 1000;
let publicCache: { at: number; rooms: PublicRoom[] } | null = null;

/**
 * Herkese açık, kilitsiz, içinde en az bir kişi olan ve süresi bitmek üzere olmayan odalar.
 * Liste 5 sn bellekte tutulur: kaç kişi bakarsa baksın veritabanına en fazla 5 sn'de bir sorgu gider.
 */
export async function listPublicRooms(): Promise<PublicRoom[]> {
  const now = Date.now();
  if (publicCache && now - publicCache.at < 5000) return publicCache.rooms;
  const list = await rows<Pick<RoomRow, "id" | "name" | "category" | "expires_at" | "pomo_phase" | "pomo_running">>(
    `SELECT id, name, category, expires_at, pomo_phase, pomo_running FROM rooms
      WHERE is_public = 1 AND locked = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 500`,
    [now + PUBLIC_MIN_LEFT_MS],
  );
  const rooms: PublicRoom[] = list
    .map((r) => ({
      id: r.id,
      name: r.name,
      category: isRoomCategory(r.category) ? r.category : ("diger" as const),
      online: presence.count(r.id),
      maxMembers: config.roomMaxMembers,
      expiresAt: Number(r.expires_at),
      phase: r.pomo_phase,
      running: !!r.pomo_running,
    }))
    .filter((r) => r.online > 0)
    // Önce dolmamış odalar, sonra kalabalık olanlar
    .sort((a, b) => Number(a.online >= a.maxMembers) - Number(b.online >= b.maxMembers) || b.online - a.online);
  publicCache = { at: now, rooms };
  return rooms;
}

/** Açık odayı bildirmek için oda sahibinin bilgisi */
export async function roomOwner(roomId: string) {
  return one<MemberRow>("SELECT * FROM members WHERE room_id = ? AND role = 'owner' ORDER BY created_at LIMIT 1", [roomId]);
}
