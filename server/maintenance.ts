import type { NextFunction, Request, Response } from "express";
import { exec, one } from "./db";
import { getRoom, memberByToken } from "./rooms";

/**
 * Bakım modu.
 *  - "scheduled": belirlenen tarih/saat henüz gelmedi. Site normal çalışır; odadakiler son 1 saatte uyarı görür.
 *  - "active": site yeni girişlere kapalı. Sayfalar bakım ekranı, API 503.
 *      Bakım başladığında odada olanların oturumu sürer (oda kapanana ya da ayrılana kadar);
 *      odadan ayrılan, bakım bitene kadar geri giremez. "kickAll" seçiliyse herkes hemen çıkarılır.
 *  - Süre (1–4 saat ya da seçilen bitiş tarihi/saati) dolunca kendiliğinden biter.
 * Yönetici paneli (/admin) her zaman açıktır; başka hiçbir istisna yoktur.
 * Durum veritabanında tutulur: sunucu yeniden başlasa da sürer.
 */

export type MaintenanceInfo = {
  phase: "scheduled" | "active";
  startsAt: number;
  endsAt: number;
  message: string;
  /** Başlarken odadakiler de çıkarılsın mı */
  kickAll: boolean;
};

type Stored = Omit<MaintenanceInfo, "phase">;

const KEY = "maintenance";
let state: Stored | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let startedFired = false;

/** socket.ts doldurur */
export const maintenanceHooks = {
  /** Plan / başlangıç / bitiş değişti (null = bakım yok) */
  onChange: (_m: MaintenanceInfo | null) => {},
  /** Bakım başladı (kickAll ise herkesi çıkarır) */
  onStart: (_m: MaintenanceInfo) => {},
};

export function getMaintenance(): MaintenanceInfo | null {
  if (!state) return null;
  const now = Date.now();
  if (now >= state.endsAt) return null;
  return { ...state, phase: now >= state.startsAt ? "active" : "scheduled" };
}

/** Bir sonraki olaya (başlangıç ya da bitiş) zamanlayıcı kurar */
function arm() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!state) return;
  const now = Date.now();
  if (now >= state.endsAt) {
    void clearExpired();
    return;
  }
  if (now >= state.startsAt && !startedFired) {
    startedFired = true;
    const m = getMaintenance();
    if (m) {
      maintenanceHooks.onChange(m);
      maintenanceHooks.onStart(m);
    }
  }
  const next = now < state.startsAt ? state.startsAt : state.endsAt;
  // setTimeout üst sınırı ~24,8 gün; daha uzaksa arada yeniden kurulur
  timer = setTimeout(arm, Math.min(Math.max(0, next - now) + 50, 2 ** 31 - 1));
}

async function clearExpired() {
  state = null;
  startedFired = false;
  await exec("DELETE FROM site_settings WHERE k = ?", [KEY]).catch(() => {});
  maintenanceHooks.onChange(null);
  console.log("[bakım] süre doldu, site yeniden açık");
}

export async function loadMaintenance() {
  const row = await one<{ v: string }>("SELECT v FROM site_settings WHERE k = ?", [KEY]);
  try {
    const v = row ? (JSON.parse(row.v) as Partial<Stored>) : null;
    state =
      v && typeof v.startsAt === "number" && typeof v.endsAt === "number"
        ? { startsAt: v.startsAt, endsAt: v.endsAt, message: v.message ?? "", kickAll: !!v.kickAll }
        : null;
  } catch {
    state = null;
  }
  // Yeniden başlatmada bakım zaten başlamışsa "başladı" olayı tekrar ateşlenmez (kimse bağlı değil)
  startedFired = !!state && Date.now() >= state.startsAt;
  arm();
}

export async function startMaintenance(opts: { startsAt: number; endsAt: number; message: string; kickAll: boolean }) {
  state = { startsAt: opts.startsAt, endsAt: opts.endsAt, message: opts.message, kickAll: opts.kickAll };
  startedFired = false;
  await exec("REPLACE INTO site_settings (k, v, updated_at) VALUES (?, ?, ?)", [KEY, JSON.stringify(state), Date.now()]);
  const m = getMaintenance()!;
  if (m.phase === "scheduled") maintenanceHooks.onChange(m);
  arm(); // hemen başlıyorsa onChange + onStart burada çalışır
  return getMaintenance()!;
}

