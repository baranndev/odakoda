import type { AttachmentKind } from "../lib/shared/types";

/**
 * Dosya türünü tarayıcının söylediğine değil, dosyanın ilk baytlarına (imza) bakarak belirler.
 * SVG, HTML vb. çalıştırılabilir içerikler bilinçli olarak desteklenmez.
 */
export function sniff(buf: Buffer): { kind: AttachmentKind; mime: string; ext: string } | null {
  const at = (i: number, bytes: number[]) => bytes.every((b, j) => buf[i + j] === b);
  const ascii = (i: number, s: string) => buf.subarray(i, i + s.length).toString("latin1") === s;

  if (at(0, [0xff, 0xd8, 0xff])) return { kind: "image", mime: "image/jpeg", ext: ".jpg" };
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: "image", mime: "image/png", ext: ".png" };
  if (ascii(0, "GIF87a") || ascii(0, "GIF89a")) return { kind: "image", mime: "image/gif", ext: ".gif" };
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return { kind: "image", mime: "image/webp", ext: ".webp" };
  if (ascii(0, "%PDF-")) return { kind: "pdf", mime: "application/pdf", ext: ".pdf" };
  if (at(0, [0x1a, 0x45, 0xdf, 0xa3])) return { kind: "video", mime: "video/webm", ext: ".webm" };
  if (ascii(4, "ftyp")) {
    const brand = buf.subarray(8, 12).toString("latin1");
    if (brand === "qt  ") return { kind: "video", mime: "video/quicktime", ext: ".mov" };
    if (/^(heic|heix|mif1|avif)$/.test(brand)) return null;
    return { kind: "video", mime: "video/mp4", ext: ".mp4" };
  }
  return null;
}

export function safeFilename(name: string, ext: string) {
  const base = name
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  if (!base) return `dosya${ext}`;
  return base;
}
