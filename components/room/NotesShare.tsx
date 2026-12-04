"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Download, ExternalLink, Link2, Trash2 } from "lucide-react";
import { Button, ErrorNote, Modal } from "../ui";
import { api } from "@/lib/client/session";
import { forgetShare, readMyShares, rememberShare, type MyShare } from "@/lib/client/shares";
import { SHARE_LIMITS, type NoteBlock, type NoteShare } from "@/lib/shared/types";

const fmtDate = (t: number) =>
  new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(t);

/**
 * Paylaşım linki: önce link alınır (QR'a yazılsın diye), sonra PDF bu linkle üretilip sunucuya yüklenir.
 * Link oda kapansa da 7 gün açık kalır; oluşturan istediği zaman siler.
 */
export function ShareDialog({
  open,
  onClose,
  roomId,
  roomName,
  token,
  blocks,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  roomName: string;
  token: string;
  blocks: NoteBlock[];
}) {
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ share: MyShare; blob: Blob } | null>(null);
  const [mine, setMine] = useState<MyShare[]>([]);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setStep("");
    setMade(null);
    setMine(readMyShares().filter((s) => s.roomId === roomId));
  }, [open, roomId]);

  const fullUrl = (id: string) => `${window.location.origin}/n/${id}`;

  async function create() {
    setError("");
    setStep("Link alınıyor…");
    try {
      const r = await api<NoteShare>(`/api/rooms/${roomId}/shares`, { method: "POST", json: {}, headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error(r.error);
      const s = r.data;
      const url = window.location.origin + s.path;

      const { exportNotesPdf } = await import("./notesPdf");
      const blob = await exportNotesPdf({
        blocks,
        roomName,
        roomId,
        share: { url, expiresAt: s.expiresAt },
        output: "blob",
        onStep: (t) => setStep(t),
      });
      if (!blob) throw new Error("PDF oluşturulamadı.");
      if (blob.size > SHARE_LIMITS.maxMb * 1024 * 1024)
        throw new Error(`PDF çok büyük (en fazla ${SHARE_LIMITS.maxMb} MB). Birkaç resmi silip tekrar dene.`);

      setStep("Yükleniyor…");
      const up = await api(`/api/shares/${s.id}/file`, {
        method: "PUT",
        headers: { "Content-Type": "application/pdf", "x-share-key": s.key },
        body: blob,
      });
      if (!up.ok) throw new Error(up.error);

      const mineShare: MyShare = { id: s.id, key: s.key, roomId, roomName, expiresAt: s.expiresAt, createdAt: Date.now() };
      rememberShare(mineShare);
      setMine(readMyShares().filter((x) => x.roomId === roomId));
      setMade({ share: mineShare, blob });
    } catch (err) {
      setError((err as Error).message || "Link oluşturulamadı.");
    } finally {
      setStep("");
    }
  }

  async function copy(id: string) {
    try {
      await navigator.clipboard.writeText(fullUrl(id));
      setCopied(id);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      setError("Kopyalanamadı; linki elle seçip kopyala.");
    }
  }

  async function remove(s: MyShare) {
    if (!confirm("Bu link silinsin mi? PDF'e artık kimse ulaşamaz.")) return;
    const r = await api(`/api/shares/${s.id}`, { method: "DELETE", headers: { "x-share-key": s.key } });
    // Sunucuda zaten yoksa da listeden kaldır
    if (!r.ok && !/bulunamadı/i.test(r.error)) return setError(r.error);
    forgetShare(s.id);
    setMine(readMyShares().filter((x) => x.roomId === roomId));
    if (made?.share.id === s.id) setMade(null);
  }

  function downloadMade() {
    if (!made) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(made.blob);
    a.download = `odakoda-notlar-${roomId}-${new Date().toISOString().slice(0, 10)}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  const busy = !!step;
  const others = mine.filter((s) => s.id !== made?.share.id);

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title="Paylaşım linki" width="max-w-lg">
      {made ? (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div className="shrink-0 rounded-xl bg-white p-2.5">
              <QRCodeSVG value={fullUrl(made.share.id)} size={132} level="M" />
            </div>
            <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
              <p className="text-[14px] font-semibold text-break">Link hazır</p>
              <p className="text-[13px] leading-relaxed text-fg-2">
                Linke ya da QR koda sahip herkes PDF'i açabilir. PDF'teki QR kodlar da bu linke gidiyor.
              </p>
              <p className="text-[12.5px] text-muted">{fmtDate(made.share.expiresAt)} tarihinde kendiliğinden silinir.</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-line bg-ink/60 px-3 py-2">
            <Link2 className="size-4 shrink-0 text-muted" />
            <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-fg">{fullUrl(made.share.id).replace(/^https?:\/\//, "")}</span>
            <Button size="sm" variant="secondary" onClick={() => copy(made.share.id)}>
              {copied === made.share.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {copied === made.share.id ? "Kopyalandı" : "Kopyala"}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`/n/${made.share.id}`} target="_blank" rel="noopener">
              <Button size="sm" variant="primary">
                <ExternalLink className="size-3.5" /> Aç
              </Button>
            </a>
            <Button size="sm" variant="secondary" onClick={downloadMade}>
              <Download className="size-3.5" /> Bu PDF'i indir
            </Button>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void remove(made.share)}>
              <Trash2 className="size-3.5" /> Linki sil
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[13.5px] leading-relaxed text-fg-2">
            Notlar PDF'e çevrilip sunucuya yüklenir ve bir link alır. PDF'teki QR kodlar da bu linke gider; basılı nottan telefonla okutan
            herkes aynı PDF'i açar.
          </p>
          <ul className="space-y-1.5 rounded-xl border border-line-soft bg-panel-2/60 px-3.5 py-3 text-[12.5px] leading-relaxed text-fg-2">
            <li>• Link, oda kapandıktan sonra da <b>{SHARE_LIMITS.days} gün</b> açık kalır, sonra kendiliğinden silinir.</li>
            <li>• Linke sahip <b>herkes</b> PDF'i görebilir. Kişisel bilgi eklemediğinden emin ol.</li>
            <li>• Linki bu tarayıcıdan istediğin zaman silebilirsin.</li>
          </ul>
          <ErrorNote>{error}</ErrorNote>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Vazgeç
            </Button>
            <Button variant="primary" loading={busy} disabled={!blocks.length} onClick={create}>
              <Link2 className="size-4" /> {step || "Link oluştur"}
            </Button>
          </div>
        </div>
      )}

      {others.length > 0 && (
        <div className="mt-5 border-t border-line-soft pt-4">
          <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-faint">Bu odada oluşturduğun diğer linkler</p>
          <ul className="space-y-1.5">
            {others.map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-[13px]">
                <a href={`/n/${s.id}`} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate font-mono text-fg-2 hover:text-focus">
                  /n/{s.id}
                </a>
                <span className="hidden text-[11.5px] text-faint sm:inline">{fmtDate(s.expiresAt)}'e kadar</span>
                <button type="button" onClick={() => void copy(s.id)} className="grid size-7 place-items-center rounded-md text-muted hover:bg-panel-3 hover:text-fg" aria-label="Kopyala">
                  {copied === s.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </button>
                <button type="button" onClick={() => void remove(s)} className="grid size-7 place-items-center rounded-md text-muted hover:bg-panel-3 hover:text-danger" aria-label="Sil">
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
