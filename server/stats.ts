import { exec, rows } from "./db";
import type { UsageStats } from "../lib/shared/types";

/**
 * Kullanım istatistikleri (KVKK: kişisel veri İÇERMEZ).
 *
 * activity_logs'taki olaylar her saat günlük TOPLAM sayılara çevrilip daily_stats tablosuna yazılır.
 * Panel yalnızca bu tablodan okur: IP, takma ad, oda kimliği gibi hiçbir alan buraya taşınmaz.
 * Saatlik yoğunluk için yalnızca "o saatte kaç katılım oldu" sayısı tutulur (metric = "h:07").
 *
 * Gün sınırı Türkiye saatine göre (UTC+3, yaz saati yok).
 */

/** Panelde gösterilen olaylar ve adları */
export const STAT_EVENTS = {
  room_create: "Oda kuruldu",
  room_join: "Odaya katılım",
  message: "Mesaj",
  upload: "Dosya yükleme",
  voice_join: "Sesli kanal",
  screen_share: "Ekran paylaşımı",
  ai_ask: "Asistan sorusu",
  poll_create: "Anket",
  exam_start: "Deneme sınavı",
  note_add: "Not defteri",
  share_create: "Not paylaşımı",
  doc_open: "Ortak belge",
  room_extend: "Pass ile uzatma",
  feedback: "Geri bildirim",
} as const;
export type StatEvent = keyof typeof STAT_EVENTS;

const TR = "INTERVAL 3 HOUR";
const EVENTS = Object.keys(STAT_EVENTS);

/** Son `days` günün sayılarını (bugün dahil) ham kayıtlardan yeniden hesaplar. */
async function rollup(days: number) {
  const since = `DATE(UTC_TIMESTAMP() + ${TR}) - INTERVAL ${Math.max(0, days - 1)} DAY`;
  await exec(
    `REPLACE INTO daily_stats (day, metric, n)
     SELECT DATE(created_at + ${TR}) d, event, COUNT(*)
       FROM activity_logs
      WHERE event IN (?) AND created_at >= ${since} - ${TR}
      GROUP BY d, event`,
    [EVENTS],
  );
  await exec(
    `REPLACE INTO daily_stats (day, metric, n)
     SELECT DATE(created_at + ${TR}) d, CONCAT('h:', LPAD(HOUR(created_at + ${TR}), 2, '0')) h, COUNT(*)
       FROM activity_logs
      WHERE event = 'room_join' AND created_at >= ${since} - ${TR}
      GROUP BY d, h`,
  );
}

export function startStats() {
  const run = (days: number) => rollup(days).catch((err) => console.error("[istatistik] hata:", err));
  // Tablo boşsa (ilk kurulum) geçmiş 400 günü bir kez doldurur; sonra her açılışta ve her saat son 2 gün
  void rows<{ n: number }>("SELECT COUNT(*) n FROM daily_stats")
    .then(([r]) => run(Number(r?.n) ? 2 : 400))
    .catch((err) => console.error("[istatistik] hata:", err));
  setInterval(() => void run(2), 60 * 60 * 1000).unref();
}


const ymd = (d: Date) => d.toISOString().slice(0, 10);

export async function usageStats(days: number): Promise<UsageStats> {
  // Bugünün son hâli için önce hızlı bir güncelleme
  await rollup(1);
  const list = await rows<{ day: string | Date; metric: string; n: number }>(
    `SELECT day, metric, n FROM daily_stats WHERE day >= DATE(UTC_TIMESTAMP() + ${TR}) - INTERVAL ? DAY`,
    [days - 1],
  );
  const key = (d: string | Date) => (typeof d === "string" ? d.slice(0, 10) : ymd(new Date(d.getTime() - d.getTimezoneOffset() * 60000)));

  // Gün listesi: veri olmayan günler de 0 olarak görünsün
  const today = new Date(Date.now() + 3 * 3600_000);
  const byDay = new Map<string, { rooms: number; joins: number }>();
  for (let i = days - 1; i >= 0; i--) byDay.set(ymd(new Date(today.getTime() - i * 86400_000)), { rooms: 0, joins: 0 });

  const totals = new Map<string, number>();
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  for (const r of list) {
    const d = key(r.day);
    const n = Number(r.n);
    if (r.metric.startsWith("h:")) {
      const dow = (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7;
      heat[dow][Number(r.metric.slice(2))] += n;
      continue;
    }
    totals.set(r.metric, (totals.get(r.metric) ?? 0) + n);
    const slot = byDay.get(d);
    if (slot && r.metric === "room_create") slot.rooms += n;
    if (slot && r.metric === "room_join") slot.joins += n;
  }

  return {
    days: [...byDay].map(([day, v]) => ({ day, ...v })),
    totals: (Object.keys(STAT_EVENTS) as StatEvent[])
      .map((metric) => ({ metric, label: STAT_EVENTS[metric], n: totals.get(metric) ?? 0 }))
      .sort((a, b) => b.n - a.n),
    heat,
    updatedAt: Date.now(),
  };
}
