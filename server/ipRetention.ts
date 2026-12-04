import fs from "node:fs/promises";
import { config } from "./config";
import { exec, rows } from "./db";

/**
 * Eski kayıtlardaki IP adreslerini siler (KVKK: kişisel veri gerektiği kadar tutulur).
 * Kayıtlar silinmez; yalnızca IP alanı boş dizgeye ("") çevrilir. Panel bunu "IP silindi" diye gösterir.
 *
 * Silinmeyenler (hâlâ işe yarar):
 *  - süresi dolmamış / kaldırılmamış engeller
 *  - incelenmeyi bekleyen bildirimler
 *  - hakkı kalan Pass kodları ve son kullanımı yakın olanlar
 *
 * Geri bildirimler ise 1 yıl sonra tamamen silinir.
 * Aktivite kayıtlarında IP ile birlikte port, tarayıcı bilgisi ve takma ad da silinir;
 * kayıtların kendisi 2 yıl sonra tamamen silinir. İncelenmiş bildirimler (içerik ve dosyasıyla) 2 yıl sonra silinir.
 */

const DAY = 24 * 60 * 60 * 1000;
const BATCH = 5000;
/** Geri bildirimlerin saklanma süresi (aydınlatma metninde yazan süre) */
export const FEEDBACK_RETENTION_DAYS = 365;
/** Aktivite kayıtları ve incelenmiş bildirimlerin tamamen silindiği süre (aydınlatma metninde yazan süre) */
export const RECORD_RETENTION_DAYS = 730;

/** Büyük tabloları kilitlememek için küçük parçalarla günceller. */
async function inBatches(sql: string, params: unknown[]) {
  let total = 0;
  for (;;) {
    const r = await exec(`${sql} LIMIT ${BATCH}`, params);
    total += r.affectedRows;
    if (r.affectedRows < BATCH) return total;
  }
}

/** İncelenmiş ve 2 yıldan eski bildirimleri, saklanan dosya kopyalarıyla birlikte siler. */
async function deleteOldReports() {
  const cutoff = Date.now() - RECORD_RETENTION_DAYS * DAY;
  const list = await rows<{ id: string; attachment_path: string | null }>(
    `SELECT id, attachment_path FROM reports WHERE status = 'reviewed' AND reviewed_at IS NOT NULL AND reviewed_at < ? LIMIT ${BATCH}`,
    [cutoff],
  );
  for (const r of list) {
    if (r.attachment_path) await fs.rm(r.attachment_path, { force: true }).catch(() => {});
    await exec("DELETE FROM reports WHERE id = ?", [r.id]);
  }
  return list.length;
}

export async function purgeOldIps() {
  const days = config.ipRetentionDays;
  const cutoff = Date.now() - days * DAY;
  const counts = {
    // Aktivite kayıtları: created_at DATETIME (UTC)
    logs: await inBatches(
      `UPDATE activity_logs SET ip = '', port = NULL, user_agent = NULL, nickname = NULL
       WHERE ip <> '' AND created_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY`,
      [days],
    ),
    logsDeleted: await inBatches("DELETE FROM activity_logs WHERE created_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY", [RECORD_RETENTION_DAYS]),
    reportsDeleted: await deleteOldReports(),
    reports: await inBatches(
      `UPDATE reports SET reporter_ip = '', reported_ip = IF(reported_ip IS NULL, NULL, '')
       WHERE status = 'reviewed' AND reporter_ip <> '' AND created_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY`,
      [days],
    ),
    // IPv4'te ban_key IP'nin kendisi olduğu için o da temizlenir; boş anahtar hiçbir ziyaretçiyle eşleşmez
    bans: await inBatches(
      `UPDATE global_bans SET ip = '', ban_key = '' WHERE ip <> ''
       AND ((revoked_at IS NOT NULL AND revoked_at < ?) OR (until IS NOT NULL AND until < ?))`,
      [cutoff, cutoff],
    ),
    passUses: await inBatches("UPDATE pass_uses SET ip = '', nickname = '' WHERE ip <> '' AND created_at < ?", [cutoff]),
    // Pass: yalnızca bitmiş ya da iptal edilmiş ve son hareketi saklama süresinden eski olanlar
    passes: await inBatches(
      `UPDATE passes p SET p.ip = '' WHERE p.ip <> '' AND p.created_at < ?
       AND (p.status = 'revoked' OR p.credits_left = 0)
       AND NOT EXISTS (SELECT 1 FROM pass_uses u WHERE u.pass_id = p.id AND u.created_at >= ?)`,
      [cutoff, cutoff],
    ),
    // Geri bildirim: IP diğer kayıtlarla aynı sürede silinir, kaydın kendisi 1 yıl sonra tamamen silinir
    feedbackIps: await inBatches("UPDATE feedback SET ip = '' WHERE ip <> '' AND created_at < ?", [cutoff]),
    feedbackDeleted: await inBatches("DELETE FROM feedback WHERE created_at < ?", [Date.now() - FEEDBACK_RETENTION_DAYS * DAY]),
  };
  const sum = Object.values(counts).reduce((a, b) => a + b, 0);
  if (sum > 0) console.log(`[ip-saklama] ${days} günden eski ${sum} kayıtta IP silindi`, counts);
  return counts;
}

export function startIpRetention() {
  const run = () => purgeOldIps().catch((err) => console.error("[ip-saklama] hata:", err));
  void run();
  setInterval(run, 6 * 60 * 60 * 1000).unref();
}
