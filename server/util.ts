import crypto from "node:crypto";
import net from "node:net";
import { customAlphabet } from "nanoid";

// Karışıklık yaratan karakterler (0/o, 1/l/i) çıkarıldı: link ve kod olarak paylaşılması kolay.
export const newRoomId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 8);
export const newId = customAlphabet("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", 20);
export const newToken = customAlphabet("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", 40);

export function sha256(input: string | Buffer) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function normalizeIp(ip: string | undefined | null) {
  if (!ip) return "unknown";
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

/** Cloudflare Tunnel arkasında çalışılıyor mu (.env: TRUST_CF_TUNNEL=1) */
const TRUST_CF_TUNNEL = process.env.TRUST_CF_TUNNEL === "1";

/**
 * İsteği yapan kişinin IP'si. Cloudflare Tunnel arkasında her istek bu makineden (cloudflared) gelir;
 * gerçek adres CF-Connecting-IP başlığındadır. Başlığa yalnızca ayar açıkken ve istek gerçekten bu
 * makineden geldiyse güvenilir: dışarıdan doğrudan bağlanan biri başlığı uydurup başka IP'ye bürünemez.
 */
export function clientIp(peer: string | undefined | null, headers: Record<string, string | string[] | undefined>) {
  const ip = normalizeIp(peer);
  if (TRUST_CF_TUNNEL && (ip === "127.0.0.1" || ip === "::1")) {
    const h = headers["cf-connecting-ip"];
    const v = typeof h === "string" ? h.trim() : "";
    if (net.isIP(v)) return normalizeIp(v);
  }
  return ip;
}

/** Kontrol karakterlerini temizler, boşlukları sadeleştirir. */
export function cleanText(v: unknown, max: number) {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
}

export function cleanLine(v: unknown, max: number) {
  return cleanText(v, max * 2).replace(/\s+/g, " ").slice(0, max);
}

/** Basit kayan pencere hız sınırlayıcı. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private limit: number, private windowMs: number) {}

  allow(key: string) {
    const now = Date.now();
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (arr.length >= this.limit) {
      this.hits.set(key, arr);
      return false;
    }
    arr.push(now);
    this.hits.set(key, arr);
    return true;
  }

  /** Bir sonraki isteğe izin verilene kadar kalan süre (ms). */
  retryAfterMs(key: string) {
    const now = Date.now();
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (arr.length < this.limit) return 0;
    return Math.max(0, arr[arr.length - this.limit] + this.windowMs - now);
  }

  sweep() {
    const now = Date.now();
    for (const [k, arr] of this.hits) {
      const fresh = arr.filter((t) => now - t < this.windowMs);
      if (fresh.length) this.hits.set(k, fresh);
      else this.hits.delete(k);
    }
  }
}
