// Yönetici hesabını oluşturur / şifresini değiştirir.
// Kullanım: npm run admin:sifre
// Şifre ekrana yazılmaz ve hiçbir yerde düz metin olarak tutulmaz; .env'e yalnızca scrypt özeti yazılır.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const envPath = path.resolve(process.cwd(), ".env");

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(question);
        else if (s.includes("\n") || s.includes("\r")) rl.output.write("\n");
        else rl.output.write("*".repeat(s.length));
      };
    }
    rl.question(question, (a) => {
      rl.close();
      resolve(a);
    });
  });
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const N = 16384, r = 8, p = 1;
  const key = crypto.scryptSync(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

function setEnv(text, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  return re.test(text) ? text.replace(re, () => line) : text.replace(/\s*$/, "\n") + line + "\n";
}

const fail = (msg) => {
  console.error(`\n  ✖ ${msg}\n`);
  process.exit(1);
};

console.log("\n  Odakoda · Yönetici hesabı\n");
const username = (await ask("  Kullanıcı adı: ")).trim();
if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) fail("Kullanıcı adı 3-32 karakter olmalı (harf, rakam, . _ -).");
const pw = await ask("  Şifre (en az 12 karakter): ", true);
if (pw.length < 12) fail("Şifre en az 12 karakter olmalı.");
const pw2 = await ask("  Şifre (tekrar): ", true);
if (pw !== pw2) fail("Şifreler aynı değil.");

let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
env = setEnv(env, "ADMIN_USERNAME", username);
env = setEnv(env, "ADMIN_PASSWORD_HASH", hashPassword(pw));
fs.writeFileSync(envPath, env);
console.log("\n  ✓ Kaydedildi. Sunucu yeniden başlayınca /admin/login adresinden giriş yapabilirsin.\n");