export async function stopMaintenance() {
  const had = !!state;
  state = null;
  startedFired = false;
  arm();
  await exec("DELETE FROM site_settings WHERE k = ?", [KEY]);
  if (had) maintenanceHooks.onChange(null);
  return had;
}

/** Ziyaretçiye gösterilecek bilgi */
export const publicMaintenance = () => {
  const m = getMaintenance();
  return m ? { phase: m.phase, startsAt: m.startsAt, endsAt: m.endsAt, message: m.message, kickAll: m.kickAll } : null;
};

const DEFAULT_MSG = "Odakoda'yı daha iyi hale getirmek için kısa bir bakım yapıyoruz.";

/**
 * Bakım sürerken bu üye içeride kalabilir mi?
 * Bakımdan önce katılmış, çıkarılmamış ve odası hâlâ duruyorsa evet (kickAll seçilmediyse).
 */
export async function memberMayStay(token: string | undefined) {
  const m = getMaintenance();
  if (!m || m.phase !== "active") return true;
  if (m.kickAll || !token) return false;
  const member = await memberByToken(token);
  if (!member || member.kicked || member.created_at >= m.startsAt) return false;
  return !!(await getRoom(member.room_id));
}

// ---------- HTTP kapısı ----------

/** Bakımdayken bile açık kalan yollar: panel, statik dosyalar, durum sorgusu */
const ALWAYS = [
  /^\/admin(\/|$)/,
  /^\/api\/admin(\/|$)/,
  /^\/api\/site-status$/,
  /^\/_next\//,
  /^\/__nextjs/,
  /^\/icons\//,
  /^\/(sw\.js|manifest\.webmanifest|favicon\.ico|icon\.svg|apple-icon\.png|offline\.html|robots\.txt)$/,
];

const ROOM_PAGE = /^\/oda\/([a-z0-9]{6,16})\/?$/i;

export function maintenanceGate(req: Request, res: Response, next: NextFunction) {
  const m = getMaintenance();
  if (!m || m.phase !== "active" || ALWAYS.some((re) => re.test(req.path))) return next();

  (async () => {
    // Oda dosyaları (tahmin edilemez kimlikli, yalnızca oda yaşarken) oturumu süren kişiler için açık
    if (!m.kickAll && /^\/api\/files\/[^/]+$/.test(req.path)) return next();
    if (req.path.startsWith("/api/")) {
      const token = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "") || undefined;
      if (token && (await memberMayStay(token))) return next();
      res.setHeader("Cache-Control", "no-store");
      return res.status(503).json({ ok: false, code: "maintenance", error: m.message || DEFAULT_MSG, data: publicMaintenance() });
    }
    // Oda sayfası: oda hâlâ duruyorsa açılır; içeride kimin kalacağına uygulama karar verir
    // (oturumu süren devam eder, diğerleri bakım kartını görür)
    const room = ROOM_PAGE.exec(req.path);
    if (room && (await getRoom(room[1].toLowerCase()))) return next();

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Retry-After", String(Math.max(60, Math.round((m.endsAt - Date.now()) / 1000))));
    res.status(503).type("html").send(maintenancePage(m));
  })().catch(next);
}

// ---------- Bakım sayfası ----------

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const clock = (ms: number) =>
  new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }).format(ms);

const sameDay = (a: number, b: number) => {
  const f = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeZone: "Europe/Istanbul" });
  return f.format(a) === f.format(b);
};

function maintenancePage(m: MaintenanceInfo) {
  const msg = esc(m.message || DEFAULT_MSG);
  const end = sameDay(m.endsAt, Date.now())
    ? `Bugün saat ${clock(m.endsAt)}`
    : new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }).format(m.endsAt);

  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0a0c11">
