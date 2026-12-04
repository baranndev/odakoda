import express, { type NextFunction, type Request, type Response } from "express";
import { customAlphabet } from "nanoid";
import type { RowDataPacket } from "mysql2/promise";
import { config } from "./config";
import { exec, getPool, one, rows } from "./db";
import { logActivity } from "./logs";
import { RateLimiter, newId, clientIp, sha256 } from "./util";
import {
  PASS_EXTEND_MIN,
  PASS_MAX_AHEAD_MIN,
  PASS_PACKAGES,
  type PassInfo,
  type PassPackage,
} from "../lib/shared/types";

/**
 * Oda Pass: üyeliksiz, koda bağlı süre uzatma hakları.
 *  - Kod yalnızca satın alana bir kez gösterilir; veritabanında SHA-256 özeti ve son 4 karakteri tutulur.
 *  - Kod 12 karakter (31 harfli alfabe, ~10^17 olasılık) ve yanlış denemeler IP başına sınırlıdır.
 *  - Bir hak, odanın kalan süresine PASS_EXTEND_MIN dakika ekler; oda herkes için uzar.
 */

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const rawCode = customAlphabet(ALPHABET, 12);

export class PassError extends Error {}

const formatCode = (raw: string) => `ODA-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;

/** Kullanıcının yazdığı kodu sadeleştirir: boşluk/tire/küçük harf fark etmez. Geçersizse null. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let s = input.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (s.startsWith("ODA") && s.length === 15) s = s.slice(3);
  if (s.length !== 12) return null;
  // Karıştırılan karakterleri düzelt (0→O yok, 1/I→? yok: alfabede olmayanlar geçersiz)
  for (const ch of s) if (!ALPHABET.includes(ch)) return null;
  return s;
}

const hashCode = (raw: string) => sha256(`odakoda-pass:${raw}`);

// Yanlış kod denemeleri: IP başına 15 dakikada 10 hata
const failLimiter = new RateLimiter(10, 15 * 60 * 1000);
const buyLimiter = new RateLimiter(10, 60 * 60 * 1000);
setInterval(() => [failLimiter, buyLimiter].forEach((l) => l.sweep()), 5 * 60 * 1000).unref();

function guard(ip: string) {
  if (failLimiter.retryAfterMs(ip) > 0)
    throw new PassError("Çok fazla hatalı kod denendi. 15 dakika sonra tekrar dene.");
}
function failed(ip: string, message = "Bu Pass kodu geçersiz.") {
  failLimiter.allow(ip);
  return new PassError(message);
}

export function findPackage(id: unknown): PassPackage | undefined {
  return PASS_PACKAGES.find((p) => p.id === id);
}

interface PassRow {
  id: string;
  code_hash: string;
  hint: string;
  package_id: string;
  credits: number;
  credits_left: number;
  amount_try: string;
  provider: "test" | "paddle" | "admin";
  provider_ref: string | null;
  status: "active" | "revoked";
  replaced_by: string | null;
  ip: string;
  created_at: number;
}

/** Yeni kod üretir ve kaydeder. Tam kod yalnızca bu fonksiyonun dönüşünde vardır. */
export async function createPass(opts: {
  pkg: PassPackage;
  provider: PassRow["provider"];
  providerRef?: string | null;
  ip: string;
  credits?: number;
  amountTry?: number;
}) {
  const raw = rawCode();
  const id = newId();
  const credits = opts.credits ?? opts.pkg.credits;
  await exec(
    `INSERT INTO passes (id, code_hash, hint, package_id, credits, credits_left, amount_try, provider, provider_ref, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, hashCode(raw), raw.slice(-4), opts.pkg.id, credits, credits, opts.amountTry ?? opts.pkg.priceTry, opts.provider, opts.providerRef ?? null, opts.ip, Date.now()],
  );
  return { id, code: formatCode(raw), credits };
}

async function passByCode(raw: string) {
  return one<PassRow>("SELECT * FROM passes WHERE code_hash = ?", [hashCode(raw)]);
}

async function toInfo(p: PassRow): Promise<PassInfo> {
  const uses = await rows<{ room_name: string; nickname: string; created_at: number }>(
    "SELECT room_name, nickname, created_at FROM pass_uses WHERE pass_id = ? ORDER BY created_at DESC LIMIT 30",
    [p.id],
  );
  return {
    hint: p.hint,
    credits: p.credits,
    creditsLeft: p.credits_left,
    status: p.status,
    createdAt: Number(p.created_at),
    uses: uses.map((u) => ({ roomName: u.room_name, nickname: u.nickname, at: Number(u.created_at) })),
  };
}

