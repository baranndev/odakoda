import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { customAlphabet } from "nanoid";
import { reportsDir, sharesDir } from "./config";
import { exec, one, rows } from "./db";
import { logActivity } from "./logs";
import { getRoom, memberByToken } from "./rooms";
import { RateLimiter, cleanLine, newId, newToken, clientIp, sha256 } from "./util";
import { LIMITS, SHARE_LIMITS, type NoteShare, type SharedPdfInfo } from "../lib/shared/types";

/**
 * Not defterinden paylaşılan PDF'ler.
 * Akış: önce link alınır (QR koda yazılabilsin diye), sonra tarayıcıda üretilen PDF bu linke yüklenir.
 * PDF odadan bağımsızdır: oda kapansa da linkte 7 gün kalır, sonra dosyasıyla birlikte silinir.
 * Silme anahtarı yalnızca oluşturanın tarayıcısında durur (sunucuda özeti), oda kapandıktan sonra da silebilsin diye.
 */

const shareId = customAlphabet("23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ", 10);
const DAY = 24 * 60 * 60 * 1000;
/** Link alınıp PDF'i yüklenmeyen kayıtlar bu süreden sonra silinir */
const PENDING_TTL = 30 * 60 * 1000;

const createLimiter = new RateLimiter(5, 10 * 60 * 1000);
const reportLimiter = new RateLimiter(5, 10 * 60 * 1000);
setInterval(() => [createLimiter, reportLimiter].forEach((l) => l.sweep()), 5 * 60 * 1000).unref();

interface ShareRow {
  id: string;
  room_id: string;
  room_name: string;
  member_id: string;
  nickname: string;
  creator_ip: string;
  key_hash: string;
  ready: number;
  size: number;
  sha256: string | null;
  created_at: number;
  expires_at: number;
}

const filePath = (id: string) => path.join(sharesDir, `${id}.pdf`);
const validId = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9]{10}$/.test(v) ? v : null);
const fail = (res: Response, status: number, error: string) => res.status(status).json({ ok: false, error });
const ah =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);
const clientInfo = (req: Request) => ({
  ip: clientIp(req.socket.remoteAddress, req.headers),
  port: req.socket.remotePort ?? null,
  userAgent: req.get("user-agent") ?? null,
});

/** Yayındaki (yüklenmiş ve süresi dolmamış) paylaşım */
async function liveShare(id: string | null) {
  if (!id) return undefined;
  const row = await one<ShareRow>("SELECT * FROM note_shares WHERE id = ?", [id]);
  if (!row || !row.ready || Number(row.expires_at) <= Date.now()) return undefined;
  return row;
}

export async function deleteShare(id: string) {
  await exec("DELETE FROM note_shares WHERE id = ?", [id]);
  await fsp.rm(filePath(id), { force: true }).catch(() => {});
}

/** Süresi dolanları ve yarım kalanları siler; tabloda karşılığı olmayan dosyaları temizler. */
export async function sweepShares() {
  const now = Date.now();
  const dead = await rows<{ id: string }>("SELECT id FROM note_shares WHERE expires_at <= ? OR (ready = 0 AND created_at < ?)", [
    now,
    now - PENDING_TTL,
  ]);
  for (const r of dead) await deleteShare(r.id);
  const files = await fsp.readdir(sharesDir).catch(() => [] as string[]);
  if (!files.length) return;
  const alive = new Set((await rows<{ id: string }>("SELECT id FROM note_shares")).map((r) => r.id));
  for (const f of files) if (!alive.has(path.basename(f, ".pdf"))) await fsp.rm(path.join(sharesDir, f), { force: true }).catch(() => {});
}

export function startShareSweeper() {
  void sweepShares().catch((e) => console.error("[shares]", e));
  setInterval(() => void sweepShares().catch((e) => console.error("[shares]", e)), 15 * 60 * 1000).unref();
}

