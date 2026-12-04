import crypto from "node:crypto";
import fs from "node:fs";
import express, { type NextFunction, type Request, type Response } from "express";
import { config } from "./config";
import { exec, one, rows } from "./db";
import { STAT_RANGES, ADMIN_EXTEND_MINUTES, ADMIN_NOTICE_MAX, type AdminRoomDetail, type FeedbackItem, type FeedbackKind, type Role } from "../lib/shared/types";
import { voice } from "./voice";
import { usageStats } from "./stats";
import { serverHealth, trafficLevel } from "./health";
import { logActivity } from "./logs";
import { presence } from "./presence";
import { activeBan, addBan, banKey, listActiveBans, revokeBan } from "./bans";
import { RateLimiter, clientIp, normalizeIp, sha256 } from "./util";
import { normalizeBackupCode, verifyTotp } from "./totp";
import { getMaintenance, startMaintenance, stopMaintenance } from "./maintenance";
import { deleteShare, shareAlive } from "./shares";
import { publicSwitchAdmin, setPublicRooms } from "./publicSwitch";
import { PassError, adminListPasses, adminPassStats, adminPassUses, adminReissuePass, adminRevokePass } from "./pass";

/**
 * Yönetici paneli (/admin). Tek yönetici hesabı .env'den gelir; kayıt formu yoktur.
 *  - Şifre yalnızca scrypt özeti olarak tutulur (npm run admin:sifre).
 *  - Oturum: httpOnly + SameSite=Strict çerez; veritabanında yalnızca SHA-256 özeti.
 *  - Değiştiren istekler özel bir başlık ve aynı kaynak (Origin) ister (CSRF'e karşı).
 *  - Giriş denemeleri sınırlıdır ve her giriş/çıkış/işlem loglanır.
 */

const COOKIE = "odakoda_admin";

/** Sunucu tarafı oda işlemleri: socket.ts bağlanınca doldurur. */
export const adminOps = {
  closeRoom: async (_roomId: string, _reason: string) => false as boolean,
  notice: (_roomId: string, _text: string) => 0 as number,
  liveCounts: () => ({ sockets: 0, voice: 0 }),
  kickMember: async (_roomId: string, _memberId: string, _ban: boolean) => null as null | { nickname: string; ip: string },
  extendRoom: async (_roomId: string, _minutes: number) => null as null | number,
  kickBanKey: (_key: string, _message: string) => 0 as number,
  deleteMessage: async (_roomId: string, _messageId: string) => false as boolean,
};

// ---------- Şifre ----------

/** Biçim: scrypt$N$r$p$tuz(base64)$özet(base64) */
export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16);
  const N = 16384, r = 8, p = 1;
  const key = crypto.scryptSync(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

function verifyPassword(password: string, stored: string) {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, "base64");
  const got = crypto.scryptSync(password, Buffer.from(salt, "base64"), expected.length, { N: +N, r: +r, p: +p });
  return crypto.timingSafeEqual(got, expected);
}

const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---------- Oturum ----------

