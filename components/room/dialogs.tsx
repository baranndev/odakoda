"use client";

import { useEffect, useState, type FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Hash, Lock, Volume2 } from "lucide-react";
import { Button, ErrorNote, Input, Label, Modal, cn } from "../ui";
import { LIMITS, type ChannelType } from "@/lib/shared/types";

export function InviteDialog({
  open,
  onClose,
  roomId,
  locked,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  locked: boolean;
}) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState<"" | "link" | "code">("");

  useEffect(() => setUrl(`${window.location.origin}/oda/${roomId}`), [roomId]);

  async function copy(text: string, which: "link" | "code") {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(which);
    setTimeout(() => setCopied(""), 1800);
  }

  return (
    <Modal open={open} onClose={onClose} title="Arkadaşlarını davet et" description="Linki gönder ya da QR kodu telefonla okut.">
      {locked && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-warn/30 bg-warn/10 px-3.5 py-2.5 text-[13px] text-warn">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <span>Oda şu an kilitli. Yeni kişilerin katılabilmesi için oda sahibinin kilidi açması gerekir.</span>
        </div>
      )}
      <div className="grid place-items-center">
        <div className="rounded-2xl bg-white p-4 shadow-[0_20px_60px_-20px_rgba(255,107,74,0.45)]">
          {url && <QRCodeSVG value={url} size={196} level="M" bgColor="#ffffff" fgColor="#0a0c11" marginSize={0} />}
        </div>
      </div>
      <div className="mt-6 space-y-3">
        <div>
          <Label>Davet linki</Label>
          <div className="flex gap-2">
            <Input readOnly value={url} onFocus={(e) => e.target.select()} className="font-mono text-[13px]" />
            <Button variant="primary" onClick={() => copy(url, "link")} className="w-28 shrink-0">
              {copied === "link" ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied === "link" ? "Kopyalandı" : "Kopyala"}
            </Button>
          </div>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-line-soft bg-ink/40 px-3.5 py-2.5">
          <span className="text-[13px] text-muted">Oda kodu</span>
          <button
            onClick={() => copy(roomId, "code")}
            className="inline-flex items-center gap-2 font-mono text-[15px] font-semibold tracking-[0.2em] text-fg hover:text-focus"
          >
            {roomId}
            {copied === "code" ? <Check className="size-3.5 text-break" /> : <Copy className="size-3.5 text-muted" />}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function AddChannelDialog({
  open,
  onClose,
  initialType,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  initialType: ChannelType;
  onCreate: (name: string, type: ChannelType) => Promise<string | null>;
}) {
  const [type, setType] = useState<ChannelType>(initialType);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setType(initialType);
      setName("");
      setError("");
    }
  }, [open, initialType]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const err = await onCreate(name, type);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }

  const options: { t: ChannelType; icon: typeof Hash; title: string; text: string }[] = [
    { t: "text", icon: Hash, title: "Metin", text: "Mesaj, resim, video ve PDF" },
    { t: "voice", icon: Volume2, title: "Sesli", text: "Ses, kamera, ekran paylaşımı" },
  ];

  return (
    <Modal open={open} onClose={onClose} title="Kanal oluştur">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {options.map(({ t, icon: Icon, title, text }) => (
            <button
              type="button"
              key={t}
              onClick={() => setType(t)}
              className={cn(
                "rounded-xl border p-3.5 text-left transition",
                type === t ? "border-focus/60 bg-focus/[0.07]" : "border-line hover:border-faint",
              )}
            >
              <Icon className={cn("size-5", type === t ? "text-focus" : "text-muted")} />
              <p className="mt-2 text-sm font-semibold">{title}</p>
              <p className="mt-0.5 text-[12px] text-muted">{text}</p>
            </button>
          ))}
        </div>
        <div>
          <Label htmlFor="ch-name">Kanal adı</Label>
          <Input
            id="ch-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={LIMITS.channelName.max}
            placeholder={type === "text" ? "sorular" : "Grup Çalışması"}
          />
        </div>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!name.trim()}>
          Oluştur
        </Button>
      </form>
    </Modal>
  );
}

const REASONS = ["Yasa dışı içerik", "Müstehcen içerik", "Taciz veya zorbalık", "Nefret söylemi", "Telif ihlali", "Spam", "Diğer"];

export function ReportDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<string | null>;
}) {
  const [reason, setReason] = useState(REASONS[0]);
  const [detail, setDetail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setReason(REASONS[0]);
      setDetail("");
      setError("");
    }
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const err = await onSubmit(detail.trim() ? `${reason}: ${detail.trim()}` : reason);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mesajı bildir"
      description="Bildirilen içerik inceleme için saklanır ve otomatik silinmez. Kimliğin bildirilen kişiye gösterilmez."
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-[13px] transition",
                reason === r ? "border-danger/60 bg-danger/10 text-fg" : "border-line text-fg-2 hover:border-faint",
              )}
            >
              {r}
            </button>
          ))}
        </div>
        <div>
          <Label htmlFor="rep-detail">Açıklama (isteğe bağlı)</Label>
          <Input id="rep-detail" value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={LIMITS.reportReason - 30} />
        </div>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" variant="danger" className="w-full" loading={busy}>
          Bildir
        </Button>
      </form>
    </Modal>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  title,
  text,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  text: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={text}>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Vazgeç
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
