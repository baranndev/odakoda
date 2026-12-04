import { exec, one, rows } from "./db";
import { newId } from "./util";

/**
 * Site geneli IP engeli (yönetici paneli). Oda içi engelden (room_bans) ayrıdır:
 * engellenen adres hiçbir odaya giremez, oda kuramaz, dosya yükleyemez, asistan kullanamaz.
 *
 * IPv6 adresleri kişiye kolayca yeni adres verebildiği için engel /64 bloğuna uygulanır.
 */

/** Engel anahtarı: IPv4 olduğu gibi, IPv6 için ilk 4 blok (/64). */
export function banKey(ip: string) {
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const full = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t].map((g) => g.toLowerCase().replace(/^0+(?=.)/, ""));
  return full.slice(0, 4).join(":") + "::/64";
}

export interface BanInfo {
  id: string;
  ip: string;
  key: string;
  until: number | null;
  reason: string;
  reportId: string | null;
  createdAt: number;
}

type BanRow = { id: string; ip: string; ban_key: string; until: number | null; reason: string; report_id: string | null; created_at: number };
const toBan = (r: BanRow): BanInfo => ({ id: r.id, ip: r.ip, key: r.ban_key, until: r.until, reason: r.reason, reportId: r.report_id, createdAt: r.created_at });

// Her mesajda veritabanına gitmemek için kısa önbellek
const cache = new Map<string, { ban: BanInfo | null; at: number }>();
const CACHE_MS = 5000;

/** Adres şu an engelli mi? Engelliyse engel bilgisini döner. */
export async function activeBan(ip: string): Promise<BanInfo | null> {
  if (!ip || ip === "unknown") return null;
  const key = banKey(ip);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.ban && (hit.ban.until === null || hit.ban.until > Date.now()) ? hit.ban : null;
  const r = await one<BanRow>(
    `SELECT * FROM global_bans WHERE ban_key = ? AND revoked_at IS NULL AND (until IS NULL OR until > ?)
      ORDER BY until IS NULL DESC, until DESC LIMIT 1`,
    [key, Date.now()],
  );
  const ban = r ? toBan(r) : null;
  cache.set(key, { ban, at: Date.now() });
  return ban;
}

export async function addBan(ip: string, durationMs: number | null, reason: string, reportId: string | null) {
  const id = newId();
  const key = banKey(ip);
  const until = durationMs === null ? null : Date.now() + durationMs;
  await exec(
    "INSERT INTO global_bans (id, ip, ban_key, until, reason, report_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, ip, key, until, reason.slice(0, 300), reportId, Date.now()],
  );
  cache.delete(key);
  return { id, key, until };
}

export async function revokeBan(id: string) {
  const r = await one<BanRow>("SELECT * FROM global_bans WHERE id = ?", [id]);
  if (!r) return false;
  await exec("UPDATE global_bans SET revoked_at = ? WHERE id = ?", [Date.now(), id]);
  cache.delete(r.ban_key);
  return true;
}

export async function listActiveBans() {
  const list = await rows<BanRow>(
    "SELECT * FROM global_bans WHERE revoked_at IS NULL AND (until IS NULL OR until > ?) ORDER BY created_at DESC LIMIT 500",
    [Date.now()],
  );
  return list.map(toBan);
}

/** Kullanıcıya gösterilecek engel mesajı */
export function banMessage(b: BanInfo) {
  const until = b.until
    ? new Date(b.until).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
    : null;
  return until
    ? `Bu bağlantıdan Odakoda'ya erişim ${until} tarihine kadar engellendi.`
    : "Bu bağlantıdan Odakoda'ya erişim kalıcı olarak engellendi.";
}
