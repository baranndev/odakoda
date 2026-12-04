import crypto from "node:crypto";

/**
 * RFC 6238 TOTP (Google Authenticator, Authy, 1Password vb. ile uyumlu):
 * HMAC-SHA1, 30 saniyelik adım, 6 hane. Ek bağımlılık yok.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_STEP_SEC = 30;

export function base32Decode(input: string) {
  const clean = input.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("Geçersiz base32 karakteri");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function hotp(key: Buffer, counter: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", key).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = (h.readUInt32BE(off) & 0x7fffffff) % 1_000_000;
  return bin.toString().padStart(6, "0");
}

/**
 * Kodu doğrular; geçerliyse eşleşen zaman adımını (counter) döner, değilse null.
 * ±1 adım (≈30 sn) saat kayması tolere edilir. Tekrar kullanım denetimi çağıranın işidir.
 */
export function verifyTotp(secretBase32: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secretBase32);
  const step = Math.floor(now / 1000 / TOTP_STEP_SEC);
  const given = Buffer.from(code);
  let match: number | null = null;
  // Zamanlama sızıntısı olmasın diye üç adımın hepsi her seferinde denenir
  for (const c of [step - 1, step, step + 1]) {
    if (crypto.timingSafeEqual(Buffer.from(hotp(key, c)), given)) match = c;
  }
  return match;
}

/** Yedek kod: boşluk/tire yok sayılır, büyük harfe çevrilir, SHA-256 özeti karşılaştırılır. */
export const normalizeBackupCode = (code: string) => code.toUpperCase().replace(/[\s-]/g, "");
