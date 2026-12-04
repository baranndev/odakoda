import express, { type Request, type Response } from "express";
import { config } from "./config";
import { logActivity } from "./logs";
import { getRoom, memberByToken } from "./rooms";
import { AiError, ask, parseImage } from "./ai";
import { hasRunningExam } from "./exam";
import { RateLimiter, cleanText, clientIp } from "./util";
import { AI_QUESTION_MAX, type AiAction, type AiMode } from "../lib/shared/types";

/** Kişi başı kısa süreli sınır ve IP başı günlük sınır: maliyet kontrolü */
const memberLimiter = new RateLimiter(6, 2 * 60 * 1000);
const ipDaily = new RateLimiter(config.ai.dailyPerIp, 24 * 60 * 60 * 1000);
setInterval(() => [memberLimiter, ipDaily].forEach((l) => l.sweep()), 10 * 60 * 1000).unref();

/** Bu süreçte onay kaydı loglanmış üyeler (her üye için bir kez) */
const consented = new Set<string>();

const fail = (res: Response, status: number, error: string) => res.status(status).json({ ok: false, error });

/**
 * Yapay zekâ sorusu. Görsel taşıyabildiği için kendi gövde sınırı vardır (6 MB);
 * diğer API rotalarından önce bağlanmalıdır.
 */
export function aiRouter() {
  const r = express.Router();
  r.post(
    "/rooms/:id/ai",
    express.json({ limit: "6mb" }),
    async (req: Request, res: Response) => {
      try {
        const token = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
        const member = token ? await memberByToken(token) : undefined;
        const room = await getRoom(String(req.params.id).toLowerCase());
        if (!room || !member || member.room_id !== room.id || member.kicked) return fail(res, 401, "Yetkisiz.");

        const body = (req.body ?? {}) as Record<string, unknown>;
        if (body.adult !== true)
          return fail(res, 403, "Asistanı kullanmak için 18 yaşından büyük olduğunu onaylaman gerekiyor.");

        const ip = clientIp(req.socket.remoteAddress, req.headers);
        const info = { ip, port: req.socket.remotePort ?? null, userAgent: req.get("user-agent") ?? null };
        if (!consented.has(member.id)) {
          consented.add(member.id);
          void logActivity({ event: "ai_consent", ...info, roomId: room.id, memberId: member.id, nickname: member.nickname, detail: "18+ ve yurt dışı aktarım onayı" });
        }

        const followUpOf = typeof body.followUpOf === "string" && body.followUpOf ? body.followUpOf.slice(0, 24) : null;
        const action: AiAction = followUpOf
          ? body.action === "similar" || body.action === "simpler"
            ? body.action
            : "full"
          : "ask";
        // Takip eylemleri her zaman ayrıntılı (tam) modda çalışır
        const mode: AiMode = followUpOf || body.mode === "full" ? "full" : "hint";
        const question = cleanText(body.question, AI_QUESTION_MAX);
        const image = parseImage(body.image);
        if (!question && !image && !followUpOf) return fail(res, 400, "Bir soru yaz ya da sorunun fotoğrafını ekle.");

        if (await hasRunningExam(room.id)) return fail(res, 423, "Deneme sürüyor: asistan sınav bitene kadar kapalı.");
        if (!memberLimiter.allow(member.id)) return fail(res, 429, "Çok hızlı soru soruyorsun. Biraz bekle.");
        if (!ipDaily.allow(ip)) return fail(res, 429, "Bugünkü soru hakkın doldu. Yarın tekrar deneyebilirsin.");

        const item = await ask({
          roomId: room.id,
          memberId: member.id,
          nickname: member.nickname,
          question,
          mode,
          action,
          image,
          followUpOf,
          // Soru ve cevap İÇERİĞİ loglanmaz: yalnızca künye ve token sayısı
          onFinish: (it, usage) =>
            void logActivity({
              event: "ai_ask",
              ...info,
              roomId: room.id,
              memberId: member.id,
              nickname: member.nickname,
              refId: it.id,
              detail: `${it.action}/${it.mode} ${it.status}${image ? " +görsel" : ""} in=${usage.input} out=${usage.output}`,
            }),
        });
        res.json({ ok: true, data: { id: item.id } });
      } catch (err) {
        if (err instanceof AiError) return fail(res, err.status, err.message);
        console.error("[asistan rota]", err);
        fail(res, 500, "Sunucuda bir hata oluştu.");
      }
    },
  );
  // Çok büyük gövdeler için anlaşılır hata
  r.use((err: { type?: string }, _req: Request, res: Response, next: (e?: unknown) => void) => {
    if (err?.type === "entity.too.large") return fail(res, 413, "Görsel çok büyük (en fazla 4 MB).");
    next(err);
  });
  return r;
}
