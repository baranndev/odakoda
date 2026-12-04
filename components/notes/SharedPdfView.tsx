"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarClock, Check, Copy, Download, ExternalLink, FileText, Flag, Plus, Trash2 } from "lucide-react";
import { Button, ErrorNote, Modal } from "../ui";
import { api } from "@/lib/client/session";
import { forgetShare, myShareKey } from "@/lib/client/shares";
import { LIMITS, type SharedPdfInfo } from "@/lib/shared/types";

const fmtDate = (t: number) =>
  new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(t);
const fmtSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function leftText(ms: number) {
  const h = Math.floor(ms / 3_600_000);
  if (h >= 24) return `${Math.ceil(ms / 86_400_000)} gün`;
  if (h >= 1) return `${h} saat`;
  return `${Math.max(1, Math.floor(ms / 60_000))} dakika`;
}

export function SharedPdfView({ id }: { id: string }) {
  const [info, setInfo] = useState<SharedPdfInfo | null>(null);
  const [error, setError] = useState("");
  const [ownKey, setOwnKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [report, setReport] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    setOwnKey(myShareKey(id));
    void api<SharedPdfInfo>(`/api/shares/${encodeURIComponent(id)}`).then((r) => (r.ok ? setInfo(r.data) : setError(r.error)));
  }, [id]);

  const pdfUrl = `/api/shares/${encodeURIComponent(id)}/pdf`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // panoya erişim yoksa adres çubuğundan kopyalanır
    }
  }

  async function remove() {
    if (!ownKey || !confirm("Bu link silinsin mi? PDF'e artık kimse ulaşamaz.")) return;
    setDeleting(true);
    const r = await api(`/api/shares/${encodeURIComponent(id)}`, { method: "DELETE", headers: { "x-share-key": ownKey } });
    setDeleting(false);
    if (!r.ok) return setError(r.error);
    forgetShare(id);
    setDeleted(true);
  }

  if (deleted || (!info && error))
    return (
      <div className="edge-light mx-auto max-w-lg rounded-3xl bg-panel/70 px-6 py-12 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-line bg-panel-2">
          <FileText className="size-6 text-muted" />
        </span>
        <p className="mt-5 text-[18px] font-semibold">{deleted ? "Link silindi" : "PDF bulunamadı"}</p>
        <p className="mx-auto mt-1.5 max-w-sm text-[14px] leading-relaxed text-muted">
          {deleted ? "Bu PDF'e artık kimse ulaşamaz." : "Bu link silinmiş ya da 7 günlük süresi dolmuş olabilir."}
        </p>
        <Link href="/olustur" className="mt-6 inline-flex">
          <Button variant="primary">
            <Plus className="size-4" /> Ücretsiz çalışma odası kur
          </Button>
        </Link>
      </div>
    );

  if (!info)
    return (
      <div className="grid place-items-center py-24">
        <div className="size-6 animate-spin rounded-full border-2 border-line border-t-focus" />
      </div>
    );

  const left = info.expiresAt - Date.now();

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      {/* Önizleme: telefonlarda tarayıcılar gömülü PDF'i göstermediği için yalnızca geniş ekranda */}
      <div className="order-2 hidden overflow-hidden rounded-2xl border border-line bg-white lg:order-1 lg:block">
        <iframe src={pdfUrl} title={`${info.roomName} notları`} className="block h-[78vh] w-full" />
      </div>

      <aside className="order-1 space-y-4 lg:order-2">
        <div className="edge-light rounded-2xl bg-panel/80 p-5">
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-focus">Çalışma notları</div>
          <h1 className="mt-1 break-words text-[22px] font-bold leading-tight tracking-tight">{info.roomName}</h1>
          <dl className="mt-4 space-y-1.5 text-[13px]">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Oluşturuldu</dt>
              <dd className="text-right text-fg-2">{fmtDate(info.createdAt)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Boyut</dt>
              <dd className="text-fg-2">{fmtSize(info.size)}</dd>
            </div>
          </dl>
          <p className="mt-4 flex items-start gap-2 rounded-xl border border-line-soft bg-panel-2/70 px-3 py-2.5 text-[12.5px] leading-relaxed text-fg-2">
            <CalendarClock className="mt-0.5 size-4 shrink-0 text-focus" />
            <span>
              Bu link {leftText(left)} sonra ({fmtDate(info.expiresAt)}) kendiliğinden silinir. Saklamak istiyorsan PDF'i indir.
            </span>
          </p>

          <div className="mt-4 grid gap-2">
            <a href={pdfUrl} target="_blank" rel="noopener">
              <Button variant="primary" className="w-full">
                <ExternalLink className="size-4" /> PDF'i aç
              </Button>
            </a>
            <a href={`${pdfUrl}?download=1`}>
              <Button variant="secondary" className="w-full">
                <Download className="size-4" /> İndir
              </Button>
            </a>
            <Button variant="ghost" className="w-full" onClick={copy}>
              {copied ? <Check className="size-4 text-break" /> : <Copy className="size-4" />} {copied ? "Kopyalandı" : "Linki kopyala"}
            </Button>
          </div>
          <ErrorNote>{error}</ErrorNote>
        </div>

        {ownKey && (
          <div className="rounded-2xl border border-line-soft bg-panel/60 p-4 text-[13px]">
            <p className="text-fg-2">Bu linki sen oluşturdun. İstediğin zaman silebilirsin.</p>
            <Button size="sm" variant="danger" className="mt-3" loading={deleting} onClick={remove}>
              <Trash2 className="size-3.5" /> Linki sil
            </Button>
          </div>
        )}

        <div className="rounded-2xl border border-line-soft bg-panel/60 p-4">
          <p className="text-[13.5px] font-semibold">Sen de birlikte çalış</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
            Odakoda'da üyelik olmadan 30 dakikalık çalışma odası kur, arkadaşlarınla ortak not tut.
          </p>
          <Link href="/olustur" className="mt-3 inline-flex">
            <Button size="sm" variant="secondary">
              <Plus className="size-3.5" /> Oda kur
            </Button>
          </Link>
        </div>

        <button type="button" onClick={() => setReport(true)} className="inline-flex items-center gap-1.5 px-1 text-[12.5px] text-faint hover:text-danger">
          <Flag className="size-3.5" /> Uygunsuz içerik bildir
        </button>
      </aside>

      <ReportDialog id={id} open={report} onClose={() => setReport(false)} />
    </div>
  );
}

