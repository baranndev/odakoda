import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { config } from "./config";
import { exec, one } from "./db";
import type { ServerHealth } from "../lib/shared/types";

/**
 * Sunucu sağlığı: CPU, bellek, disk, veritabanı, aylık trafik. Kişisel veri içermez.
 *
 * Aylık trafik (Linux): /proc/net/dev sayaçları 10 dakikada bir okunur ve ay boyunca biriktirilir.
 * Sayaçlar yeniden başlatmada sıfırlanır; bu yüzden fark alınarak toplanır ve site_settings'e yazılır
 * (uygulama yeniden başlasa da ay toplamı kaybolmaz). Ay değişince sıfırlanır.
 */

// ---------- CPU kullanımı (iki örnek arası fark) ----------
type CpuSnap = { idle: number; total: number };
const cpuSnap = (): CpuSnap =>
  os.cpus().reduce(
    (a, c) => {
      const t = c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
      return { idle: a.idle + c.times.idle, total: a.total + t };
    },
    { idle: 0, total: 0 },
  );
let lastCpu = cpuSnap();
let cpuPct: number | null = null;
setInterval(() => {
  const now = cpuSnap();
  const dt = now.total - lastCpu.total;
  if (dt > 0) cpuPct = Math.round((1 - (now.idle - lastCpu.idle) / dt) * 1000) / 10;
  lastCpu = now;
}, 5000).unref();

// ---------- Klasör boyutu (5 dakikalık önbellek) ----------
let storageCache = { at: 0, bytes: 0 };
async function dirSize(dir: string): Promise<number> {
  let total = 0;
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else if (e.isFile()) total += (await fsp.stat(p).catch(() => null))?.size ?? 0;
  }
  return total;
}
async function storageBytes() {
  if (Date.now() - storageCache.at > 5 * 60_000) storageCache = { at: Date.now(), bytes: await dirSize(config.storageDir) };
  return storageCache.bytes;
}

// ---------- Aylık trafik ----------
const TRAFFIC_KEY = "traffic";
type TrafficState = { month: string; tx: number; rx: number; lastTx: number; lastRx: number; since: number };
const monthOf = (t = Date.now()) => new Date(t + 3 * 3600_000).toISOString().slice(0, 7); // Türkiye saati

/** Linux: tüm fiziksel arayüzlerin (lo hariç) toplam alınan/gönderilen bayt sayısı */
function readNetDev(): { rx: number; tx: number } | null {
  if (process.platform !== "linux") return null;
  try {
    const lines = fs.readFileSync("/proc/net/dev", "utf8").split("\n").slice(2);
    let rx = 0;
    let tx = 0;
    for (const l of lines) {
      const [name, rest] = l.split(":");
      if (!rest) continue;
      const iface = name.trim();
      if (iface === "lo" || /^(docker|veth|br-|virbr)/.test(iface)) continue;
      const f = rest.trim().split(/\s+/).map(Number);
      rx += f[0];
      tx += f[8];
    }
    return { rx, tx };
  } catch {
    return null;
  }
}

let traffic: TrafficState | null = null;

async function sampleTraffic() {
  const cur = readNetDev();
  if (!cur) return;
  const month = monthOf();
  if (!traffic) {
    const row = await one<{ v: string }>("SELECT v FROM site_settings WHERE k = ?", [TRAFFIC_KEY]).catch(() => undefined);
    traffic = row ? (JSON.parse(row.v) as TrafficState) : { month, tx: 0, rx: 0, lastTx: cur.tx, lastRx: cur.rx, since: Date.now() };
  }
  if (traffic.month !== month) traffic = { month, tx: 0, rx: 0, lastTx: cur.tx, lastRx: cur.rx, since: Date.now() };
  // Sayaç geriye gittiyse sunucu yeniden başlamıştır: o andan itibaren sayılır
  traffic.tx += cur.tx >= traffic.lastTx ? cur.tx - traffic.lastTx : cur.tx;
  traffic.rx += cur.rx >= traffic.lastRx ? cur.rx - traffic.lastRx : cur.rx;
  traffic.lastTx = cur.tx;
  traffic.lastRx = cur.rx;
  await exec("REPLACE INTO site_settings (k, v, updated_at) VALUES (?, ?, ?)", [TRAFFIC_KEY, JSON.stringify(traffic), Date.now()]);
}

export function startHealth() {
  const run = () => sampleTraffic().catch((err) => console.error("[trafik] hata:", err));
  void run();
  setInterval(run, 10 * 60_000).unref();
}

/** Ay toplamı eşiği geçti mi (genel bakış uyarısı için) */
export function trafficLevel(): "ok" | "warn" | "crit" {
  if (!traffic) return "ok";
  const tb = traffic.tx / 1e12;
  return tb >= config.traffic.critTb ? "crit" : tb >= config.traffic.warnTb ? "warn" : "ok";
}

export async function serverHealth(live: ServerHealth["live"]): Promise<ServerHealth> {
  await sampleTraffic().catch(() => {});

  let pingMs: number | null = null;
  try {
    const t = performance.now();
    await one("SELECT 1");
    pingMs = Math.round((performance.now() - t) * 10) / 10;
  } catch {}
  const size = await one<{ n: number | null }>(
    "SELECT SUM(data_length + index_length) n FROM information_schema.tables WHERE table_schema = ?",
    [config.db.database],
  ).catch(() => undefined);

  let disk: ServerHealth["disk"] = null;
  try {
    const st = await fsp.statfs(fs.existsSync(config.storageDir) ? config.storageDir : process.cwd());
    disk = { total: st.blocks * st.bsize, free: st.bavail * st.bsize, storageBytes: await storageBytes() };
  } catch {}

  const mem = process.memoryUsage();
  return {
    at: Date.now(),
    host: {
      platform: `${os.type()} ${os.release()}`,
      cpus: os.cpus().length,
      cpuPct,
      load: process.platform === "win32" ? null : os.loadavg().map((x) => Math.round(x * 100) / 100),
      memTotal: os.totalmem(),
      memFree: os.freemem(),
      uptimeSec: Math.round(os.uptime()),
    },
    app: { rss: mem.rss, heapUsed: mem.heapUsed, uptimeSec: Math.round(process.uptime()), node: process.version },
    disk,
    db: { pingMs, sizeBytes: size?.n != null ? Number(size.n) : null },
    live,
    traffic: traffic
      ? {
          available: true,
          month: traffic.month,
          txBytes: traffic.tx,
          rxBytes: traffic.rx,
          since: traffic.since,
          ...config.traffic,
        }
      : {
          available: false,
          reason:
            process.platform === "linux"
              ? "Trafik sayaçları henüz okunamadı."
              : "Aylık trafik yalnızca Linux sunucuda ölçülür (şu an geliştirme bilgisayarındasın).",
        },
  };
}
