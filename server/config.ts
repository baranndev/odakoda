import "dotenv/config";
import path from "node:path";

function int(name: string, fallback: number) {
  const v = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export const config = {
  dev: process.env.NODE_ENV !== "production",
  port: int("PORT", 3000),
  db: {
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: int("DB_PORT", 3306),
    user: process.env.DB_USER ?? "root",
    password: process.env.DB_PASSWORD ?? "",
    database: process.env.DB_NAME ?? "odakoda",
  },
  roomLifetimeMs: int("ROOM_LIFETIME_MINUTES", 30) * 60 * 1000,
  roomMaxMembers: int("ROOM_MAX_MEMBERS", 10),
  uploadMaxMb: int("UPLOAD_MAX_MB", 50),
  livekit: {
    /** Tarayıcının bağlanacağı adres (ws:// veya wss://) */
    url: process.env.LIVEKIT_URL ?? "ws://localhost:7880",
    apiKey: process.env.LIVEKIT_API_KEY ?? "devkey",
    apiSecret: process.env.LIVEKIT_API_SECRET ?? "secret",
  },
  ai: {
    /** Google Gemini API anahtarı: yalnızca sunucuda durur, tarayıcıya asla gönderilmez */
    apiKey: process.env.GEMINI_API_KEY ?? "",
    model: process.env.AI_MODEL || "gemini-3.8-flash",
    enabled: (process.env.AI_ENABLED ?? "true") !== "false",
    /** Bir odada sorulabilecek en fazla soru (kapsam dışı sorular sayılmaz) */
    roomQuota: int("AI_ROOM_QUOTA", 20),
    /** Bir IP adresinden günde en fazla soru */
    dailyPerIp: int("AI_DAILY_PER_IP", 40),
  },
  admin: {
    username: process.env.ADMIN_USERNAME ?? "",
    /** scrypt özeti: `npm run admin:sifre` ile oluşturulur; düz şifre hiçbir yerde tutulmaz */
    passwordHash: process.env.ADMIN_PASSWORD_HASH ?? "",
    sessionHours: int("ADMIN_SESSION_HOURS", 12),
    /** İki adımlı doğrulama (TOTP) gizli anahtarı, base32. Boşsa 2FA kapalı. `npm run admin:2fa` doldurur. */
    totpSecret: (process.env.ADMIN_TOTP_SECRET ?? "").trim(),
    /** Tek kullanımlık yedek kodların SHA-256 özetleri (virgülle ayrılmış) */
    backupCodeHashes: (process.env.ADMIN_BACKUP_CODES ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[0-9a-f]{64}$/.test(s)),
  },
  pass: {
    /** Test modu: gerçek ödeme alınmaz, "Öde" butonu doğrudan kod üretir. Canlıda false yapılmalı. */
    testMode: (process.env.PASS_TEST_MODE ?? (process.env.NODE_ENV !== "production" ? "true" : "false")) === "true",
  },
  /** Bu kadar günden eski kayıtlardaki IP adresleri silinir (kayıt kalır). 5651 sayılı kanun en az 1 yıl ister. */
  ipRetentionDays: Math.max(365, int("IP_RETENTION_DAYS", 365)),
  storageDir: path.resolve(process.cwd(), "storage"),
  /** Aylık giden trafik uyarı eşikleri (TB). Barındırma paketindeki kotaya göre ayarlanır. */
  traffic: {
    warnTb: int("TRAFFIC_WARN_TB", 15),
    critTb: int("TRAFFIC_CRIT_TB", 19),
    quotaTb: int("TRAFFIC_QUOTA_TB", 20),
  },
};

export const uploadsDir = path.join(config.storageDir, "uploads");
export const reportsDir = path.join(config.storageDir, "reports");
/** Paylaşılan not PDF'leri (odadan bağımsız, 7 gün sonra silinir) */
export const sharesDir = path.join(config.storageDir, "shares");
