"use client";

import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { NoteBlock } from "@/lib/shared/types";
import {
  CONTENT_W,
  COVER_MIN_H,
  Cover,
  Footer,
  GAP,
  PAD_X,
  PAGE_H,
  PAGE_W,
  PieceView,
  SmallHeader,
  TOP,
  contentTop,
  makeMeta,
  paginate,
  toPieces,
} from "./notesLayout";

/**
 * Not defterini kurumsal bir PDF'e çevirir (tamamen tarayıcıda).
 * Sayfalar ekrandaki A4 düzenleyiciyle aynı düzende gizli bir alanda dizilir, resme çevrilip PDF'e eklenir:
 * böylece formüller (KaTeX), resimler ve çizimler ekrandakiyle birebir aynı görünür.
 */

// Sekme arka plandayken requestAnimationFrame durur; zaman aşımı dışa aktarmanın takılmasını önler
const nextFrame = () =>
  new Promise((r) => {
    const t = setTimeout(() => r(null), 60);
    requestAnimationFrame(() => {
      clearTimeout(t);
      r(null);
    });
  });

async function waitAssets(root: HTMLElement) {
  await document.fonts.ready;
  await Promise.all(
    [...root.querySelectorAll("img")].map((img) =>
      img.complete && img.naturalWidth ? Promise.resolve() : img.decode().catch(() => undefined),
    ),
  );
  await nextFrame();
  await nextFrame();
}

export async function exportNotesPdf({
  blocks,
  roomName,
  roomId,
  onStep,
  share,
  output = "save",
}: {
  blocks: NoteBlock[];
  roomName: string;
  roomId: string;
  onStep?: (s: string) => void;
  /** Paylaşım linki: QR kodlar bu PDF'in çevrimiçi adresine gider */
  share?: { url: string; expiresAt: number };
  /** save: indir · blob: dosyayı döndür (sunucuya yüklemek için) */
  output?: "save" | "blob";
}): Promise<Blob | null> {
  const [{ toJpeg, getFontEmbedCSS }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);

  const now = new Date();
  const meta = makeMeta(blocks, roomName, roomId, now, share);
  const pieces = toPieces(blocks);

  const host = document.createElement("div");
  host.className = "pdf-doc";
  host.style.cssText = `position:fixed;left:-30000px;top:0;width:${PAGE_W}px;pointer-events:none;`;
  document.body.appendChild(host);
  const root = createRoot(host);

  try {
    // 1) Ölçüm: kapak ve her parça içerik genişliğinde dizilip yüksekliği alınır
    flushSync(() =>
      root.render(
        <div style={{ width: CONTENT_W }}>
          <div data-cover="">
            <Cover m={meta} />
          </div>
          {pieces.map((p) => (
            <div key={p.key} data-piece={p.key} style={{ paddingBottom: GAP }}>
              <PieceView p={p} />
            </div>
          ))}
        </div>,
      ),
    );
    await waitAssets(host);
    const heights = new Map<string, number>();
    host.querySelectorAll<HTMLElement>("[data-piece]").forEach((el) => heights.set(el.dataset.piece!, el.offsetHeight));
    const coverH = host.querySelector<HTMLElement>("[data-cover]")?.offsetHeight ?? COVER_MIN_H;

    // 2) Sayfalama (ekrandaki düzenleyiciyle aynı kural)
    const pages = paginate(pieces, (k) => heights.get(k) ?? 0, coverH);

    // 3) Sayfaları çiz
    flushSync(() =>
      root.render(
        <>
          {pages.map((list, i) => (
            <div
              key={i}
              data-page={i}
              style={{ position: "relative", width: PAGE_W, height: PAGE_H, background: "#ffffff", overflow: "hidden" }}
            >
              <div style={{ position: "absolute", left: PAD_X, top: TOP, width: CONTENT_W }}>
                {i === 0 ? <Cover m={meta} /> : <SmallHeader m={meta} />}
              </div>
              <div style={{ position: "absolute", left: PAD_X, top: contentTop(i, coverH), width: CONTENT_W }}>
                {list.map((p) => (
                  <div key={p.key} style={{ paddingBottom: GAP }}>
                    <PieceView p={p} />
                  </div>
                ))}
              </div>
              <Footer m={meta} page={i + 1} total={pages.length} />
            </div>
          ))}
        </>,
      ),
    );
    await waitAssets(host);

    // 4) Resme çevir ve PDF'e ekle
    const pageEls = [...host.querySelectorAll<HTMLElement>("[data-page]")];
    // Tüm sayfalardaki yazı tipleri (KaTeX dahil) bir kez gömülür
    const fontEmbedCSS = await getFontEmbedCSS(host);
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    pdf.setProperties({ title: `${roomName} · Çalışma notları`, creator: "Odakoda", subject: `Oda ${roomId.toUpperCase()}` });
    for (let i = 0; i < pageEls.length; i++) {
      onStep?.(`Sayfa ${i + 1}/${pageEls.length}…`);
      const data = await toJpeg(pageEls[i], {
        quality: 0.92,
        pixelRatio: 2,
        backgroundColor: "#ffffff",
        width: PAGE_W,
        height: PAGE_H,
        fontEmbedCSS,
        cacheBust: false,
      });
      if (i > 0) pdf.addPage();
      pdf.addImage(data, "JPEG", 0, 0, 210, 297, undefined, "FAST");
    }
    if (output === "blob") return pdf.output("blob");
    const day = now.toISOString().slice(0, 10);
    pdf.save(`odakoda-notlar-${roomId}-${day}.pdf`);
    return null;
  } finally {
    root.unmount();
    host.remove();
  }
}
