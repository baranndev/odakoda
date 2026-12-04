"use client";

import { QRCodeSVG } from "qrcode.react";
import { LogoMark } from "../Logo";
import { Markdown } from "../Markdown";
import { DrawingView } from "./NoteDrawing";
import type { NoteBlock } from "@/lib/shared/types";

/**
 * Not defterinin sayfa düzeni: hem ekrandaki A4 düzenleyici hem de PDF aynı ölçüleri ve parçaları kullanır,
 * böylece ekranda görülen sayfa PDF'te birebir aynı çıkar.
 */

// A4, 96 dpi: 794 x 1123 px
export const PAGE_W = 794;
export const PAGE_H = 1123;
export const PAD_X = 56;
export const CONTENT_W = PAGE_W - PAD_X * 2;
export const COVER_MIN_H = 240; // ilk sayfadaki kurumsal başlık (gerçek yüksekliği ölçülür)
export const HEADER_H = 64; // diğer sayfalardaki ince başlık
export const FOOTER_H = 92;
export const TOP = 40;
export const GAP = 14;
const HEADER_GAP = 20;

export type Piece =
  | { key: string; blockId: string; kind: "text"; text: string; cont: boolean }
  | { key: string; blockId: string; kind: "image"; url: string; caption: string }
  | { key: string; blockId: string; kind: "drawing"; block: NoteBlock; caption: string };

/** Uzun metinleri paragraflara böler (kod blokları ve $$ formülleri bölünmez) ki sayfalara düzgün yayılsın. */
export function splitText(text: string): string[] {
  const parts: string[] = [];
  let buf: string[] = [];
  let fence = false;
  let math = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    if (/^\s*\$\$\s*$/.test(line)) math = !math;
    if (!fence && !math && line.trim() === "" && buf.length) {
      parts.push(buf.join("\n"));
      buf = [];
      continue;
    }
    buf.push(line);
    // Çok uzun paragrafı satır gruplarına ayır
    if (!fence && !math && buf.length >= 18) {
      parts.push(buf.join("\n"));
      buf = [];
    }
  }
  if (buf.length) parts.push(buf.join("\n"));
  return parts.filter((p) => p.trim());
}

/** Bir bölümün sayfaya basılan parçaları (boş metin ve kayıp resim basılmaz) */
export function blockPieces(b: NoteBlock): Piece[] {
  if (b.kind === "text") return splitText(b.text).map((t, i) => ({ key: `${b.id}-${i}`, blockId: b.id, kind: "text", text: t, cont: i > 0 }));
  if (b.kind === "image" && b.image) return [{ key: b.id, blockId: b.id, kind: "image", url: b.image.url, caption: b.text }];
  if (b.kind === "drawing" && b.drawing?.strokes.length) return [{ key: b.id, blockId: b.id, kind: "drawing", block: b, caption: b.text }];
  return [];
}

export const toPieces = (blocks: NoteBlock[]) => blocks.flatMap(blockPieces);

/** İlk sayfada ve diğer sayfalarda içeriğe kalan yükseklik */
export const firstAvail = (coverH: number) => PAGE_H - TOP - coverH - FOOTER_H - 10;
export const otherAvail = PAGE_H - TOP - HEADER_H - HEADER_GAP - FOOTER_H - 10;
/** Sayfanın üstünden içeriğin başladığı yere uzaklık */
export const contentTop = (page: number, coverH: number) => (page === 0 ? TOP + coverH : TOP + HEADER_H + HEADER_GAP);

/** Sayfalama: sığmayan parça yeni sayfaya geçer (sayfadan uzun tek parça kendi sayfasına sığdırılmaya çalışılmaz). */
export function paginate<T extends { key: string }>(items: T[], height: (key: string) => number, coverH: number): T[][] {
  const pages: T[][] = [[]];
  let used = 0;
  for (const p of items) {
    const h = height(p.key);
    const avail = pages.length === 1 ? firstAvail(coverH) : otherAvail;
    if (used + h > avail && pages[pages.length - 1].length) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(p);
    used += h;
  }
  return pages;
}

