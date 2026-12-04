"use client";

import { useEffect, useRef, useState } from "react";
import { Check, DoorOpen, RotateCw } from "lucide-react";
import { Button, cn } from "./ui";

function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Akan kumlu, dönen kum saati. */
function Hourglass() {
  return (
    <svg viewBox="0 0 64 64" className="size-14" aria-hidden>
      <defs>
        <clipPath id="hg-top-c">
          <path d="M20 12 H44 C44 23 35.5 27 32.8 31.5 H31.2 C28.5 27 20 23 20 12 Z" />
        </clipPath>
        <clipPath id="hg-bot-c">
          <path d="M31.2 32.5 H32.8 C35.5 37 44 41 44 52 H20 C20 41 28.5 37 31.2 32.5 Z" />
        </clipPath>
        <linearGradient id="hg-sand" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset="1" stopColor="#ffc15c" />
        </linearGradient>
      </defs>
      <g className="hg">
        <g clipPath="url(#hg-top-c)">
          <rect className="hg-top" x="18" y="18" width="28" height="14" fill="url(#hg-sand)" />
        </g>
        <g clipPath="url(#hg-bot-c)">
          <rect className="hg-bottom" x="18" y="40" width="28" height="13" fill="url(#hg-sand)" />
        </g>
        <line className="hg-stream" x1="32" y1="31" x2="32" y2="51" stroke="#ffc15c" strokeWidth="1.6" strokeLinecap="round" />
        <path
          d="M20 12 H44 C44 23 35.5 27 33 32 C35.5 37 44 41 44 52 H20 C20 41 28.5 37 31 32 C28.5 27 20 23 20 12 Z"
          fill="none"
          stroke="#eceef4"
          strokeOpacity="0.85"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect x="15" y="8" width="34" height="4" rx="2" fill="#eceef4" />
        <rect x="15" y="52" width="34" height="4" rx="2" fill="#eceef4" />
      </g>
    </svg>
  );
}

/**
 * "Çok fazla oda oluşturdun" uyarısı: kum saati, geri sayım halkası ve süre dolunca "Tekrar dene".
 */
export function RateLimitNotice({
  until,
  onClose,
  onRetry,
  onJoin,
}: {
  until: number;
  onClose: () => void;
  onRetry: () => void;
  onJoin: () => void;
}) {
  const total = useRef(Math.max(1000, until - Date.now()));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const left = Math.max(0, until - now);
  const ready = left === 0;
  const R = 54;
  const C = 2 * Math.PI * R;

  // Esc ile kapat
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  return (
    <div className="overlay-in fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-ink/85 p-4 backdrop-blur-xl" onClick={onClose}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="rl-title"
        aria-describedby="rl-text"
        onClick={(e) => e.stopPropagation()}
        className="edge-light noise relative w-full max-w-md animate-pop overflow-hidden rounded-[28px] bg-panel p-7 text-center shadow-[0_40px_120px_-30px_rgba(0,0,0,0.95)] sm:p-9"
      >
        <div
          className={cn(
            "pointer-events-none absolute left-1/2 top-0 size-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl transition-colors duration-700",
            ready ? "bg-break/20" : "bg-warn/15",
          )}
        />

        {/* Kum saati + geri sayım halkası */}
        <div className="relative mx-auto grid size-36 place-items-center">
          <svg viewBox="0 0 120 120" className="absolute inset-0 size-full -rotate-90">
            <circle cx="60" cy="60" r={R} fill="none" stroke="#1f2534" strokeWidth="5" />
            <circle
              cx="60"
              cy="60"
              r={R}
              fill="none"
              stroke={ready ? "#3ad8a0" : "#ffc15c"}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={ready ? 0 : C * (1 - left / total.current)}
              style={{ transition: "stroke-dashoffset 0.25s linear, stroke 0.5s" }}
            />
          </svg>
          <span
            className={cn(
              "grid size-24 place-items-center rounded-full border transition-colors duration-500",
              ready ? "border-break/40 bg-break/10" : "nudge border-warn/30 bg-warn/[0.08]",
            )}
          >
            {ready ? (
              <span className="check-pop grid size-14 place-items-center rounded-full bg-break text-ink">
                <Check className="size-7" strokeWidth={3} />
              </span>
            ) : (
              <Hourglass />
            )}
          </span>
        </div>

        <h2 id="rl-title" className="relative mt-6 text-[24px] font-bold tracking-tight">
          {ready ? "Hazırsın, tekrar dene" : "Biraz yavaşlayalım"}
        </h2>
        <p id="rl-text" className="relative mx-auto mt-2 max-w-xs text-pretty text-[14.5px] leading-relaxed text-fg-2">
          {ready
            ? "Bekleme süresi doldu. Artık yeni bir oda kurabilirsin."
            : "Kısa sürede çok fazla oda oluşturdun. Kötüye kullanımı önlemek için 10 dakikada en fazla 6 oda kurulabilir."}
        </p>

        <div className="relative mx-auto mt-6 w-fit rounded-2xl border border-line-soft bg-ink/50 px-6 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            {ready ? "Bekleme süresi" : "Tekrar deneyebilmene"}
          </p>
          <p
            className={cn(
              "mt-1 font-mono text-[34px] font-semibold tabular-nums leading-none tracking-tight transition-colors duration-500",
              ready ? "text-break" : "text-warn",
            )}
            aria-live="off"
          >
            {ready ? "Bitti" : clock(left)}
          </p>
        </div>

        <div className="relative mt-7 flex flex-col gap-2.5 sm:flex-row">
          {ready ? (
            <Button variant="primary" size="lg" className="w-full sm:flex-1" onClick={onRetry} autoFocus>
              <RotateCw className="size-4" /> Tekrar dene
            </Button>
          ) : (
            <Button variant="secondary" size="lg" className="w-full sm:flex-1" onClick={onClose} autoFocus>
              Tamam, bekleyeceğim
            </Button>
          )}
          <Button variant="ghost" size="lg" className="w-full sm:flex-1" onClick={onJoin}>
            <DoorOpen className="size-4" /> Odaya katıl
          </Button>
        </div>
        {!ready && (
          <p className="relative mt-4 text-[12.5px] text-muted">
            Zaten açık bir odan varsa davet linkiyle geri dönebilirsin.
          </p>
        )}
      </div>
    </div>
  );
}
