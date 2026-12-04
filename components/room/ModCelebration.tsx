"use client";

import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { Hash, MessageSquareX, ShieldCheck, Timer, UserX } from "lucide-react";
import { Button } from "../ui";

const POWERS = [
  { icon: Hash, title: "Kanal yönetimi", text: "Metin ve sesli kanal oluşturabilir, silebilirsin." },
  { icon: Timer, title: "Pomodoro kontrolü", text: "Ortak sayacı başlatabilir, durdurabilir, molaya geçirebilirsin." },
  { icon: MessageSquareX, title: "Mesaj silme", text: "Kurallara uymayan mesajları herkes için silebilirsin." },
  { icon: UserX, title: "Odadan çıkarma", text: "Sorun çıkaran üyeleri odadan çıkarabilirsin." },
];

const CONFETTI_COLORS = ["#ff6b4a", "#ff9a5c", "#ffd27a", "#3ad8a0", "#7c9cff", "#e58cff"];

export function ModCelebration({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Her açılışta farklı konfeti yağmuru
  const pieces = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.6,
        duration: 2.2 + Math.random() * 1.6,
        rotate: Math.random() * 360,
        drift: (Math.random() - 0.5) * 160,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        w: 6 + Math.random() * 6,
        h: 8 + Math.random() * 10,
        round: Math.random() > 0.7,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open],
  );

  // onClose her render'da yeni bir fonksiyon olabilir; efektleri tetiklemesin diye ref'te tutulur.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => (e.key === "Escape" || e.key === "Enter") && closeRef.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center overflow-hidden p-4" role="dialog" aria-modal="true" aria-labelledby="mod-title">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-[fade-up_.25s_ease-out_both]" onClick={onClose} />

      {/* Konfeti */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {pieces.map((p, i) => (
          <span
            key={i}
            className="absolute -top-6 block"
            style={
              {
                left: `${p.left}%`,
                width: p.w,
                height: p.round ? p.w : p.h,
                background: p.color,
                borderRadius: p.round ? "999px" : "2px",
                animation: `confetti ${p.duration}s cubic-bezier(.25,.6,.4,1) ${p.delay}s both`,
                "--drift": `${p.drift}px`,
                "--rot": `${p.rotate}deg`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      <div className="scroll-thin relative max-h-[calc(100dvh-2rem)] w-full max-w-lg animate-[mod-card_.55s_cubic-bezier(.2,1.3,.4,1)_both] overflow-y-auto overflow-x-hidden rounded-3xl border border-info/30 bg-panel p-6 text-center shadow-[0_40px_120px_-20px_rgba(124,156,255,0.35)] sm:p-7">
        <div className="pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-info/20 blur-3xl" />

        {/* Rozet */}
        <div className="relative mx-auto mt-2 grid size-20 place-items-center">
          <span className="absolute inset-0 rounded-full border-2 border-info/50 animate-[mod-ring_1.8s_ease-out_.3s_infinite]" />
          <span className="absolute inset-0 rounded-full border-2 border-info/40 animate-[mod-ring_1.8s_ease-out_.9s_infinite]" />
          <span className="grid size-20 place-items-center rounded-full bg-gradient-to-b from-[#9db4ff] to-info shadow-[0_10px_40px_-6px_rgba(124,156,255,0.8),inset_0_2px_0_rgba(255,255,255,0.4)] animate-[mod-badge_.7s_cubic-bezier(.2,1.5,.4,1)_.15s_both]">
            <ShieldCheck className="size-9 text-[#0d1330]" strokeWidth={2.2} />
          </span>
        </div>

        <p className="relative mt-5 text-[13px] font-semibold uppercase tracking-[0.2em] text-info animate-[fade-up_.5s_ease-out_.35s_both]">
          Yeni rol
        </p>
        <h2 id="mod-title" className="relative mt-1.5 text-[24px] font-bold tracking-tight sm:text-[26px] animate-[fade-up_.5s_ease-out_.42s_both]">
          Tebrikler, artık <span className="font-display text-[1.15em] font-normal italic text-info">moderatörsün!</span>
        </h2>
        <p className="relative mt-2 text-[14px] text-fg-2 animate-[fade-up_.5s_ease-out_.5s_both]">
          Oda sahibi sana güvendi. Artık şunları yapabilirsin:
        </p>

        <ul className="relative mt-5 grid gap-2 text-left sm:grid-cols-2">
          {POWERS.map(({ icon: Icon, title, text }, i) => (
            <li
              key={title}
              className="flex items-start gap-3 rounded-xl border border-line-soft bg-panel-2 p-3 animate-[fade-up_.45s_ease-out_both] sm:flex-col sm:gap-2"
              style={{ animationDelay: `${0.6 + i * 0.09}s` }}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-info/12 text-info">
                <Icon className="size-[18px]" />
              </span>
              <span>
                <span className="block text-[14px] font-semibold">{title}</span>
                <span className="block text-[12.5px] leading-snug text-muted">{text}</span>
              </span>
            </li>
          ))}
        </ul>

        <p className="relative mt-4 text-[12px] leading-relaxed text-faint animate-[fade-up_.45s_ease-out_1s_both]">
          Oda sahibini ve diğer moderatörleri çıkaramaz, rol veremezsin.
        </p>

        <Button
          variant="primary"
          size="lg"
          onClick={onClose}
          className="relative mt-5 w-full animate-[fade-up_.45s_ease-out_1.05s_both]"
        >
          Harika, anladım
        </Button>
      </div>
    </div>,
    document.body,
  );
}