export function PieceView({ p }: { p: Piece }) {
  if (p.kind === "text") return <Markdown className="md md-pdf">{p.text}</Markdown>;
  if (p.kind === "image")
    return (
      <figure style={{ margin: 0, textAlign: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={p.url}
          alt=""
          style={{ maxWidth: "100%", maxHeight: 620, objectFit: "contain", borderRadius: 10, border: "1px solid #e3e6ee", display: "inline-block" }}
        />
        {p.caption && <figcaption style={{ marginTop: 6, fontSize: 12.5, color: "#5d6577", fontStyle: "italic" }}>{p.caption}</figcaption>}
      </figure>
    );
  return (
    <figure style={{ margin: 0 }}>
      <DrawingView drawing={p.block.drawing!} className="pdf-drawing" />
      {p.caption && (
        <figcaption style={{ marginTop: 6, fontSize: 12.5, color: "#5d6577", fontStyle: "italic", textAlign: "center" }}>{p.caption}</figcaption>
      )}
    </figure>
  );
}

export interface Meta {
  roomName: string;
  roomId: string;
  dateText: string;
  host: string;
  origin: string;
  contributors: string[];
  /** QR kodun gittiği adres: paylaşım linki varsa bu PDF'in kendisi, yoksa site */
  qrUrl: string;
  /** QR'ın altındaki kısa yazı */
  qrLabel: string;
  /** Paylaşım linki (yoksa null) */
  share: { url: string; until: string } | null;
}

const dateFmt = (t: Date | number) =>
  new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(t);

export function makeMeta(
  blocks: NoteBlock[],
  roomName: string,
  roomId: string,
  now = new Date(),
  share?: { url: string; expiresAt: number },
): Meta {
  const host = window.location.host;
  return {
    roomName,
    roomId,
    dateText: dateFmt(now),
    host,
    origin: window.location.origin,
    contributors: [...new Set(blocks.map((b) => b.authorName))],
    qrUrl: share?.url ?? window.location.origin,
    qrLabel: share ? share.url.replace(/^https?:\/\//, "") : host,
    share: share ? { url: share.url.replace(/^https?:\/\//, ""), until: dateFmt(share.expiresAt) } : null,
  };
}

function Wordmark({ size }: { size: number }) {
  return (
    <span style={{ fontSize: size, fontWeight: 800, letterSpacing: "-0.03em", color: "#151821" }}>
      odak<span style={{ color: "#ff6b4a" }}>oda</span>
    </span>
  );
}

export function Cover({ m }: { m: Meta }) {
  return (
    <div style={{ minHeight: COVER_MIN_H, paddingBottom: 22 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1 }}>
          <LogoMark className="pdf-logo-lg" />
          <div>
            <Wordmark size={28} />
            <div style={{ fontSize: 12, color: "#6b7385", marginTop: 2 }}>Birlikte odaklan · Ücretsiz çalışma odaları</div>
          </div>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ padding: 6, border: "1px solid #e3e6ee", borderRadius: 10, background: "#fff", display: "inline-block" }}>
            <QRCodeSVG value={m.qrUrl} size={78} level="M" fgColor="#151821" bgColor="#ffffff" />
          </div>
          <div style={{ fontSize: 10, color: "#6b7385", marginTop: 3 }}>{m.share ? "Bu notlara çevrimiçi ulaş" : m.host}</div>
        </div>
      </div>
      <div style={{ height: 3, marginTop: 18, borderRadius: 3, background: "linear-gradient(90deg,#ff6b4a,#ff9a5c 45%,#ffd27a)" }} />
      <div style={{ marginTop: 18, fontSize: 12, fontWeight: 700, letterSpacing: "0.18em", color: "#ff6b4a" }}>ÇALIŞMA NOTLARI</div>
      <div
        style={{
          marginTop: 4,
          fontSize: 30,
          fontWeight: 800,
          letterSpacing: "-0.02em",
          color: "#151821",
          lineHeight: 1.15,
          overflow: "hidden",
          display: "-webkit-box",
          WebkitLineClamp: 1,
          WebkitBoxOrient: "vertical",
        }}
      >
        {m.roomName}
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
        <MetaChip label="Tarih" value={m.dateText} />
        <MetaChip label="Oda kodu" value={m.roomId.toUpperCase()} mono />
        {m.contributors.length > 0 && (
          <MetaChip
            label="Katkıda bulunanlar"
            value={m.contributors.slice(0, 5).join(", ") + (m.contributors.length > 5 ? ` +${m.contributors.length - 5}` : "")}
          />
        )}
      </div>
    </div>
  );
}

function MetaChip({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ border: "1px solid #e3e6ee", borderRadius: 10, padding: "6px 10px", background: "#f7f8fb" }}>
      <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.12em", color: "#8a92a3", textTransform: "uppercase" }}>{label}</div>
      <div
        style={{
          fontSize: 12.5,
          fontWeight: 600,
          color: "#252a36",
          marginTop: 1,
          fontFamily: mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : undefined,
          letterSpacing: mono ? "0.08em" : undefined,
        }}
      >
        {value}
      </div>
    </div>
  );
}

export function SmallHeader({ m }: { m: Meta }) {
  return (
    <div style={{ height: HEADER_H, display: "flex", alignItems: "center", gap: 10, borderBottom: "1px solid #e3e6ee" }}>
      <LogoMark className="pdf-logo-sm" />
      <Wordmark size={17} />
      <div style={{ marginLeft: "auto", fontSize: 11.5, color: "#6b7385", textAlign: "right", maxWidth: 420 }}>
        <span style={{ fontWeight: 600, color: "#3a4152" }}>{m.roomName}</span> · Oda {m.roomId.toUpperCase()}
      </div>
    </div>
  );
}

export function Footer({ m, page, total }: { m: Meta; page: number; total: number }) {
  return (
    <div
      style={{
        position: "absolute",
        left: PAD_X,
        right: PAD_X,
        bottom: 28,
        height: FOOTER_H - 28,
        borderTop: "1px solid #e3e6ee",
        paddingTop: 10,
        display: "flex",
        alignItems: "center",
        gap: 12,
      }}
    >
      <QRCodeSVG value={m.qrUrl} size={46} level="M" fgColor="#151821" bgColor="#ffffff" />
      <div style={{ fontSize: 10.5, color: "#6b7385", lineHeight: 1.5 }}>
        <div>
          <span style={{ fontWeight: 700, color: "#252a36" }}>Odakoda</span> ile hazırlandı · {m.host}
        </div>
        <div>
          {m.dateText} · Oda kodu {m.roomId.toUpperCase()}
        </div>
        {m.share && (
          <div>
            Çevrimiçi: <span style={{ color: "#252a36", fontWeight: 600 }}>{m.share.url}</span> · {m.share.until} tarihine kadar
          </div>
        )}
      </div>
      <div style={{ marginLeft: "auto", fontSize: 11, fontWeight: 600, color: "#3a4152" }}>
        Sayfa {page} / {total}
      </div>
    </div>
  );
}
