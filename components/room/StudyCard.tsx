"use client";

import { useEffect, useState } from "react";
import { Download, Share2, Sparkles } from "lucide-react";
import { Button, Checkbox } from "../ui";
import { LOGO_COLORS, LOGO_PATHS } from "../Logo";
import { colorFor } from "./bits";
import type { SessionStats } from "@/lib/client/sessionStats";

/** Kart, Instagram/TikTok hikâyesi boyutunda (9:16) tarayıcıda çizilir; sunucuya hiçbir şey gitmez. */
const W = 1080;
const H = 1920;
const C = {
  ink: "#0a0c11",
  panel: "#10131a",
  panel2: "#151922",
  line: "#232a3a",
  fg: "#eceef4",
  fg2: "#b6bccb",
  muted: "#7d869b",
  focus: "#ff6b4a",
  focus2: "#ff9a5c",
  break: "#3ad8a0",
  info: "#7c9cff",
};

/** Oturum süresi (dakika). Son görülme 15 sn'de bir güncellenir, bitiş anı ondan en fazla 20 sn sonradır. */
export function sessionMinutes(s: SessionStats, now = Date.now()) {
  const end = Math.min(now, s.lastSeenAt + 20_000);
  return Math.max(0, Math.round((end - s.joinedAt) / 60_000));
}

/** next/font'un ürettiği gerçek yazı tipi adını CSS değişkeninden okur (canvas var() anlayamaz). */
function fontFamily(cssVar: string, fallback: string) {
  const f = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
  return f ? `${f}, ${fallback}` : fallback;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (ctx.measureText(last + "…").width > maxW && last.length > 1) last = last.slice(0, -1);
    kept[maxLines - 1] = last.trimEnd() + "…";
    return kept;
  }
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const p = LOGO_PATHS.full;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 64, size / 64);
  ctx.fillStyle = LOGO_COLORS.tile;
  roundRect(ctx, 0, 0, 64, 64, 16);
  ctx.fill();
  ctx.strokeStyle = "#2a3142";
  ctx.lineWidth = 1;
  roundRect(ctx, 0.5, 0.5, 63, 63, 15.5);
  ctx.stroke();
  ctx.fillStyle = LOGO_COLORS.left;
  ctx.fill(new Path2D(p.left));
  ctx.fillStyle = LOGO_COLORS.right;
  ctx.fill(new Path2D(p.right));
  ctx.fillStyle = LOGO_COLORS.wave;
  for (const b of p.bars) {
    roundRect(ctx, b.x, b.y, b.w, b.h, b.w / 2);
    ctx.fill();
  }
  ctx.restore();
}

/** "odak" + turuncu "oda" yazısını ortalayarak çizer */
function drawWordmark(ctx: CanvasRenderingContext2D, cx: number, y: number, size: number, sans: string) {
  ctx.font = `800 ${size}px ${sans}`;
  const a = ctx.measureText("odak").width;
  const b = ctx.measureText("oda").width;
  const x = cx - (a + b) / 2;
  ctx.textAlign = "left";
  ctx.fillStyle = C.fg;
  ctx.fillText("odak", x, y);
  ctx.fillStyle = C.focus;
  ctx.fillText("oda", x + a, y);
}

export interface CardOptions {
  showNames: boolean;
}