export function sharesRouter() {
  const r = express.Router();

  // 1) Link al: odadaki bir üye, PDF'i üretmeden önce
  r.post(
    "/rooms/:id/shares",
    express.json({ limit: "4kb" }),
    ah(async (req, res) => {
      const token = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      const member = token ? await memberByToken(token) : undefined;
      const room = await getRoom(String(req.params.id).toLowerCase());
      if (!room || !member || member.room_id !== room.id || member.kicked) return fail(res, 401, "Yetkisiz.");
      const info = clientInfo(req);
      if (!createLimiter.allow(member.id)) return fail(res, 429, "Çok sık link oluşturuyorsun. Biraz bekle.");
      const active = await one<{ n: number }>("SELECT COUNT(*) n FROM note_shares WHERE room_id = ? AND expires_at > ?", [
        room.id,
        Date.now(),
      ]);
      if (Number(active?.n ?? 0) >= SHARE_LIMITS.perRoom)
        return fail(res, 429, `Bu oda için en fazla ${SHARE_LIMITS.perRoom} paylaşım linki oluşturulabilir.`);

      const id = shareId();
      const key = newToken();
      const now = Date.now();
      const expiresAt = now + SHARE_LIMITS.days * DAY;
      await exec(
        `INSERT INTO note_shares (id, room_id, room_name, member_id, nickname, creator_ip, key_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, room.id, room.name, member.id, member.nickname, info.ip, sha256(key), now, expiresAt],
      );
      const data: NoteShare = { id, key, path: `/n/${id}`, expiresAt };
      res.json({ ok: true, data });
    }),
  );

  // 2) PDF'i yükle (yalnızca link sahibi, bir kez)
  r.put(
    "/shares/:id/file",
    express.raw({ type: "application/pdf", limit: `${SHARE_LIMITS.maxMb}mb` }),
    ah(async (req, res) => {
      const id = validId(req.params.id);
      const row = id ? await one<ShareRow>("SELECT * FROM note_shares WHERE id = ?", [id]) : undefined;
      const key = req.get("x-share-key") ?? "";
      if (!row || !key || sha256(key) !== row.key_hash) return fail(res, 401, "Yetkisiz.");
      if (row.ready) return fail(res, 409, "Bu link için PDF zaten yüklendi.");
      if (Date.now() - Number(row.created_at) > PENDING_TTL) return fail(res, 410, "Linkin süresi doldu, yeniden oluştur.");
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.subarray(0, 5).toString("latin1") !== "%PDF-")
        return fail(res, 415, "Geçerli bir PDF değil.");

      await fsp.mkdir(sharesDir, { recursive: true });
      await fsp.writeFile(filePath(row.id), buf);
      const hash = sha256(buf);
      await exec("UPDATE note_shares SET ready = 1, size = ?, sha256 = ? WHERE id = ?", [buf.length, hash, row.id]);
      await logActivity({
        event: "share_create",
        ...clientInfo(req),
        roomId: row.room_id,
        memberId: row.member_id,
        nickname: row.nickname,
        refId: row.id,
        sha256: hash,
        detail: `${buf.length}B`,
      });
      res.json({ ok: true, data: null });
    }),
  );

  // Paylaşım bilgisi (görüntüleme sayfası için)
  r.get(
    "/shares/:id",
    ah(async (req, res) => {
      const row = await liveShare(validId(req.params.id));
      if (!row) return fail(res, 404, "Bu PDF bulunamadı ya da süresi doldu.");
      const data: SharedPdfInfo = {
        id: row.id,
        roomName: row.room_name,
        size: Number(row.size),
        createdAt: Number(row.created_at),
        expiresAt: Number(row.expires_at),
      };
      res.setHeader("Cache-Control", "no-store");
      res.json({ ok: true, data });
    }),
  );

  // PDF dosyası
  r.get(
    "/shares/:id/pdf",
    ah(async (req, res) => {
      const row = await liveShare(validId(req.params.id));
      const stat = row ? await fsp.stat(filePath(row.id)).catch(() => null) : null;
      if (!row || !stat) return fail(res, 404, "Bu PDF bulunamadı ya da süresi doldu.");
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Length", stat.size);
      // Önbelleğe alınmaz: silinen ya da yönetimce kaldırılan PDF hemen erişilemez olsun
      res.setHeader("Cache-Control", "private, no-store");
      // Yalnızca kendi görüntüleme sayfamızda gömülebilir
      res.setHeader("X-Frame-Options", "SAMEORIGIN");
      res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
      res.setHeader(
        "Content-Disposition",
        `${req.query.download ? "attachment" : "inline"}; filename="odakoda-notlar-${row.id}.pdf"`,
      );
      fs.createReadStream(filePath(row.id)).pipe(res);
    }),
  );

  // Oluşturan siler (oda kapandıktan sonra da: anahtar tarayıcısında)
  r.delete(
    "/shares/:id",
    ah(async (req, res) => {
      const id = validId(req.params.id);
      const row = id ? await one<ShareRow>("SELECT * FROM note_shares WHERE id = ?", [id]) : undefined;
      const key = req.get("x-share-key") ?? "";
      if (!row || !key || sha256(key) !== row.key_hash) return fail(res, 404, "Bu PDF bulunamadı ya da silme yetkin yok.");
      await deleteShare(row.id);
      await logActivity({ event: "share_delete", ...clientInfo(req), roomId: row.room_id, refId: row.id });
      res.json({ ok: true, data: null });
    }),
  );

  // Uygunsuz PDF bildir (kanıt olarak PDF'in bir kopyası bildirimle saklanır)
  r.post(
    "/shares/:id/report",
    express.json({ limit: "4kb" }),
    ah(async (req, res) => {
      const info = clientInfo(req);
      if (!reportLimiter.allow(info.ip)) return fail(res, 429, "Çok fazla bildirim gönderdin. Biraz bekleyip tekrar dene.");
      const row = await liveShare(validId(req.params.id));
      if (!row) return fail(res, 404, "Bu PDF bulunamadı ya da süresi doldu.");
      const why = cleanLine(req.body?.reason, LIMITS.reportReason) || "Belirtilmedi";
      const reporterKey = "ip:" + sha256(info.ip).slice(0, 21);
      const refId = "pdf:" + row.id;
      if (await one("SELECT 1 FROM reports WHERE message_id = ? AND reporter_member_id = ?", [refId, reporterKey]))
        return fail(res, 409, "Bu PDF'i zaten bildirdin.");
      const reportId = newId();
      let evidence: string | null = null;
      try {
        await fsp.mkdir(reportsDir, { recursive: true });
        evidence = path.join(reportsDir, `${reportId}.pdf`);
        await fsp.copyFile(filePath(row.id), evidence);
      } catch {
        evidence = null;
      }
      await exec(
        `INSERT INTO reports (id, created_at, room_id, room_name, message_id, reason,
          reporter_member_id, reporter_nickname, reporter_ip,
          reported_member_id, reported_nickname, reported_ip,
          message_content, message_created_at, attachment_sha256, attachment_mime, attachment_path)
         VALUES (?, UTC_TIMESTAMP(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          reportId, row.room_id, row.room_name, refId, why,
          reporterKey, "Ziyaretçi (paylaşılan PDF)", info.ip,
          row.member_id, row.nickname, row.creator_ip,
          `[Paylaşılan PDF bildirimi] /n/${row.id} · Oda: ${row.room_name}`, Number(row.created_at),
          row.sha256, evidence ? "application/pdf" : null, evidence,
        ],
      );
      await logActivity({ event: "report", ...info, roomId: row.room_id, refId, detail: why });
      res.json({ ok: true, data: null });
    }),
  );

  r.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err.type === "entity.too.large") return fail(res, 413, `PDF en fazla ${SHARE_LIMITS.maxMb} MB olabilir.`);
    if (err.status && err.status < 500) return fail(res, err.status, err.message);
    console.error("[shares]", err);
    if (res.headersSent) return next(err);
    fail(res, 500, "Sunucuda bir hata oluştu.");
  });

  return r;
}

/** Yönetim paneli için: bildirimdeki paylaşım hâlâ yayında mı */
export async function shareAlive(refId: string) {
  return refId.startsWith("pdf:") ? !!(await liveShare(validId(refId.slice(4)))) : false;
}
