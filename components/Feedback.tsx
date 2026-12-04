"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Bug, CheckCircle2, Lightbulb, MessageSquare, type LucideIcon } from "lucide-react";

import { api } from "@/lib/client/session";
import { FEEDBACK_LIMITS, type FeedbackKind } from "@/lib/shared/types";
import { Button, ErrorNote, Input, Modal, cn } from "./ui";

const KINDS: { id: FeedbackKind; label: string; icon: LucideIcon; hint: string }[] = [
  { id: "bug", label: "Hata", icon: Bug, hint: "Ne yapıyordun, ne oldu? Ne olmasını bekliyordun?" },
  { id: "idea", label: "Öneri", icon: Lightbulb, hint: "Neyi daha iyi yapabiliriz, ne eklesek işine yarar?" },
  { id: "other", label: "Diğer", icon: MessageSquare, hint: "Aklındakini yaz." },
];

/** Logonun yanındaki "Beta" rozeti: tıklayınca geri bildirim penceresini açar. */
export function BetaBadge({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Odakoda beta sürümünde. Geri bildirim göndermek için tıkla."
        className={cn(
          "rounded-full border border-focus/35 bg-focus/10 px-1.5 py-px text-[10px] font-bold uppercase leading-[15px] tracking-wider text-focus transition hover:border-focus/60 hover:bg-focus/20",
          className,
        )}
      >
        Beta
      </button>
      <FeedbackModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Herhangi bir öğeyi geri bildirim düğmesine çevirir (ör. alt bilgi bağlantısı, oda içi simge). */
export function FeedbackButton({
  roomId,
  className,
  title,
  children,
}: {
  roomId?: string;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className} title={title} aria-label={title}>
        {children}
      </button>
      <FeedbackModal open={open} onClose={() => setOpen(false)} roomId={roomId} />
    </>
  );
}

export function FeedbackModal({ open, onClose, roomId }: { open: boolean; onClose: () => void; roomId?: string }) {
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const close = () => {
    onClose();
    // Kapanma animasyonu yok; gönderildiyse bir sonraki açılış temiz başlasın
    if (sent) {
      setSent(false);
      setMessage("");
      setEmail("");
      setKind("bug");
    }
    setError("");
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const res = await api(`/api/feedback`, {
      method: "POST",
      json: { kind, message, email, page: window.location.pathname, roomId },
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setSent(true);
  }

  const current = KINDS.find((k) => k.id === kind)!;
  const len = message.trim().length;

  return (
    <Modal
      open={open}
      onClose={close}
      title={sent ? "Teşekkürler!" : "Geri bildirim gönder"}
      description={sent ? undefined : "Odakoda beta sürümünde: hatalar, aksaklıklar ve kısa kesintiler olabilir. Gördüğün her şeyi bize yaz."}
    >
      {sent ? (
        <div className="animate-fade-up text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-break/30 bg-break/10">
            <CheckCircle2 className="size-7 text-break" />
          </span>
          <p className="mx-auto mt-4 max-w-xs text-sm leading-relaxed text-fg-2">
            Geri bildirimin bize ulaştı. Her birini okuyoruz; Odakoda'yı birlikte daha iyi yapıyoruz.
          </p>
          <Button className="mt-6 w-full" onClick={close}>
            Kapat
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Geri bildirim türü">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={kind === k.id}
                onClick={() => setKind(k.id)}
                className={cn(
                  "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-[13px] font-medium transition",
                  kind === k.id ? "border-focus/50 bg-focus/10 text-fg" : "border-line text-muted hover:border-[#2e3649] hover:text-fg-2",
                )}
              >
                <k.icon className={cn("size-[18px]", kind === k.id && "text-focus")} />
                {k.label}
              </button>
            ))}
          </div>

          <div>
            <textarea
              data-autofocus
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={FEEDBACK_LIMITS.message.max}
              rows={5}
              placeholder={current.hint}
              className="scroll-thin w-full resize-none rounded-xl border border-line bg-panel-2 px-3.5 py-3 text-sm leading-relaxed outline-none transition placeholder:text-faint focus:border-focus/50"
            />
            <p className={cn("mt-1 text-right text-[11px] tabular-nums", len > 0 && len < FEEDBACK_LIMITS.message.min ? "text-warn" : "text-faint")}>
              {len}/{FEEDBACK_LIMITS.message.max}
            </p>
          </div>

          <div>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={FEEDBACK_LIMITS.email}
              placeholder="E-posta (isteğe bağlı, sana dönmemizi istersen)"
            />
          </div>

          <ErrorNote>{error}</ErrorNote>

          <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={len < FEEDBACK_LIMITS.message.min}>
            Gönder
          </Button>
          <p className="text-center text-[11.5px] leading-relaxed text-faint">
            Gönderdiğin metinle birlikte bulunduğun sayfa, tarayıcı bilgisi ve bağlantı adresin kötüye kullanıma karşı kaydedilir.
          </p>
        </form>
      )}
    </Modal>
  );
}