export async function drawStudyCard(s: SessionStats, opt: CardOptions): Promise<HTMLCanvasElement> {
  const sans = fontFamily("--font-jakarta", "system-ui, sans-serif");
  const serif = fontFamily("--font-serif", "Georgia, serif");
  await Promise.all([
    document.fonts.load(`800 100px ${sans}`),
    document.fonts.load(`600 100px ${sans}`),
    document.fonts.load(`400 100px ${serif}`),
    document.fonts.load(`italic 400 100px ${serif}`),
  ]).catch(() => {});

  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d")!;
  ctx.textBaseline = "alphabetic";

  // Arka plan: koyu zemin, turuncu ve mavi ışık, ince ızgara
  ctx.fillStyle = C.ink;
  ctx.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, color: string, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color + Math.round(a * 255).toString(16).padStart(2, "0"));
    g.addColorStop(1, color + "00");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  glow(W / 2, 640, 760, C.focus, 0.3);
  glow(W * 0.9, H * 0.92, 700, C.info, 0.14);
  // Izgara ayrı katmanda çizilip aşağı doğru yumuşakça silinir (arka plandaki ışığı kesmeden)
  const grid = document.createElement("canvas");
  grid.width = W;
  grid.height = 1100;
  const g = grid.getContext("2d")!;
  g.strokeStyle = "rgba(255,255,255,0.04)";
  g.lineWidth = 1;
  for (let x = 0; x <= W; x += 60) {
    g.beginPath();
    g.moveTo(x + 0.5, 0);
    g.lineTo(x + 0.5, 1100);
    g.stroke();
  }
  for (let y = 0; y <= 1100; y += 60) {
    g.beginPath();
    g.moveTo(0, y + 0.5);
    g.lineTo(W, y + 0.5);
    g.stroke();
  }
  const mask = g.createLinearGradient(0, 0, 0, 1100);
  mask.addColorStop(0, "#000");
  mask.addColorStop(0.55, "#000");
  mask.addColorStop(1, "rgba(0,0,0,0)");
  g.globalCompositeOperation = "destination-in";
  g.fillStyle = mask;
  g.fillRect(0, 0, W, 1100);
  ctx.drawImage(grid, 0, 0);

  // Üst: logo
  drawLogo(ctx, W / 2 - 48, 130, 96);
  ctx.textAlign = "center";

  // İçerik bloğunu logo ile alttaki davet arasında dikeyde ortala
  const minutes = sessionMinutes(s);
  const together = s.people.length > 1;
  const tiles: { value: number; label: string; color: string }[] = [];
  if (together) tiles.push({ value: s.people.length, label: "kişi", color: C.info });
  if (s.pomodoros > 0) tiles.push({ value: s.pomodoros, label: "pomodoro", color: C.focus2 });
  if (s.aiQuestions > 0) tiles.push({ value: s.aiQuestions, label: "soru çözüldü", color: C.break });
  ctx.font = `600 50px ${sans}`;
  const nameLines = wrap(ctx, s.roomName, W - 200, 2);
  const names = opt.showNames && together ? s.people.slice(0, 6) : [];
  const extra = names.length ? s.people.length - names.length : 0;
  ctx.font = `600 34px ${sans}`;
  const chip = (n: string) => 64 + Math.min(ctx.measureText(n).width, 220) + 28;
  const rows: string[][] = [];
  let rowW = 0;
  for (const n of names) {
    const w = chip(n) + 16;
    if (!rows.length || rowW + w > W - 160) {
      rows.push([]);
      rowW = 0;
    }
    rows[rows.length - 1].push(n);
    rowW += w;
  }
  const blockH =
    120 + (nameLines.length - 1) * 64 + 380 + 90 + 86 + (tiles.length ? 90 + 210 : 0) + (rows.length ? 70 + rows.length * 80 + (extra ? 40 : 0) : 0);
  const top = 270;
  const avail = H - 400 - top;
  ctx.save();
  ctx.translate(0, Math.max(0, (avail - blockH) / 2));

  // Tarih
  ctx.textAlign = "center";
  ctx.fillStyle = C.muted;
  ctx.font = `600 30px ${sans}`;
  const date = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long" })
    .format(s.joinedAt)
    .toLocaleUpperCase("tr-TR");
  ctx.save();
  ctx.letterSpacing = "6px";
  ctx.fillText(date, W / 2, 300);
  ctx.restore();

  // Oda adı
  ctx.fillStyle = C.fg2;
  ctx.font = `600 50px ${sans}`;
  nameLines.forEach((l, i) => ctx.fillText(l, W / 2, 390 + i * 64));
  let y = 390 + (nameLines.length - 1) * 64;

  // Büyük süre
  y += 380;
  ctx.font = `400 400px ${serif}`;
  const grad = ctx.createLinearGradient(0, y - 300, 0, y);
  grad.addColorStop(0, C.focus2);
  grad.addColorStop(1, C.focus);
  ctx.fillStyle = grad;
  ctx.fillText(String(minutes), W / 2, y);
  y += 90;
  ctx.fillStyle = C.fg;
  ctx.font = `800 64px ${sans}`;
  ctx.fillText("dakika", W / 2, y);
  y += 86;
  ctx.font = `italic 400 76px ${serif}`;
  ctx.fillStyle = C.fg2;
  ctx.fillText(together ? "birlikte çalıştık." : "odaklandım.", W / 2, y);

  // İstatistik kutuları (yalnızca anlamlı olanlar)
  if (tiles.length) {
    y += 90;
    const gap = 28;
    const tw = Math.min(300, (W - 160 - gap * (tiles.length - 1)) / tiles.length);
    const th = 210;
    let x = W / 2 - (tiles.length * tw + (tiles.length - 1) * gap) / 2;
    for (const t of tiles) {
      ctx.fillStyle = "rgba(21,25,34,0.85)";
      roundRect(ctx, x, y, tw, th, 36);
      ctx.fill();
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = t.color;
      ctx.font = `800 96px ${sans}`;
      ctx.fillText(String(t.value), x + tw / 2, y + 118);
      ctx.fillStyle = C.muted;
      ctx.font = `600 32px ${sans}`;
      ctx.fillText(t.label, x + tw / 2, y + 170);
      x += tw + gap;
    }
    y += th;
  }

  // İsteğe bağlı: çalışma arkadaşlarının takma adları
  if (rows.length) {
    y += 70;
    for (const row of rows) {
      ctx.font = `600 34px ${sans}`;
      const total = row.reduce((acc, n) => acc + chip(n), 0) + (row.length - 1) * 16;
      let x = W / 2 - total / 2;
      for (const n of row) {
        const w = chip(n);
        const col = colorFor(n);
        ctx.fillStyle = "rgba(21,25,34,0.9)";
        roundRect(ctx, x, y, w, 64, 32);
        ctx.fill();
        ctx.strokeStyle = C.line;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = col + "33";
        ctx.beginPath();
        ctx.arc(x + 32, y + 32, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.font = `800 24px ${sans}`;
        ctx.fillText(n.charAt(0).toLocaleUpperCase("tr-TR"), x + 32, y + 41);
        ctx.font = `600 34px ${sans}`;
        ctx.textAlign = "left";
        ctx.fillStyle = C.fg;
        let label = n;
        while (ctx.measureText(label).width > 220 && label.length > 1) label = label.slice(0, -1);
        ctx.fillText(label === n ? n : label + "…", x + 64, y + 44);
        ctx.textAlign = "center";
        x += w + 16;
      }
      y += 80;
    }
    if (extra > 0) {
      ctx.fillStyle = C.muted;
      ctx.font = `600 30px ${sans}`;
      ctx.fillText(`ve ${extra} kişi daha`, W / 2, y + 24);
    }
  }
  ctx.restore();

  // Alt: davet
  const by = H - 330;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(140, by);
  ctx.lineTo(W - 140, by);
  ctx.stroke();
  ctx.fillStyle = C.fg;
  ctx.font = `italic 400 64px ${serif}`;
  ctx.fillText("Sen de gel, birlikte çalışalım.", W / 2, by + 110);
  drawWordmark(ctx, W / 2, by + 210, 66, sans);
  ctx.textAlign = "center";
  ctx.fillStyle = C.muted;
  ctx.font = `600 28px ${sans}`;
  ctx.save();
  ctx.letterSpacing = "3px";
  ctx.fillText("ÜYELİKSİZ · ÜCRETSİZ · ÇALIŞMA ODALARI", W / 2, by + 270);
  ctx.restore();

  return cv;
}