/** Kodu doğrular ve kalan hakları döndürür. */
export async function checkPass(code: unknown, ip: string) {
  guard(ip);
  const raw = normalizeCode(code);
  if (!raw) throw failed(ip);
  const p = await passByCode(raw);
  if (!p) throw failed(ip);
  return toInfo(p);
}

/**
 * Bir hak harcayıp odayı uzatır. Tek işlemde (transaction) yapılır: aynı kod iki odada
 * aynı anda kullanılsa bile haklar eksiye düşmez.
 */
export async function redeemPass(opts: {
  code: unknown;
  roomId: string;
  memberId: string;
  nickname: string;
  ip: string;
}) {
  guard(opts.ip);
  const raw = normalizeCode(opts.code);
  if (!raw) throw failed(opts.ip);

  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const [pr] = await conn.query<RowDataPacket[]>("SELECT * FROM passes WHERE code_hash = ? FOR UPDATE", [hashCode(raw)]);
    const p = pr[0] as PassRow | undefined;
    if (!p) {
      await conn.rollback();
      throw failed(opts.ip);
    }
    if (p.status !== "active") {
      await conn.rollback();
      throw new PassError(p.replaced_by ? "Bu kod yenilendi. Sana verilen yeni kodu kullan." : "Bu Pass kodu iptal edilmiş.");
    }
    if (p.credits_left <= 0) {
      await conn.rollback();
      throw new PassError("Bu Pass kodunun hakları bitti.");
    }

    const [rr] = await conn.query<RowDataPacket[]>("SELECT name, expires_at FROM rooms WHERE id = ? FOR UPDATE", [opts.roomId]);
    const room = rr[0] as { name: string; expires_at: number } | undefined;
    const now = Date.now();
    if (!room || Number(room.expires_at) <= now) {
      await conn.rollback();
      throw new PassError("Oda süresi doldu.");
    }
    const expiresAt = Math.max(Number(room.expires_at), now) + PASS_EXTEND_MIN * 60_000;
    if (expiresAt - now > PASS_MAX_AHEAD_MIN * 60_000) {
      await conn.rollback();
      const hours = PASS_MAX_AHEAD_MIN / 60;
      throw new PassError(`Oda en fazla ${hours} saat ileriye uzatılabilir. Süre azalınca tekrar uzatabilirsin.`);
    }

    await conn.query("UPDATE passes SET credits_left = credits_left - 1 WHERE id = ?", [p.id]);
    await conn.query("UPDATE rooms SET expires_at = ? WHERE id = ?", [expiresAt, opts.roomId]);
    await conn.query(
      `INSERT INTO pass_uses (pass_id, room_id, room_name, member_id, nickname, ip, minutes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.id, opts.roomId, room.name, opts.memberId, opts.nickname, opts.ip, PASS_EXTEND_MIN, now],
    );
    await conn.commit();
    return { expiresAt, creditsLeft: p.credits_left - 1, minutes: PASS_EXTEND_MIN, passId: p.id };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

// ---------- Yönetici ----------

export async function adminPassStats() {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const sum = async (since: number, real: boolean) =>
    one<{ n: number; revenue: string | null }>(
      `SELECT COUNT(*) n, SUM(amount_try) revenue FROM passes WHERE created_at >= ? AND provider ${real ? "= 'paddle'" : "<> 'paddle'"} AND replaced_by IS NULL`,
      [since],
    );
  const [today, month, all, testAll] = await Promise.all([sum(now - day, true), sum(now - 30 * day, true), sum(0, true), sum(0, false)]);
  const usesToday = await one<{ n: number }>("SELECT COUNT(*) n FROM pass_uses WHERE created_at >= ?", [now - day]);
  const usesAll = await one<{ n: number }>("SELECT COUNT(*) n FROM pass_uses");
  const left = await one<{ n: number | null }>("SELECT SUM(credits_left) n FROM passes WHERE status = 'active'");
  const num = (x?: { n: number; revenue: string | null }) => ({ count: Number(x?.n ?? 0), revenue: Number(x?.revenue ?? 0) });
  return {
    testMode: config.pass.testMode,
    today: num(today),
    month: num(month),
    all: num(all),
    test: num(testAll),
    usesToday: Number(usesToday?.n ?? 0),
    usesAll: Number(usesAll?.n ?? 0),
    creditsOutstanding: Number(left?.n ?? 0),
  };
}

export async function adminListPasses(limit = 200) {
  const list = await rows<PassRow & { uses: number; last_use: number | null }>(
    `SELECT p.*, (SELECT COUNT(*) FROM pass_uses u WHERE u.pass_id = p.id) uses,
            (SELECT MAX(created_at) FROM pass_uses u WHERE u.pass_id = p.id) last_use
     FROM passes p ORDER BY p.created_at DESC LIMIT ?`,
    [limit],
  );
  return list.map((p) => ({
    id: p.id,
    hint: p.hint,
    packageId: p.package_id,
    credits: p.credits,
    creditsLeft: p.credits_left,
    amountTry: Number(p.amount_try),
    provider: p.provider,
    providerRef: p.provider_ref,
    status: p.status,
    replaced: !!p.replaced_by,
    ip: p.ip,
    createdAt: Number(p.created_at),
    uses: Number(p.uses),
    lastUse: p.last_use == null ? null : Number(p.last_use),
  }));
}

export async function adminPassUses(passId: string) {
  return (
    await rows<{ room_id: string; room_name: string; nickname: string; ip: string; created_at: number }>(
      "SELECT room_id, room_name, nickname, ip, created_at FROM pass_uses WHERE pass_id = ? ORDER BY created_at DESC LIMIT 100",
      [passId],
    )
  ).map((u) => ({ roomId: u.room_id, roomName: u.room_name, nickname: u.nickname, ip: u.ip, at: Number(u.created_at) }));
}

export async function adminRevokePass(id: string) {
  const r = await exec("UPDATE passes SET status = 'revoked' WHERE id = ? AND status = 'active' AND credits_left > 0", [id]);
  return r.affectedRows > 0;
}

/** Kod kaybolduysa ya da sızdıysa: eskisini iptal eder, kalan haklarla yeni kod üretir. */
export async function adminReissuePass(id: string, ip: string) {
  const p = await one<PassRow>("SELECT * FROM passes WHERE id = ?", [id]);
  if (!p) throw new PassError("Pass bulunamadı.");
  if (p.status !== "active") throw new PassError("Bu kod zaten iptal edilmiş.");
  if (p.credits_left <= 0) throw new PassError("Bu kodun hakkı bitmiş; yenilenecek bir şey yok.");
  const pkg = findPackage(p.package_id) ?? { id: p.package_id, credits: p.credits, priceTry: 0, label: p.package_id };
  const fresh = await createPass({ pkg, provider: "admin", providerRef: `reissue:${p.id}`, ip, credits: p.credits_left, amountTry: 0 });
  await exec("UPDATE passes SET status = 'revoked', replaced_by = ? WHERE id = ?", [fresh.id, p.id]);
  return fresh;
}

// ---------- Herkese açık API ----------

const fail = (res: Response, status: number, error: string) => res.status(status).json({ ok: false, error });

export function passRouter() {
  const r = express.Router();
  r.use(express.json({ limit: "4kb" }));
  r.use((_req, res, nxt) => {
    res.setHeader("Cache-Control", "no-store");
    nxt();
  });
  const ah = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch((err) => (err instanceof PassError ? fail(res, 400, err.message) : next(err)));

  r.get("/config", (_req, res) =>
    res.json({
      ok: true,
      data: {
        testMode: config.pass.testMode,
        packages: PASS_PACKAGES,
        extendMin: PASS_EXTEND_MIN,
        maxAheadMin: PASS_MAX_AHEAD_MIN,
      },
    }),
  );

  // Test modu satın alma: gerçek ödeme yok, kod hemen üretilir. Ödeme sağlayıcısı entegrasyonu bu sürümde yok.
  r.post(
    "/test-purchase",
    ah(async (req, res) => {
      if (!config.pass.testMode) return fail(res, 404, "Bulunamadı.");
      const ip = clientIp(req.socket.remoteAddress, req.headers);
      if (!buyLimiter.allow(ip)) return fail(res, 429, "Çok fazla deneme yaptın. Biraz bekle.");
      const pkg = findPackage(req.body?.packageId);
      if (!pkg) return fail(res, 400, "Paket bulunamadı.");
      const pass = await createPass({ pkg, provider: "test", providerRef: `test_${newId()}`, ip });
      await logActivity({ event: "pass_buy", ip, port: req.socket.remotePort ?? null, userAgent: req.get("user-agent") ?? null, refId: pass.id, detail: `test ${pkg.label} ${pkg.priceTry} TL` });
      res.json({ ok: true, data: { code: pass.code, credits: pass.credits, packageId: pkg.id } });
    }),
  );

  r.post(
    "/check",
    ah(async (req, res) => {
      const info = await checkPass(req.body?.code, clientIp(req.socket.remoteAddress, req.headers));
      res.json({ ok: true, data: info });
    }),
  );

  return r;
}
