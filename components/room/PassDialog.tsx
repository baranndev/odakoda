"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Clock, Ticket, X } from "lucide-react";
import { Button, ErrorNote, Input, cn } from "../ui";
import { PassHero, PassMark } from "../pass/PassMark";
import { loadPasses, prettyCode, refreshSavedPasses, savePass, updatePassCredits, type SavedPass } from "@/lib/client/pass";
import { formatClock } from "@/lib/client/session";
import { PASS_EXTEND_MIN, type Ack, type RoomExtended } from "@/lib/shared/types";

type Call = <T = unknown>(event: string, payload?: unknown) => Promise<Parameters<Ack<T>>[0]>;

const HOURS = PASS_EXTEND_MIN / 60;

/** Odayı uzat penceresi: kayıtlı kodla tek tık ya da kodu yapıştırarak. */
export function PassDialog({
  open,
  onClose,
  roomId,
  remaining,
  call,
  toast,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  remaining: number;
  call: Call;
  toast: (text: string, tone?: "ok" | "error") => void;
}) {
  const [saved, setSaved] = useState<SavedPass[]>([]);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const reload = useCallback(async () => {
    setSaved(loadPasses());
    setSaved(await refreshSavedPasses());
  }, []);

  useEffect(() => {
    if (!open) return;
    setError("");
    setCode("");
    void reload();
    // Pass başka sekmede alındıysa geri dönünce listeyi yenile
    const onFocus = () => void reload();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("focus", onFocus);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, reload]);

  async function redeem(c: string) {
    const pretty = prettyCode(c);
    setBusy(pretty);
    setError("");
    const res = await call<{ expiresAt: number; creditsLeft: number }>("room:extend", { code: pretty });
    setBusy(null);
    if (!res.ok) {
      setError(res.error ?? "Bir hata oluştu.");
      if (/bitti|iptal/.test(res.error ?? "")) updatePassCredits(pretty, 0);
      setSaved(loadPasses());
      return;
    }
    const known = loadPasses().find((p) => p.code === pretty);
    if (known) updatePassCredits(pretty, res.data!.creditsLeft);
    else savePass({ code: pretty, credits: res.data!.creditsLeft + 1, creditsLeft: res.data!.creditsLeft });
    toast(res.data!.creditsLeft > 0 ? `Kodunda ${res.data!.creditsLeft} Pass kaldı.` : "Bu koddaki son Pass'i kullandın.", "ok");
    onClose();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (code.trim().length < 12) return setError("Pass kodunu eksiksiz yaz (ör. ODA-7KQ2-M9XT-4HPA).");
    void redeem(code);
  }

  if (!open || typeof document === "undefined") return null;
  const usable = saved.filter((p) => p.creditsLeft > 0);
  const empty = saved.filter((p) => p.creditsLeft <= 0);

  return createPortal(
    <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="pass-title">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm animate-[fade-up_.2s_ease-out_both]" onClick={onClose} />
      <div className="scroll-thin relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overflow-x-hidden rounded-3xl border border-pass/30 bg-panel p-6 shadow-[0_40px_120px_-30px_rgba(255,201,40,0.35)] animate-[pass-card_.5s_cubic-bezier(.2,1.2,.4,1)_both]">
        <div className="pointer-events-none absolute -top-28 left-1/2 size-80 -translate-x-1/2 rounded-full bg-pass/15 blur-3xl" />
        <button
          onClick={onClose}
          aria-label="Kapat"
          className="absolute right-4 top-4 z-10 grid size-8 place-items-center rounded-lg text-muted transition hover:bg-panel-3 hover:text-fg"
        >
          <X className="size-4" />
        </button>

        <div className="relative -mt-2 flex justify-center">
          <PassHero size={92} id="pass-dlg" />
        </div>
        <p className="relative -mt-2 text-center text-[12px] font-semibold uppercase tracking-[0.22em] text-pass animate-[fade-up_.45s_ease-out_.25s_both]">
          Oda Pass
        </p>
        <h2 id="pass-title" className="relative mt-1 text-center text-[22px] font-bold tracking-tight animate-[fade-up_.45s_ease-out_.3s_both]">
          Odayı {HOURS} saat uzat
        </h2>
        <p className="relative mt-1.5 text-center text-[14px] leading-relaxed text-fg-2 animate-[fade-up_.45s_ease-out_.35s_both]">
          Bir Pass, odayı <b className="text-fg">herkes için</b> {HOURS} saat daha açık tutar. Mesajlar, tahta ve dosyalar yerinde kalır.
        </p>
        <div className="relative mt-3 flex justify-center animate-[fade-up_.45s_ease-out_.4s_both]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-3 py-1 text-[12.5px] text-fg-2">
            <Clock className="size-3.5" /> Şu an <span className="font-mono tabular-nums text-fg">{formatClock(remaining)}</span> kaldı
          </span>
        </div>

        <div className="relative mt-5 space-y-2 animate-[fade-up_.45s_ease-out_.45s_both]">
          {usable.map((p) => (
            <div key={p.code} className="flex items-center gap-3 rounded-2xl border border-pass/25 bg-pass/[0.06] p-3">
              <PassMark id={`pm-${p.code}`} className="size-10 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[13px] tracking-wider text-fg">{p.code}</p>
                <p className="text-[12px] text-pass">
                  {p.creditsLeft} / {p.credits} Pass kaldı
                </p>
              </div>
              <button
                onClick={() => void redeem(p.code)}
                disabled={!!busy}
                className="pass-btn inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[13.5px] transition active:scale-[0.97] disabled:opacity-60"
              >
                {busy === p.code ? "Uzatılıyor…" : `+${HOURS} saat`}
              </button>
            </div>
          ))}
          {empty.length > 0 && usable.length === 0 && (
            <p className="rounded-xl border border-line-soft bg-panel-2 px-3 py-2 text-[12.5px] text-muted">
              Bu tarayıcıdaki {empty.length === 1 ? "kodun" : "kodların"} hakları bitti.
            </p>
          )}
        </div>

        <form onSubmit={submit} className="relative mt-4 animate-[fade-up_.45s_ease-out_.5s_both]">
          <label htmlFor="pass-code" className="mb-1.5 block text-[12.5px] font-medium text-muted">
            {usable.length ? "Başka bir kod" : "Pass kodun"}
          </label>
          <div className="flex gap-2">
            <Input
              id="pass-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="ODA-XXXX-XXXX-XXXX"
              autoComplete="off"
              spellCheck={false}
              className="font-mono uppercase tracking-wider placeholder:normal-case placeholder:tracking-normal"
            />
            <Button type="submit" variant="secondary" loading={!!busy && busy === prettyCode(code)} disabled={!!busy} className="shrink-0">
              Uzat
            </Button>
          </div>
          <div className="mt-2">
            <ErrorNote>{error}</ErrorNote>
          </div>
        </form>

        <div className="relative mt-5 flex items-center gap-3 border-t border-line-soft pt-4 animate-[fade-up_.45s_ease-out_.55s_both]">
          <Ticket className="size-5 shrink-0 text-pass" />
          <p className="flex-1 text-[13px] leading-snug text-muted">
            Pass'in yok mu? <span className="text-fg-2">5 Pass 100 TL.</span> Arkadaşlarınla bölüşebilirsin.
          </p>
          <a
            href={`/pass?oda=${encodeURIComponent(roomId)}`}
            target="_blank"
            rel="noopener"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-pass/40 px-3 text-[13px] font-semibold text-pass transition hover:bg-pass/10"
          >
            Pass al <ArrowUpRight className="size-3.5" />
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const CONFETTI = ["#ffe27a", "#ffc928", "#ffab12", "#fff3b8", "#ff9a5c"];

/** Biri odayı uzatınca herkeste birkaç saniye görünen sarı kutlama. */
export function PassCelebration({ event, meName }: { event: (RoomExtended & { seq: number }) | null; meName?: string }) {
  const [shown, setShown] = useState<(RoomExtended & { seq: number }) | null>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!event) return;
    setShown(event);
    setLeaving(false);
    const t1 = setTimeout(() => setLeaving(true), 4200);
    const t2 = setTimeout(() => setShown(null), 4600);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [event?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const pieces = useMemo(
    () =>
      Array.from({ length: 40 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.5,
        duration: 2 + Math.random() * 1.6,
        rotate: Math.random() * 360,
        drift: (Math.random() - 0.5) * 160,
        color: CONFETTI[i % CONFETTI.length],
        w: 6 + Math.random() * 6,
        h: 8 + Math.random() * 10,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown?.seq],
  );

  if (!shown || typeof document === "undefined") return null;
  const mine = shown.by === meName;
  const close = () => {
    setLeaving(true);
    setTimeout(() => setShown(null), 350);
  };

  return createPortal(
    <div className="fixed inset-0 z-[65] grid place-items-center overflow-hidden p-4" role="status" aria-live="polite" onClick={close}>
      <div className={cn("absolute inset-0 bg-black/55 backdrop-blur-[3px]", leaving ? "animate-[pass-out_.35s_ease-in_both]" : "animate-[fade-up_.25s_ease-out_both]")} />
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {pieces.map((p, i) => (
          <span
            key={i}
            className="absolute -top-6 block rounded-[2px]"
            style={
              {
                left: `${p.left}%`,
                width: p.w,
                height: p.h,
                background: p.color,
                animation: `confetti ${p.duration}s cubic-bezier(.25,.6,.4,1) ${p.delay}s both`,
                "--drift": `${p.drift}px`,
                "--rot": `${p.rotate}deg`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
      <div
        className={cn(
          "relative flex w-full max-w-sm flex-col items-center rounded-3xl border border-pass/35 bg-panel/95 px-6 pb-6 pt-2 text-center shadow-[0_40px_120px_-20px_rgba(255,201,40,0.45)]",
          leaving ? "animate-[pass-out_.35s_ease-in_both]" : "animate-[pass-card_.55s_cubic-bezier(.2,1.3,.4,1)_both]",
        )}
      >
        <PassHero size={104} id="pass-cel" />
        <p className="-mt-1 font-mono text-[34px] font-bold tabular-nums text-pass animate-[pass-stamp_.6s_cubic-bezier(.2,1.2,.4,1)_.35s_both]">
          +{Math.round(shown.minutes / 60)}:00:00
        </p>
        <p className="mt-2 text-[17px] font-semibold animate-[fade-up_.45s_ease-out_.55s_both]">
          {mine ? "Odayı uzattın!" : <><span className="text-pass">{shown.by}</span> odayı uzattı!</>}
        </p>
        <p className="mt-1 text-[13.5px] text-fg-2 animate-[fade-up_.45s_ease-out_.65s_both]">
          Oda {Math.round(shown.minutes / 60)} saat daha açık. Çalışmaya devam!
        </p>
      </div>
    </div>,
    document.body,
  );
}