function readCookie(req: Request | string | undefined, name: string) {
  const raw = (typeof req === "object" ? req.headers.cookie : req) ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

function setSessionCookie(res: Response, value: string, maxAgeSec: number) {
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${config.dev ? "" : "; Secure"}`,
  );
}

async function sessionOf(req: Request | string | undefined) {
  const token = readCookie(req, COOKIE);
  if (!token || token.length < 30) return null;
  const s = await one<{ expires_at: number }>("SELECT expires_at FROM admin_sessions WHERE token_hash = ?", [sha256(token)]);
  if (!s || s.expires_at < Date.now()) return null;
  return { tokenHash: sha256(token) };
}

const info = (req: Request) => ({
  ip: clientIp(req.socket.remoteAddress, req.headers),
  port: req.socket.remotePort ?? null,
  userAgent: req.get("user-agent") ?? null,
});

const fail = (res: Response, status: number, error: string) => res.status(status).json({ ok: false, error });

/** Oturum zorunlu; değiştiren isteklerde CSRF denetimi */
async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  try {
    if (!(await sessionOf(req))) return fail(res, 401, "Oturum yok ya da süresi doldu.");
    if (req.method !== "GET") {
      if (req.get("x-odakoda-admin") !== "1") return fail(res, 403, "Geçersiz istek.");
      const origin = req.get("origin");
      if (origin && new URL(origin).host !== req.get("host")) return fail(res, 403, "Geçersiz kaynak.");
    }
    next();
  } catch (err) {
    next(err);
  }
}

type FeedbackRow = {
  id: string;
  created_at: number;
  kind: FeedbackKind;
  message: string;
  email: string | null;
  page: string | null;
  room_id: string | null;
  user_agent: string | null;
  ip: string;
  status: "open" | "done";
};

const loginLimiter = new RateLimiter(5, 15 * 60 * 1000);
const loginGlobal = new RateLimiter(30, 15 * 60 * 1000);
const twoFaLimiter = new RateLimiter(10, 15 * 60 * 1000);
const twoFaGlobal = new RateLimiter(30, 15 * 60 * 1000);

// ---------- İki adımlı doğrulama ----------

const twoFaEnabled = () => config.admin.totpSecret.length > 0;

/**
 * Şifre doğru girildikten sonra verilen geçici bilet. Yalnızca bellekte durur (sunucu yeniden
 * başlarsa düşer), 5 dk geçerlidir, aynı IP'ye bağlıdır ve en fazla 5 kod denemesine izin verir.
 */
type Ticket = { ip: string; expiresAt: number; attempts: number };
const tickets = new Map<string, Ticket>();
const TICKET_TTL_MS = 5 * 60 * 1000;
const TICKET_MAX_ATTEMPTS = 5;

setInterval(() => {
  [loginLimiter, loginGlobal, twoFaLimiter, twoFaGlobal].forEach((l) => l.sweep());
  const now = Date.now();
  for (const [k, t] of tickets) if (t.expiresAt < now) tickets.delete(k);
}, 10 * 60 * 1000).unref();

/** Kod geçerliyse ve daha önce kullanılmadıysa harcar. Dönüş: "totp" | "backup" | null */
async function consumeSecondFactor(raw: string): Promise<"totp" | "backup" | null> {
  const code = raw.replace(/\s/g, "");
  const step = verifyTotp(config.admin.totpSecret, code);
  if (step !== null) {
    // Aynı 30 sn'lik kod ikinci kez kabul edilmez (birincil anahtar çakışması = zaten kullanılmış)
    const key = sha256(`totp:${step}`);
    const r = await exec("INSERT IGNORE INTO admin_2fa_used (code_key, kind, used_at) VALUES (?, 'totp', ?)", [key, Date.now()]);
    return r.affectedRows === 1 ? "totp" : null;
  }
  const norm = normalizeBackupCode(raw);
  if (norm.length < 8) return null;
  const h = sha256(norm);
  if (!config.admin.backupCodeHashes.some((x) => sameText(x, h))) return null;
  const r = await exec("INSERT IGNORE INTO admin_2fa_used (code_key, kind, used_at) VALUES (?, 'backup', ?)", [sha256(`backup:${h}`), Date.now()]);
  return r.affectedRows === 1 ? "backup" : null;
}

async function remainingBackupCodes() {
  if (config.admin.backupCodeHashes.length === 0) return 0;
  const keys = config.admin.backupCodeHashes.map((h) => sha256(`backup:${h}`));
  const used = await one<{ n: number }>(
    `SELECT COUNT(*) n FROM admin_2fa_used WHERE kind = 'backup' AND code_key IN (${keys.map(() => "?").join(",")})`,
    keys,
  );
  return keys.length - (used?.n ?? 0);
}

async function openSession(req: Request, res: Response, extra?: string) {
  const i = info(req);
  const token = crypto.randomBytes(32).toString("base64url");
  const ttl = config.admin.sessionHours * 3600;
  await exec("DELETE FROM admin_sessions WHERE expires_at < ?", [Date.now()]);
  await exec("DELETE FROM admin_2fa_used WHERE kind = 'totp' AND used_at < ?", [Date.now() - 24 * 3600 * 1000]);
  await exec("INSERT INTO admin_sessions (token_hash, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?)", [
    sha256(token),
    Date.now(),
    Date.now() + ttl * 1000,
    i.ip,
    i.userAgent?.slice(0, 255) ?? null,
  ]);
  await logActivity({ event: "admin_login", ...i, detail: extra });
  setSessionCookie(res, token, ttl);
  res.json({ ok: true, data: { username: config.admin.username } });
}

// ---------- Rotalar ----------

const DURATIONS: Record<string, number | null> = {
  "1h": 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  perm: null,
};

type ReportRow = {
  id: string;
  created_at: Date;
  status: "open" | "reviewed";
  room_id: string;
  room_name: string;
  message_id: string;
  reason: string;
  reporter_member_id: string;
  reporter_nickname: string;
  reporter_ip: string;
  reported_member_id: string;
  reported_nickname: string;
  reported_ip: string | null;
  message_content: string;
  message_created_at: number;
  attachment_sha256: string | null;
  attachment_mime: string | null;
  attachment_path: string | null;
  reviewed_at: number | null;
  review_note: string | null;
};

export function adminRouter() {
  const r = express.Router();
  if (!config.dev && config.admin.passwordHash && !twoFaEnabled())
    console.warn("[admin] UYARI: İki adımlı doğrulama kapalı. Sunucuda `npm run admin:2fa` komutuyla aç.");
  r.use(express.json({ limit: "16kb" }));
  // Panel yanıtları tarayıcı ya da ara sunucu önbelleğinde kalmasın
  r.use((_req, res, nxt) => {
    res.setHeader("Cache-Control", "no-store");
    nxt();
  });

  const ah = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

  r.post(
    "/login",
    ah(async (req, res) => {
      const i = info(req);
      if (!config.admin.username || !config.admin.passwordHash)
        return fail(res, 503, "Yönetici hesabı tanımlı değil. Sunucuda `npm run admin:sifre` komutunu çalıştır.");
      if (!loginLimiter.allow(i.ip) || !loginGlobal.allow("all"))
        return fail(res, 429, "Çok fazla deneme yapıldı. 15 dakika sonra tekrar dene.");
      const username = String(req.body?.username ?? "");
      const password = String(req.body?.password ?? "");
      const ok = sameText(username, config.admin.username) && verifyPassword(password, config.admin.passwordHash);
      if (!ok) {
        await logActivity({ event: "admin_login_fail", ...i, detail: `kullanıcı=${username.slice(0, 40)}` });
        await new Promise((r) => setTimeout(r, 600)); // kaba kuvvet denemelerini yavaşlat
        return fail(res, 401, "Kullanıcı adı veya şifre hatalı.");
      }
      if (!twoFaEnabled()) return openSession(req, res, "2fa=kapalı");
      // Şifre doğru ama oturum henüz açılmaz: ikinci adım için geçici bilet
      const ticket = crypto.randomBytes(32).toString("base64url");
      tickets.set(sha256(ticket), { ip: i.ip, expiresAt: Date.now() + TICKET_TTL_MS, attempts: 0 });
      await logActivity({ event: "admin_login_password_ok", ...i });
      res.json({ ok: true, data: { twoFactor: true, ticket } });
    }),
  );

  r.post(
    "/login/2fa",
    ah(async (req, res) => {
      const i = info(req);
      if (!twoFaEnabled()) return fail(res, 400, "İki adımlı doğrulama kapalı.");
      if (!twoFaLimiter.allow(i.ip) || !twoFaGlobal.allow("all"))
        return fail(res, 429, "Çok fazla deneme yapıldı. 15 dakika sonra tekrar dene.");
      const key = sha256(String(req.body?.ticket ?? ""));
      const t = tickets.get(key);
      if (!t || t.expiresAt < Date.now() || t.ip !== i.ip) {
        tickets.delete(key);
        return fail(res, 401, "Doğrulama süresi doldu. Baştan giriş yap.");
      }
      t.attempts++;
      const code = String(req.body?.code ?? "").slice(0, 32);
      const kind = await consumeSecondFactor(code);
      if (!kind) {
        await logActivity({ event: "admin_login_2fa_fail", ...i, detail: `deneme=${t.attempts}` });
        await new Promise((r) => setTimeout(r, 600));
        if (t.attempts >= TICKET_MAX_ATTEMPTS) {
          tickets.delete(key);
          return fail(res, 401, "Çok fazla hatalı kod. Baştan giriş yap.");
        }
        return fail(res, 401, "Kod hatalı ya da zaten kullanılmış.");
      }
      tickets.delete(key);
      if (kind === "backup") {
        const left = await remainingBackupCodes();
        await logActivity({ event: "admin_login_backup_code", ...i, detail: `kalan=${left}` });
        return openSession(req, res, `2fa=yedek-kod kalan=${left}`);
      }
      return openSession(req, res, "2fa=totp");
    }),
  );

  r.post(
    "/logout",
    ah(async (req, res) => {
      const token = readCookie(req, COOKIE);
      if (token) await exec("DELETE FROM admin_sessions WHERE token_hash = ?", [sha256(token)]);
      await logActivity({ event: "admin_logout", ...info(req) });
      setSessionCookie(res, "", 0);
      res.json({ ok: true, data: null });
    }),
  );

  r.get(
    "/me",
    ah(async (req, res) => {
      if (!(await sessionOf(req))) return fail(res, 401, "Oturum yok.");
      res.json({ ok: true, data: { username: config.admin.username } });
    }),
  );

  // Buradan sonrası oturum ister
  r.use(requireAdmin);

  r.get(
    "/stats",
    ah(async (_req, res) => {
      const open = await one<{ n: number }>("SELECT COUNT(*) n FROM reports WHERE status = 'open'");
      const roomsN = await one<{ n: number }>("SELECT COUNT(*) n FROM rooms");
      const bans = await one<{ n: number }>("SELECT COUNT(*) n FROM global_bans WHERE revoked_at IS NULL AND (until IS NULL OR until > ?)", [Date.now()]);
      const maintenance = getMaintenance();
      const ids = await rows<{ id: string }>("SELECT id FROM rooms");
      const online = ids.reduce((s, x) => s + presence.count(x.id), 0);
      const fb = await one<{ n: number }>("SELECT COUNT(*) n FROM feedback WHERE status = 'open'");
      res.json({
        ok: true,
        data: { openReports: open?.n ?? 0, openFeedback: fb?.n ?? 0, rooms: roomsN?.n ?? 0, online, bans: bans?.n ?? 0, maintenance, traffic: trafficLevel() },
      });
    }),
  );

  // --- Bildirimler ---
  r.get(
    "/reports",
    ah(async (req, res) => {
      const status = req.query.status === "reviewed" ? "reviewed" : req.query.status === "all" ? null : "open";
      const list = await rows<ReportRow>(
        `SELECT * FROM reports ${status ? "WHERE status = ?" : ""} ORDER BY created_at DESC LIMIT 200`,
        status ? [status] : [],
      );
      const alive = new Set((await rows<{ id: string }>("SELECT id FROM rooms")).map((x) => x.id));
      const out = await Promise.all(
        list.map(async (x) => {
          const reportedBan = x.reported_ip ? await activeBan(x.reported_ip) : null;
          const reporterBan = await activeBan(x.reporter_ip);
          const prior = x.reported_ip
            ? await one<{ n: number }>("SELECT COUNT(*) n FROM reports WHERE reported_ip = ? AND id <> ?", [x.reported_ip, x.id])
            : null;
          const msgAlive = alive.has(x.room_id) ? !!(await one("SELECT 1 FROM messages WHERE id = ?", [x.message_id])) : false;
          return {
            id: x.id,
            createdAt: new Date(x.created_at).getTime(),
            status: x.status,
            roomId: x.room_id,
            roomName: x.room_name,
            roomAlive: alive.has(x.room_id),
            messageId: x.message_id,
            messageAlive: msgAlive,
            shareAlive: await shareAlive(x.message_id),
            reason: x.reason,
            reporter: { nickname: x.reporter_nickname, ip: x.reporter_ip, banned: reporterBan },
            reported: { nickname: x.reported_nickname, ip: x.reported_ip, banned: reportedBan, priorReports: prior?.n ?? 0 },
            content: x.message_content,
            messageAt: x.message_created_at,
            attachment: x.attachment_path ? { mime: x.attachment_mime, sha256: x.attachment_sha256 } : null,
            reviewedAt: x.reviewed_at,
            reviewNote: x.review_note,
          };
        }),
      );
      res.json({ ok: true, data: out });
    }),
  );

  r.get(
    "/reports/:id/file",
    ah(async (req, res) => {
      const x = await one<ReportRow>("SELECT * FROM reports WHERE id = ?", [String(req.params.id)]);
      if (!x?.attachment_path || !fs.existsSync(x.attachment_path)) return fail(res, 404, "Dosya yok.");
      res.setHeader("Content-Type", x.attachment_mime ?? "application/octet-stream");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", "inline");
      fs.createReadStream(x.attachment_path).pipe(res);
    }),
  );

  r.post(
    "/reports/:id/review",
    ah(async (req, res) => {
      const note = String(req.body?.note ?? "").slice(0, 300);
      const done = req.body?.reopen !== true;
      await exec("UPDATE reports SET status = ?, reviewed_at = ?, review_note = ? WHERE id = ?", [
        done ? "reviewed" : "open",
        done ? Date.now() : null,
        done ? note || null : null,
        String(req.params.id),
      ]);
      await logActivity({ event: "admin_review", ...info(req), refId: String(req.params.id), detail: done ? note || "incelendi" : "yeniden açıldı" });
      res.json({ ok: true, data: null });
    }),
  );

  // --- Sunucu sağlığı (teknik veriler) ---
  r.get(
    "/health",
    ah(async (_req, res) => {
      const ids = await rows<{ id: string }>("SELECT id FROM rooms");
      const online = ids.reduce((s, x) => s + presence.count(x.id), 0);
      res.json({ ok: true, data: await serverHealth({ ...adminOps.liveCounts(), rooms: ids.length, online }) });
    }),
  );

  // --- Kullanım istatistikleri (yalnızca toplam sayılar) ---
  r.get(
    "/stats/usage",
    ah(async (req, res) => {
      const days = (STAT_RANGES as readonly number[]).includes(Number(req.query.days)) ? Number(req.query.days) : 30;
      res.json({ ok: true, data: await usageStats(days) });
    }),
  );

  // --- Geri bildirimler (beta) ---
  r.get(
    "/feedback",
    ah(async (req, res) => {
      const status = req.query.status === "done" ? "done" : req.query.status === "all" ? null : "open";
      const list = await rows<FeedbackRow>(
        `SELECT * FROM feedback ${status ? "WHERE status = ?" : ""} ORDER BY created_at DESC LIMIT 300`,
        status ? [status] : [],
      );
      const data: FeedbackItem[] = list.map((x) => ({
        id: x.id,
        createdAt: Number(x.created_at),
        kind: x.kind,
        message: x.message,
        email: x.email,
        page: x.page,
        roomId: x.room_id,
        userAgent: x.user_agent,
        ip: x.ip,
        status: x.status,
      }));
      res.json({ ok: true, data });
    }),
  );

  r.post(
    "/feedback/:id/status",
    ah(async (req, res) => {
      const done = req.body?.done === true;
      await exec("UPDATE feedback SET status = ? WHERE id = ?", [done ? "done" : "open", String(req.params.id)]);
      res.json({ ok: true, data: null });
    }),
  );

  r.post(
    "/feedback/:id/delete",
    ah(async (req, res) => {
      await exec("DELETE FROM feedback WHERE id = ?", [String(req.params.id)]);
      res.json({ ok: true, data: null });
    }),
  );

  // --- Engeller ---
  r.get(
    "/bans",
    ah(async (_req, res) => res.json({ ok: true, data: await listActiveBans() })),
  );

  r.post(
    "/bans",
    ah(async (req, res) => {
      const ip = normalizeIp(String(req.body?.ip ?? "").trim());
      if (!/^[0-9a-fA-F:.]{3,64}$/.test(ip) || ip === "unknown") return fail(res, 400, "Geçersiz IP adresi.");
      const dur = String(req.body?.duration ?? "1d");
      if (!(dur in DURATIONS)) return fail(res, 400, "Geçersiz süre.");
      const reason = String(req.body?.reason ?? "").trim().slice(0, 300) || "Kullanım koşullarının ihlali";
      const reportId = typeof req.body?.reportId === "string" ? req.body.reportId.slice(0, 24) : null;
      const ban = await addBan(ip, DURATIONS[dur], reason, reportId);
      const kicked = adminOps.kickBanKey(ban.key, "Bu bağlantıdan Odakoda'ya erişim engellendi.");
      await logActivity({ event: "admin_ban", ...info(req), refId: ban.id, detail: `${ip} ${dur} (${kicked} bağlantı düşürüldü): ${reason}` });
      res.json({ ok: true, data: { ...ban, kicked } });
    }),
  );

  r.post(
    "/bans/:id/revoke",
    ah(async (req, res) => {
      const ok = await revokeBan(String(req.params.id));
      if (!ok) return fail(res, 404, "Engel bulunamadı.");
      await logActivity({ event: "admin_unban", ...info(req), refId: String(req.params.id) });
      res.json({ ok: true, data: null });
    }),
  );

  // --- Odalar ---
  r.get(
    "/rooms",
    ah(async (_req, res) => {
      const list = await rows<{
        id: string;
        name: string;
        created_at: number;
        expires_at: number;
        locked: number;
        is_public: number;
        category: string | null;
        members: number;
      }>(
        `SELECT r.id, r.name, r.created_at, r.expires_at, r.locked, r.is_public, r.category,
                (SELECT COUNT(*) FROM members m WHERE m.room_id = r.id AND m.kicked = 0) members
           FROM rooms r ORDER BY r.created_at DESC LIMIT 300`,
      );
      res.json({
        ok: true,
        data: list.map((x) => ({
          id: x.id,
          name: x.name,
          createdAt: x.created_at,
          expiresAt: x.expires_at,
          locked: !!x.locked,
          isPublic: !!x.is_public,
          category: x.category,
          members: x.members,
          online: presence.count(x.id),
        })),
      });
    }),
  );

  // Oda ayrıntısı: kimler içeride. Mesaj içerikleri bilerek gönderilmez (aydınlatma metni: yönetim mesajları okumaz).
  r.get(
    "/rooms/:id/detail",
    ah(async (req, res) => {
      const id = String(req.params.id);
      const room = await one<{ id: string; name: string; created_at: number; expires_at: number; locked: number; is_public: number }>(
        "SELECT id, name, created_at, expires_at, locked, is_public FROM rooms WHERE id = ?",
        [id],
      );
      if (!room) return fail(res, 404, "Oda bulunamadı ya da süresi doldu.");
      const members = await rows<{ id: string; nickname: string; role: Role; ip: string; created_at: number }>(
        "SELECT id, nickname, role, ip, created_at FROM members WHERE room_id = ? AND kicked = 0 ORDER BY created_at ASC",
        [id],
      );
      const bans = await one<{ n: number }>("SELECT COUNT(*) n FROM room_bans WHERE room_id = ?", [id]);
      const channels = new Map((await rows<{ id: string; name: string }>("SELECT id, name FROM channels WHERE room_id = ?", [id])).map((c) => [c.id, c.name]));
      const inVoice = new Map(voice.list(id).map((v) => [v.memberId, channels.get(v.channelId) ?? "sesli kanal"]));
      const online = presence.onlineIds(id);
      const data: AdminRoomDetail = {
        id: room.id,
        name: room.name,
        createdAt: Number(room.created_at),
        expiresAt: Number(room.expires_at),
        locked: !!room.locked,
        isPublic: !!room.is_public,
        bans: bans?.n ?? 0,
        members: members
          .map((m) => ({
            id: m.id,
            nickname: m.nickname,
            role: m.role,
            online: online.has(m.id),
            ip: m.ip,
            joinedAt: Number(m.created_at),
            voice: inVoice.get(m.id) ?? null,
          }))
          .sort((a, b) => Number(b.online) - Number(a.online)),
      };
      res.json({ ok: true, data });
    }),
  );

  r.post(
    "/rooms/:id/notice",
    ah(async (req, res) => {
      const id = String(req.params.id);
      const text = String(req.body?.text ?? "").replace(/\s+/g, " ").trim().slice(0, ADMIN_NOTICE_MAX);
      if (text.length < 2) return fail(res, 400, "Mesaj boş olamaz.");
      if (!(await one("SELECT 1 FROM rooms WHERE id = ?", [id]))) return fail(res, 404, "Oda bulunamadı ya da süresi doldu.");
      const reached = adminOps.notice(id, text);
      await logActivity({ event: "admin_notice", ...info(req), roomId: id, detail: text.slice(0, 250) });
      res.json({ ok: true, data: { reached } });
    }),
  );

  r.post(
    "/rooms/:id/kick",
    ah(async (req, res) => {
      const id = String(req.params.id);
      const ban = req.body?.ban === true;
      const target = await adminOps.kickMember(id, String(req.body?.memberId ?? ""), ban);
      if (!target) return fail(res, 404, "Kişi bulunamadı (odadan çıkmış olabilir).");
      await logActivity({
        event: "admin_kick",
        ...info(req),
        roomId: id,
        detail: `${target.nickname} ip=${target.ip}${ban ? " (odaya yasaklandı)" : ""}`,
      });
      res.json({ ok: true, data: null });
    }),
  );

  r.post(
    "/rooms/:id/extend",
    ah(async (req, res) => {
      const id = String(req.params.id);
      const minutes = Number(req.body?.minutes);
      if (!(ADMIN_EXTEND_MINUTES as readonly number[]).includes(minutes)) return fail(res, 400, "Geçersiz süre.");
      const expiresAt = await adminOps.extendRoom(id, minutes);
      if (!expiresAt) return fail(res, 404, "Oda bulunamadı ya da süresi doldu.");
      await logActivity({ event: "admin_extend", ...info(req), roomId: id, detail: `+${minutes} dk` });
      res.json({ ok: true, data: { expiresAt } });
    }),
  );

  r.post(
    "/rooms/:id/close",
    ah(async (req, res) => {
      const id = String(req.params.id);
      const reason = String(req.body?.reason ?? "").slice(0, 200) || "yönetici kapattı";
      const ok = await adminOps.closeRoom(id, reason);
      if (!ok) return fail(res, 404, "Oda bulunamadı ya da zaten silinmiş.");
      await logActivity({ event: "admin_close_room", ...info(req), roomId: id, detail: reason });
      res.json({ ok: true, data: null });
    }),
  );

  r.post(
    "/messages/delete",
    ah(async (req, res) => {
      const roomId = String(req.body?.roomId ?? "");
      const messageId = String(req.body?.messageId ?? "");
      const ok = await adminOps.deleteMessage(roomId, messageId);
      if (!ok) return fail(res, 404, "Mesaj bulunamadı (oda silinmiş olabilir).");
      await logActivity({ event: "admin_delete_message", ...info(req), roomId, refId: messageId });
      res.json({ ok: true, data: null });
    }),
  );

  // Paylaşılan PDF'i yayından kaldır (bildirimdeki kanıt kopyası kalır)
  r.post(
    "/shares/:id/delete",
    ah(async (req, res) => {
      const id = String(req.params.id).slice(0, 16);
      if (!(await shareAlive("pdf:" + id))) return fail(res, 404, "PDF bulunamadı (süresi dolmuş olabilir).");
      await deleteShare(id);
      await logActivity({ event: "admin_delete_share", ...info(req), refId: id });
      res.json({ ok: true, data: null });
    }),
  );

  // --- Herkese açık oda oluşturma (aç/kapa) ---
  r.get(
    "/public-rooms",
    ah(async (_req, res) => res.json({ ok: true, data: publicSwitchAdmin() })),
  );

  r.post(
    "/public-rooms",
    ah(async (req, res) => {
      const open = req.body?.open === true;
      const message = String(req.body?.message ?? "");
      const s = await setPublicRooms(open, message);
      await logActivity({
        event: "admin_public_rooms",
        ...info(req),
        detail: (open ? "açık oda oluşturma açıldı" : `açık oda oluşturma kapatıldı${s.message ? `: ${s.message}` : ""}`).slice(0, 255),
      });
      res.json({ ok: true, data: s });
    }),
  );

  // --- Bakım modu ---
  r.get(
    "/maintenance",
    ah(async (_req, res) => res.json({ ok: true, data: getMaintenance() })),
  );

  r.post(
    "/maintenance",
    ah(async (req, res) => {
      if (req.body?.action === "stop") {
        const had = await stopMaintenance();
        if (had) await logActivity({ event: "admin_maintenance", ...info(req), detail: "bakım bitirildi / iptal edildi" });
        return res.json({ ok: true, data: null });
      }
      if (getMaintenance()) return fail(res, 409, "Zaten planlanmış ya da süren bir bakım var. Önce onu iptal et.");
      const now = Date.now();
      const startsAtRaw = req.body?.startsAt === "now" ? now : Number(req.body?.startsAt);
      if (!Number.isFinite(startsAtRaw)) return fail(res, 400, "Geçersiz başlangıç zamanı.");
      if (startsAtRaw < now - 60_000) return fail(res, 400, "Başlangıç zamanı geçmişte olamaz.");
      if (startsAtRaw > now + 60 * 24 * 3600_000) return fail(res, 400, "Bakım en fazla 60 gün sonrasına planlanabilir.");
      const startsAt = Math.max(startsAtRaw, now);
      // Süre: ya 1–4 saat ya da belirli bir bitiş tarihi/saati
      let endsAt: number;
      if (req.body?.endsAt !== undefined && req.body?.endsAt !== null) {
        endsAt = Number(req.body.endsAt);
        if (!Number.isFinite(endsAt)) return fail(res, 400, "Geçersiz bitiş zamanı.");
        if (endsAt < startsAt + 5 * 60_000) return fail(res, 400, "Bitiş, başlangıçtan en az 5 dakika sonra olmalı.");
        if (endsAt > startsAt + 30 * 24 * 3600_000) return fail(res, 400, "Bakım en fazla 30 gün sürebilir.");
      } else {
        const hours = Number(req.body?.hours);
        if (![1, 2, 3, 4].includes(hours)) return fail(res, 400, "Bakım süresi 1, 2, 3 ya da 4 saat olabilir (ya da bir bitiş tarihi seç).");
        endsAt = startsAt + hours * 3600_000;
      }
      const message = String(req.body?.message ?? "").trim().slice(0, 400);
      const kickAll = req.body?.kickAll === true;
      const m = await startMaintenance({ startsAt, endsAt, message, kickAll });
      await logActivity({
        event: "admin_maintenance",
        ...info(req),
        detail: `bakım ${m.phase === "active" ? "hemen" : new Date(m.startsAt).toISOString()} → ${new Date(m.endsAt).toISOString()}${kickAll ? ", herkes çıkarılacak" : ""}`.slice(0, 255),
      });
      res.json({ ok: true, data: m });
    }),
  );

  // --- Oda Pass ---
  r.get(
    "/passes",
    ah(async (_req, res) => res.json({ ok: true, data: { stats: await adminPassStats(), list: await adminListPasses() } })),
  );

  r.get(
    "/passes/:id/uses",
    ah(async (req, res) => res.json({ ok: true, data: await adminPassUses(String(req.params.id)) })),
  );

  r.post(
    "/passes/:id/revoke",
    ah(async (req, res) => {
      const id = String(req.params.id);
      if (!(await adminRevokePass(id))) return fail(res, 404, "Pass bulunamadı, zaten iptal ya da hakkı bitmiş.");
      await logActivity({ event: "admin_pass", ...info(req), refId: id, detail: "iptal" });
      res.json({ ok: true, data: null });
    }),
  );

  // Kod kaybolduysa/sızdıysa: kalan haklarla yeni kod. Yeni kod yalnızca bu yanıtta görünür.
  r.post(
    "/passes/:id/reissue",
    ah(async (req, res) => {
      const id = String(req.params.id);
      try {
        const fresh = await adminReissuePass(id, info(req).ip);
        await logActivity({ event: "admin_pass", ...info(req), refId: id, detail: `yenilendi → ${fresh.id} (${fresh.credits} hak)` });
        res.json({ ok: true, data: fresh });
      } catch (err) {
        if (err instanceof PassError) return fail(res, 400, err.message);
        throw err;
      }
    }),
  );

  // --- Kayıt arama (5651 kapsamındaki resmi talepler için) ---
  r.get(
    "/logs",
    ah(async (req, res) => {
      const where: string[] = [];
      const params: unknown[] = [];
      const ip = String(req.query.ip ?? "").trim();
      const room = String(req.query.room ?? "").trim().toLowerCase();
      const nick = String(req.query.nick ?? "").trim();
      const from = Number(req.query.from);
      const to = Number(req.query.to);
      if (ip) {
        where.push("ip = ?");
        params.push(ip);
      }
      if (room) {
        where.push("room_id = ?");
        params.push(room);
      }
      if (nick) {
        where.push("nickname LIKE ?");
        params.push(`%${nick.replace(/[%_]/g, "")}%`);
      }
      if (Number.isFinite(from) && from > 0) {
        where.push("created_at >= ?");
        params.push(new Date(from));
      }
      if (Number.isFinite(to) && to > 0) {
        where.push("created_at <= ?");
        params.push(new Date(to));
      }
      if (!where.length) return fail(res, 400, "En az bir arama ölçütü gir (IP, oda kodu, takma ad veya tarih).");
      const list = await rows<{
        id: number;
        created_at: Date;
        event: string;
        room_id: string | null;
        member_id: string | null;
        nickname: string | null;
        ip: string;
        port: number | null;
        user_agent: string | null;
        ref_id: string | null;
        sha256: string | null;
        detail: string | null;
      }>(`SELECT * FROM activity_logs WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT 500`, params);
      res.json({
        ok: true,
        data: list.map((l) => ({
          id: l.id,
          at: new Date(l.created_at).getTime(),
          event: l.event,
          roomId: l.room_id,
          nickname: l.nickname,
          ip: l.ip,
          port: l.port,
          userAgent: l.user_agent,
          refId: l.ref_id,
          sha256: l.sha256,
          detail: l.detail,
        })),
      });
    }),
  );

  return r;
}

export { banKey };
