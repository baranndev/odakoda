// Yönetici paneli için iki adımlı doğrulamayı (Google Authenticator / Authy / 1Password) kurar.
// Kullanım:
//   npm run admin:2fa              → yeni gizli anahtar + QR + 10 yedek kod (eskiler geçersiz olur)
//   npm run admin:2fa -- --yedek   → yalnızca yedek kodları yeniler
//   npm run admin:2fa -- --kapat   → 2FA'yı kapatır (acil durum: telefon ve yedek kodlar kayıpsa)
// Gizli anahtar .env'e yazılır; yedek kodların yalnızca SHA-256 özetleri saklanır, kendileri bir kez gösterilir.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import dotenv from "dotenv";
import qrcode from "qrcode-terminal";

const envPath = path.resolve(process.cwd(), ".env");
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ISSUER = "Odakoda";

const fail = (msg) => {
  console.error(`\n  ✖ ${msg}\n`);
  process.exit(1);
};

// Tek arayüz: soru başına yeni readline açmak, hızlı/aktarılan girdide satır kaybettirir
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const lines = rl[Symbol.asyncIterator]();
async function ask(question) {
  process.stdout.write(question);
  const { value, done } = await lines.next();
  if (done) fail("Girdi kesildi, hiçbir şey kaydedilmedi.");
  return value;
}
process.on("exit", () => rl.close());

function setEnv(text, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  return re.test(text) ? text.replace(re, () => line) : text.replace(/\s*$/, "\n") + line + "\n";
}

function base32Encode(buf) {
  let bits = 0, value = 0, out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(s) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotp(key, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", key).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  return ((h.readUInt32BE(off) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

const verify = (secret, code) => {
  const step = Math.floor(Date.now() / 30000);
  const key = base32Decode(secret);
  return [step - 1, step, step + 1].some((c) => hotp(key, c) === code);
};

/** 10 karakterli, okunaklı yedek kod: XXXXX-XXXXX (karışan 0/O, 1/I harfleri yok) */
function backupCodes(n = 10) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: n }, () => {
    const raw = Array.from(crypto.randomBytes(10), (b) => chars[b % chars.length]).join("");
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}
const hashCode = (c) => crypto.createHash("sha256").update(c.toUpperCase().replace(/[\s-]/g, "")).digest("hex");

function printBackupCodes(codes) {
  console.log("\n  Yedek kodlar (her biri bir kez kullanılabilir; telefon kaybolursa giriş için):\n");
  for (let i = 0; i < codes.length; i += 2) console.log(`     ${codes[i]}     ${codes[i + 1] ?? ""}`);
  console.log("\n  ⚠ Bunları şimdi şifre yöneticine ya da kâğıda kaydet. Bir daha gösterilmeyecek.");
}

let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
const current = dotenv.parse(env);
const mode = process.argv.includes("--kapat") ? "off" : process.argv.includes("--yedek") ? "backup" : "setup";

console.log("\n  Odakoda · Yönetici iki adımlı doğrulama\n");

if (mode === "off") {
  const a = (await ask("  2FA kapatılsın mı? Panel yalnızca şifreyle açılır hâle gelir. (evet/hayır): ")).trim().toLowerCase();
  if (a !== "evet") fail("İptal edildi.");
  env = setEnv(env, "ADMIN_TOTP_SECRET", "");
  env = setEnv(env, "ADMIN_BACKUP_CODES", "");
  fs.writeFileSync(envPath, env);
  console.log("\n  ✓ 2FA kapatıldı. Sunucuyu yeniden başlat. Mümkün olan en kısa sürede tekrar aç.\n");
  process.exit(0);
}

if (mode === "backup") {
  if (!current.ADMIN_TOTP_SECRET) fail("2FA henüz kurulmamış. Önce `npm run admin:2fa` çalıştır.");
  const codes = backupCodes();
  env = setEnv(env, "ADMIN_BACKUP_CODES", codes.map(hashCode).join(","));
  fs.writeFileSync(envPath, env);
  printBackupCodes(codes);
  console.log("\n  ✓ Yeni yedek kodlar kaydedildi, eskiler geçersiz. Sunucuyu yeniden başlat.\n");
  process.exit(0);
}

if (!current.ADMIN_USERNAME) fail("Önce yönetici hesabını oluştur: npm run admin:sifre");
if (current.ADMIN_TOTP_SECRET) {
  const a = (await ask("  2FA zaten kurulu. Yeniden kurarsan telefondaki eski kayıt çalışmaz. Devam? (evet/hayır): "))
    .trim()
    .toLowerCase();
  if (a !== "evet") fail("İptal edildi.");
}

const secret = base32Encode(crypto.randomBytes(20)); // 160 bit, RFC 4226 önerisi
const label = encodeURIComponent(`${ISSUER}:${current.ADMIN_USERNAME}`);
const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${ISSUER}&algorithm=SHA1&digits=6&period=30`;

console.log("  1) Google Authenticator'da + → \"QR kodu tara\" ile aşağıdaki kodu okut:\n");
qrcode.generate(uri, { small: true }, (q) => console.log(q.replace(/^/gm, "     ")));
console.log(`  QR okumuyorsa elle gir → Anahtar: ${secret.match(/.{1,4}/g).join(" ")}  (zamana dayalı)\n`);

// Kendini kilitlememen için: uygulamadaki kod doğrulanmadan hiçbir şey kaydedilmez
for (let tries = 0; ; tries++) {
  const code = (await ask("  2) Uygulamada görünen 6 haneli kodu yaz: ")).replace(/\s/g, "");
  if (verify(secret, code)) break;
  if (tries >= 2) fail("Kod üç kez tutmadı, hiçbir şey kaydedilmedi. Telefonun saatinin otomatik olduğundan emin ol ve tekrar dene.");
  console.log("     Kod tutmadı, tekrar dene.");
}

const codes = backupCodes();
env = setEnv(env, "ADMIN_TOTP_SECRET", secret);
env = setEnv(env, "ADMIN_BACKUP_CODES", codes.map(hashCode).join(","));
fs.writeFileSync(envPath, env);
printBackupCodes(codes);
console.log("\n  ✓ 2FA açıldı. Sunucu yeniden başlayınca girişte kod sorulacak.\n");
process.exit(0);