<title>Bakımdayız · Odakoda</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body {
    min-height: 100dvh; display: grid; place-items: center; padding: 24px 16px;
    background: #0a0c11; color: #eceef4;
    font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased; overflow-x: hidden;
  }
  .bg { position: fixed; inset: 0; pointer-events: none; z-index: 0;
    background-image:
      linear-gradient(to right, rgba(35,42,58,.35) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(35,42,58,.35) 1px, transparent 1px);
    background-size: 44px 44px;
    -webkit-mask-image: radial-gradient(ellipse at center, #000 20%, transparent 70%);
            mask-image: radial-gradient(ellipse at center, #000 20%, transparent 70%);
  }
  .glow { position: fixed; width: 520px; height: 520px; left: 50%; top: 38%; transform: translate(-50%,-50%);
    background: radial-gradient(closest-side, rgba(255,107,74,.20), transparent); pointer-events: none; z-index: 0; }
  main { position: relative; z-index: 1; width: 100%; max-width: 460px; text-align: center; animation: up .6s ease both; }
  @keyframes up { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
  .mark { width: 76px; height: 76px; margin: 0 auto; display: block; }
  .mark .arc { transform-origin: 32px 32px; animation: spin 2.6s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .mark .arc, main { animation: none; } }
  .brand { margin-top: 18px; font-size: 15px; font-weight: 700; letter-spacing: -.01em; color: #b6bccb; }
  .brand b { color: #ff6b4a; font-weight: 700; }
  h1 { margin: 26px 0 0; font-size: clamp(28px, 7vw, 38px); line-height: 1.15; font-weight: 800; letter-spacing: -.025em; }
  h1 span { background: linear-gradient(100deg, #ff6b4a 0%, #ff9a5c 55%, #ffd27a 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
  p.msg { margin: 14px auto 0; max-width: 380px; color: #b6bccb; line-height: 1.7; font-size: 15.5px; white-space: pre-line; overflow-wrap: anywhere; }
  .card { margin-top: 28px; border: 1px solid #232a3a; background: rgba(16,19,26,.8); border-radius: 18px; padding: 6px; text-align: left; }
  .row { display: flex; align-items: center; gap: 12px; padding: 12px 14px; }
  .row + .row { border-top: 1px solid #1a1f2c; }
  .ic { flex: none; width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: #1b2030; color: #ff9a5c; }
  .ic svg { width: 17px; height: 17px; }
  .k { font-size: 12px; color: #7d869b; }
  .v { font-size: 14.5px; font-weight: 600; margin-top: 1px; }
  .live { display: inline-flex; align-items: center; gap: 8px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #3ad8a0; box-shadow: 0 0 0 0 rgba(58,216,160,.6); animation: pulse 2s infinite; }
  @keyframes pulse { 70% { box-shadow: 0 0 0 8px rgba(58,216,160,0); } 100% { box-shadow: 0 0 0 0 rgba(58,216,160,0); } }
  .foot { margin-top: 22px; font-size: 12.5px; color: #535b6e; line-height: 1.6; }
</style>
</head>
<body>
<div class="bg"></div><div class="glow"></div>
<main>
  <svg class="mark" viewBox="0 0 64 64" aria-hidden="true">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6b4a"/><stop offset="1" stop-color="#ffb35c"/></linearGradient></defs>
    <rect width="64" height="64" rx="16" fill="#151922"/>
    <rect x=".5" y=".5" width="63" height="63" rx="15.5" fill="none" stroke="#2a3142"/>
    <circle cx="32" cy="32" r="16" fill="none" stroke="#262d3e" stroke-width="5.5"/>
    <path class="arc" d="M32 16 A16 16 0 1 1 16 32" fill="none" stroke="url(#g)" stroke-width="5.5" stroke-linecap="round"/>
    <circle cx="32" cy="32" r="4.5" fill="url(#g)"/>
  </svg>
  <div class="brand">odak<b>oda</b></div>
  <h1>Kısa bir <span>bakımdayız</span></h1>
  <p class="msg">${msg}</p>
  <div class="card">
    <div class="row"><span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span><div><div class="k">Bakımın bitişi</div><div class="v">${esc(end)}</div></div></div>
    <div class="row"><span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg></span><div><div class="k">Bu sayfa</div><div class="v live"><span class="dot"></span><span id="st">Bakım bitince kendiliğinden açılacak</span></div></div></div>
  </div>
  <p class="foot">Bakım sürerken yeni oda kurulamaz ve odalara katılınamaz.<br>Anlayışın için teşekkürler.</p>
</main>
<script>
(function () {
  var st = document.getElementById("st");
  var done = false;
  function check() {
    if (done) return;
    fetch("/api/site-status", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok && (!j.data || j.data.phase !== "active")) { done = true; st.textContent = "Bakım bitti, açılıyor…"; location.reload(); }
      })
      .catch(function () {});
  }
  setInterval(check, 15000);
  // Bitiş saatinde hemen dene
  setTimeout(check, Math.max(1000, ${m.endsAt} - Date.now() + 1500));
  document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
})();
</script>
</body>
</html>`;
}