function ReportDialog({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (open) {
      setReason("");
      setError("");
      setDone(false);
    }
  }, [open]);

  async function send() {
    setBusy(true);
    setError("");
    const r = await api(`/api/shares/${encodeURIComponent(id)}/report`, { method: "POST", json: { reason } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone(true);
  }

  return (
    <Modal open={open} onClose={onClose} title="PDF'i bildir">
      {done ? (
        <div className="space-y-4">
          <p className="text-[14px] leading-relaxed text-fg-2">Teşekkürler. Bildirimin yönetime iletildi ve incelenecek.</p>
          <Button variant="primary" className="w-full" onClick={onClose}>
            Tamam
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[13.5px] leading-relaxed text-fg-2">PDF'te kurallara aykırı ya da uygunsuz bir içerik varsa bize bildir.</p>
          <textarea
            data-autofocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={LIMITS.reportReason}
            rows={3}
            placeholder="Neden bildiriyorsun? (isteğe bağlı)"
            className="w-full resize-none rounded-xl border border-line bg-ink/60 px-3.5 py-2.5 text-[14px] text-fg outline-hidden placeholder:text-faint focus:border-focus/60"
          />
          <ErrorNote>{error}</ErrorNote>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button variant="danger" loading={busy} onClick={send}>
              <Flag className="size-4" /> Bildir
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