const toBlob = (cv: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/png"));

/** Kart önizlemesi + paylaş / indir düğmeleri */
export function StudyCardPanel({ stats }: { stats: SessionStats }) {
  const [showNames, setShowNames] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [canShare, setCanShare] = useState(false);
  const [note, setNote] = useState("");
  const together = stats.people.length > 1;

  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    void drawStudyCard(stats, { showNames })
      .then(toBlob)
      .then((b) => {
        if (!alive) return;
        made = URL.createObjectURL(b);
        setBlob(b);
        setUrl(made);
        const file = new File([b], "odakoda-calisma-karti.png", { type: "image/png" });
        setCanShare(typeof navigator.canShare === "function" && navigator.canShare({ files: [file] }));
      });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [stats, showNames]);

  function download() {
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = "odakoda-calisma-karti.png";
    a.click();
  }

  async function share() {
    if (!blob) return;
    setNote("");
    const file = new File([blob], "odakoda-calisma-karti.png", { type: "image/png" });
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        download();
        setNote("Paylaşım açılamadı, kart indirildi.");
      }
    }
  }

  return (
    <div className="w-full rounded-3xl border border-line bg-panel/90 p-5 text-left shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] backdrop-blur">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-focus">
        <Sparkles className="size-4" /> Çalışma kartın hazır
      </p>
      <p className="mt-1 text-[13.5px] leading-relaxed text-fg-2">Hikâyende paylaş, arkadaşlarını da çalışmaya çağır.</p>
      <div className="mt-4 flex justify-center">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt="Çalışma kartı önizlemesi"
            className="max-h-[52vh] w-auto rounded-2xl border border-line shadow-[0_20px_60px_-20px_rgba(0,0,0,0.9)]"
          />
        ) : (
          <div className="grid aspect-[9/16] h-[52vh] max-h-[460px] place-items-center rounded-2xl border border-line bg-panel-2">
            <span className="size-6 animate-spin rounded-full border-2 border-line border-t-focus" />
          </div>
        )}
      </div>
      {together && (
        <div className="mt-4">
          <Checkbox id="card-names" checked={showNames} onChange={setShowNames}>
            Çalışma arkadaşlarımın takma adlarını kartta göster
          </Checkbox>
        </div>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        {canShare ? (
          <Button variant="primary" onClick={share} disabled={!blob}>
            <Share2 className="size-4" /> Paylaş
          </Button>
        ) : null}
        <Button variant={canShare ? "secondary" : "primary"} onClick={download} disabled={!url} className={canShare ? "" : "col-span-2"}>
          <Download className="size-4" /> Kartı indir
        </Button>
      </div>
      {note && <p className="mt-2 text-center text-[12.5px] text-muted">{note}</p>}
    </div>
  );
}
