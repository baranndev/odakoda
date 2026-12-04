import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import express, { type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { config } from "./config";
import { logActivity } from "./logs";
import { presence } from "./presence";
import {
  addMember,
  createRoom,
  getAttachment,
  getRoom,
  insertAttachment,
  isBanned,
  listPublicRooms,
  memberByToken,
  nicknameTaken,
  roomOwner,
  roomUploadDir,
  toAttachment,
} from "./rooms";
import { exec, one } from "./db";
import { hasProfanity } from "./nameFilter";
import { publicRoomsOpen, publicRoomsStatus } from "./publicSwitch";
import { sniff, safeFilename } from "./files";
import { RateLimiter, cleanLine, cleanText, newId, clientIp, sha256 } from "./util";
import { FEEDBACK_KINDS, FEEDBACK_LIMITS, LIMITS, isRoomCategory, type FeedbackKind, type PublicRoomList, type RoomPreview } from "../lib/shared/types";

const createLimiter = new RateLimiter(6, 10 * 60 * 1000);
const joinLimiter = new RateLimiter(30, 10 * 60 * 1000);
const uploadLimiter = new RateLimiter(12, 60 * 1000);
const roomReportLimiter = new RateLimiter(5, 10 * 60 * 1000);
// Geri bildirim: bağlantı başına günde 5, site geneline günde 300
const feedbackLimiter = new RateLimiter(5, 24 * 60 * 60 * 1000);
const feedbackGlobal = new RateLimiter(300, 24 * 60 * 60 * 1000);
setInterval(
  () => [createLimiter, joinLimiter, uploadLimiter, roomReportLimiter, feedbackLimiter, feedbackGlobal].forEach((l) => l.sweep()),
  60_000,
).unref();

const clientInfo = (req: Request) => ({
  ip: clientIp(req.socket.remoteAddress, req.headers),
  port: req.socket.remotePort ?? null,
  userAgent: req.get("user-agent") ?? null,
});

const fail = (res: Response, status: number, error: string) => res.status(status).json({ ok: false, error });

function validateEntry(body: Record<string, unknown>) {
  const nickname = cleanLine(body.nickname, LIMITS.nickname.max);
  if (nickname.length < LIMITS.nickname.min) return { error: `Takma ad en az ${LIMITS.nickname.min} karakter olmalı.` };
  if (body.acceptTerms !== true || body.acceptPrivacy !== true)
    return { error: "Devam etmek için Kullanım Koşulları'nı kabul etmeli ve Aydınlatma Metni'ni okuduğunu onaylamalısın." };
  return { nickname };
}

const ah =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

export function apiRouter() {
  const r = express.Router();
  r.use(express.json({ limit: "32kb" }));

  // Oda oluştur
  r.post(
    "/rooms",
    ah(async (req, res) => {
      const info = clientInfo(req);
      if (!createLimiter.allow(info.ip)) {
        const retryAfterMs = createLimiter.retryAfterMs(info.ip);
        res.setHeader("Retry-After", String(Math.ceil(retryAfterMs / 1000)));
        return res.status(429).json({
          ok: false,
          error: "Çok fazla oda oluşturdun. Biraz bekleyip tekrar dene.",
          code: "rate_limited",
          retryAfterMs,
        });
      }
      const v = validateEntry(req.body ?? {});
      if ("error" in v) return fail(res, 400, v.error!);
      const name = cleanLine(req.body.name, LIMITS.roomName.max);
      if (name.length < LIMITS.roomName.min) return fail(res, 400, `Oda adı en az ${LIMITS.roomName.min} karakter olmalı.`);

      // Herkese açık oda: kategori zorunlu, ad listede herkese görüneceği için filtreden geçer
      const isPublic = req.body.isPublic === true;
      const category = isPublic ? req.body.category : null;
      if (isPublic && !publicRoomsOpen())
        return res
          .status(403)
          .json({ ok: false, code: "public_closed", error: `Şu anda herkese açık oda oluşturulamıyor. ${publicRoomsStatus().message}` });
      if (isPublic && !isRoomCategory(category)) return fail(res, 400, "Herkese açık oda için bir kategori seç.");
      if (isPublic && hasProfanity(name))
        return fail(res, 400, "Oda adı herkese açık listede uygun olmayan bir ifade içeriyor. Lütfen başka bir ad yaz.");

      const { roomId, memberId, token } = await createRoom(name, v.nickname, info.ip, { isPublic, category });
      await logActivity({
        event: "room_create",
        ...info,
        roomId,
        memberId,
        nickname: v.nickname,
        detail: isPublic ? `${name} [açık: ${category}]` : name,
      });
      await logActivity({ event: "room_join", ...info, roomId, memberId, nickname: v.nickname, detail: "owner" });
      res.json({ ok: true, data: { roomId, token } });
    }),
  );

  // Herkese açık odalar listesi (kişilerin adları yok, yalnızca sayılar)
  r.get(
    "/rooms/public",
    ah(async (_req, res) => {
      const data: PublicRoomList = { rooms: await listPublicRooms(), serverNow: Date.now(), status: publicRoomsStatus() };
      res.setHeader("Cache-Control", "no-store");
      res.json({ ok: true, data });
    }),
  );

  // Herkese açık oda kurulabilir mi (oda oluştur sayfası için; liste olmadan)
  r.get("/rooms/public-status", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, data: publicRoomsStatus() });
  });

  // Beta geri bildirimi (hata / öneri). Yönetim panelindeki "Geri bildirim" sekmesine düşer.
  r.post(
    "/feedback",
    ah(async (req, res) => {
      const info = clientInfo(req);
      const b = req.body ?? {};
      const kind: FeedbackKind = FEEDBACK_KINDS.includes(b.kind) ? b.kind : "other";
      const message = cleanText(b.message, FEEDBACK_LIMITS.message.max);
      if (message.length < FEEDBACK_LIMITS.message.min)
        return fail(res, 400, `Biraz daha ayrıntı yaz (en az ${FEEDBACK_LIMITS.message.min} karakter).`);
      const email = cleanLine(b.email, FEEDBACK_LIMITS.email) || null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, "E-posta adresi geçerli görünmüyor.");
      // Sayfa yolu: yalnızca site içi yol, sorgu ve parça olmadan
      const page = typeof b.page === "string" && b.page.startsWith("/") ? cleanLine(b.page.split(/[?#]/)[0], 200) : null;
      const roomId = typeof b.roomId === "string" && /^[a-z0-9]{4,32}$/.test(b.roomId) ? b.roomId : null;
      if (!feedbackLimiter.allow(info.ip) || !feedbackGlobal.allow("all"))
        return fail(res, 429, "Bugün yeterince geri bildirim gönderdin, teşekkürler! Yarın tekrar yazabilirsin.");
      const id = newId();
      await exec(
        `INSERT INTO feedback (id, created_at, kind, message, email, page, room_id, user_agent, ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, Date.now(), kind, message, email, page, roomId, info.userAgent?.slice(0, 255) ?? null, info.ip],
      );
      await logActivity({ event: "feedback", ...info, roomId, refId: id, detail: kind });
      res.json({ ok: true, data: null });
    }),
  );

  // Açık odayı listeden bildir (odaya girmeden). Yönetim panelindeki bildirimlere düşer.
  r.post(
    "/rooms/:id/report",
    ah(async (req, res) => {
      const info = clientInfo(req);
      if (!roomReportLimiter.allow(info.ip)) return fail(res, 429, "Çok fazla bildirim gönderdin. Biraz bekleyip tekrar dene.");
      const room = await getRoom(String(req.params.id).toLowerCase());
      if (!room || !room.is_public) return fail(res, 404, "Bu oda bulunamadı ya da süresi doldu.");
      const why = cleanLine(req.body?.reason, LIMITS.reportReason) || "Belirtilmedi";
      // Aynı bağlantı aynı odayı bir kez bildirebilir
      const reporterKey = "ip:" + sha256(info.ip).slice(0, 21);
      const refId = "room:" + room.id;
      if (await one("SELECT 1 FROM reports WHERE message_id = ? AND reporter_member_id = ?", [refId, reporterKey]))
        return fail(res, 409, "Bu odayı zaten bildirdin.");
      const owner = await roomOwner(room.id);
      await exec(
        `INSERT INTO reports (id, created_at, room_id, room_name, message_id, reason,
          reporter_member_id, reporter_nickname, reporter_ip,
          reported_member_id, reported_nickname, reported_ip,
          message_content, message_created_at)
         VALUES (?, UTC_TIMESTAMP(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(), room.id, room.name, refId, why,
          reporterKey, "Ziyaretçi (açık oda listesi)", info.ip,
          owner?.id ?? "-", owner?.nickname ?? "-", owner?.ip ?? null,
          `[Açık oda bildirimi] Oda adı: ${room.name}`, Number(room.created_at),
        ],
      );
      await logActivity({ event: "report", ...info, roomId: room.id, refId, detail: why });
      res.json({ ok: true, data: null });
    }),
  );

  // Oda önizleme (katılma ekranı için)
  r.get(
    "/rooms/:id",
    ah(async (req, res) => {
      const room = await getRoom(String(req.params.id).toLowerCase());
      if (!room) return fail(res, 404, "Bu oda bulunamadı ya da süresi doldu.");
      const data: RoomPreview = {
        id: room.id,
        name: room.name,
        expiresAt: Number(room.expires_at),
        locked: !!room.locked,
        online: presence.count(room.id),
        maxMembers: config.roomMaxMembers,
        serverNow: Date.now(),
      };
      res.json({ ok: true, data });
    }),
  );

  // Odaya katıl
  r.post(
    "/rooms/:id/join",
    ah(async (req, res) => {
      const info = clientInfo(req);
      if (!joinLimiter.allow(info.ip)) return fail(res, 429, "Çok fazla deneme yaptın. Biraz bekleyip tekrar dene.");
      const room = await getRoom(String(req.params.id).toLowerCase());
      if (!room) return fail(res, 404, "Bu oda bulunamadı ya da süresi doldu.");
      const v = validateEntry(req.body ?? {});
      if ("error" in v) return fail(res, 400, v.error!);
      if (await isBanned(room.id, info.ip)) return fail(res, 403, "Bu odaya girmen yasaklandı. Yasağı oda sahibi ya da bir moderatör kaldırabilir.");
      if (room.locked) return fail(res, 423, "Oda kilitli. Oda sahibi şu an yeni katılımcı kabul etmiyor.");
      if (presence.count(room.id) >= config.roomMaxMembers)
        return fail(res, 409, `Oda dolu (en fazla ${config.roomMaxMembers} kişi).`);
      if (await nicknameTaken(room.id, v.nickname)) return fail(res, 409, "Bu takma ad odada zaten kullanılıyor.");

      const { memberId, token } = await addMember(room.id, v.nickname, "member", info.ip);
      await logActivity({ event: "room_join", ...info, roomId: room.id, memberId, nickname: v.nickname });
      res.json({ ok: true, data: { roomId: room.id, token } });
    }),
  );

  // Dosya yükle (resim / video / PDF)
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.uploadMaxMb * 1024 * 1024, files: 1 },
    defParamCharset: "utf8",
  });

  r.post(
    "/rooms/:id/upload",
    ah(async (req, res) => {
      const token = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      const member = token ? await memberByToken(token) : undefined;
      const room = await getRoom(String(req.params.id).toLowerCase());
      if (!room || !member || member.room_id !== room.id || member.kicked) return fail(res, 401, "Yetkisiz.");
      const info = clientInfo(req);
      if (!uploadLimiter.allow(member.id)) return fail(res, 429, "Çok hızlı dosya yüklüyorsun. Biraz bekle.");

      await new Promise<void>((resolve, reject) =>
        upload.single("file")(req, res, (err: unknown) => (err ? reject(err) : resolve())),
      ).catch((err) => {
        if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE")
          throw Object.assign(new Error(`Dosya en fazla ${config.uploadMaxMb} MB olabilir.`), { status: 413 });
        throw err;
      });

      const file = req.file;
      if (!file) return fail(res, 400, "Dosya bulunamadı.");
      const type = sniff(file.buffer);
      if (!type) return fail(res, 415, "Yalnızca resim (JPG, PNG, GIF, WEBP), video (MP4, WEBM, MOV) ve PDF yüklenebilir.");

      const id = newId();
      const dir = roomUploadDir(room.id);
      await fsp.mkdir(dir, { recursive: true });
      const storagePath = path.join(dir, id + type.ext);
      await fsp.writeFile(storagePath, file.buffer);

      const row = {
        id,
        room_id: room.id,
        member_id: member.id,
        kind: type.kind,
        mime: type.mime,
        filename: safeFilename(file.originalname, type.ext),
        size: file.size,
        sha256: sha256(file.buffer),
        storage_path: storagePath,
        used: 0,
      };
      await insertAttachment(row);
      await logActivity({
        event: "upload",
        ...info,
        roomId: room.id,
        memberId: member.id,
        nickname: member.nickname,
        refId: id,
        sha256: row.sha256,
        detail: `${type.mime} ${file.size}B`,
      });
      res.json({ ok: true, data: toAttachment(row) });
    }),
  );

  // Dosya sun. Kimlikler tahmin edilemez (20 karakter) ve dosya oda ile birlikte silinir.
  r.get(
    "/files/:id",
    ah(async (req, res) => {
      const a = await getAttachment(String(req.params.id));
      if (!a || !(await getRoom(a.room_id))) return fail(res, 404, "Dosya bulunamadı ya da süresi doldu.");
      const stat = await fsp.stat(a.storage_path).catch(() => null);
      if (!stat) return fail(res, 404, "Dosya bulunamadı.");

      res.setHeader("Content-Type", a.mime);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=1800");
      res.setHeader(
        "Content-Disposition",
        `${req.query.download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
      );
      res.setHeader("Accept-Ranges", "bytes");

      // Video ileri/geri sarma için Range desteği
      const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
      if (range) {
        const start = range[1] ? Number(range[1]) : 0;
        const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
        if (start > end || start >= stat.size) return res.status(416).setHeader("Content-Range", `bytes */${stat.size}`).end();
        res.status(206);
        res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
        res.setHeader("Content-Length", end - start + 1);
        return fs.createReadStream(a.storage_path, { start, end }).pipe(res);
      }
      res.setHeader("Content-Length", stat.size);
      fs.createReadStream(a.storage_path).pipe(res);
    }),
  );

  r.use((_req, res) => fail(res, 404, "Bulunamadı."));

  // Hata yakalayıcı
  r.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    if (err.status && err.status < 500) return fail(res, err.status, err.message);
    console.error("[api]", err);
    fail(res, 500, "Sunucuda bir hata oluştu.");
  });

  return r;
}
