"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "./ui";

const STEPS = ["Oda kuruluyor", "Kanallar hazırlanıyor", "Davet linki ve QR kodu oluşturuluyor", "Pomodoro ayarlanıyor"];

/**
 * "Odayı oluştur"a basınca açılan tam ekran yükleme animasyonu.
 * done=true olduğunda halka dolar, onay işareti belirir.
 */
export function CreatingOverlay({ roomName, done }: { roomName: string; done: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (done) return setStep(STEPS.length);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 560);
    return () => clearInterval(t);
  }, [done]);

  const R = 52;
  const C = 2 * Math.PI * R;
  const progress = done ? 100 : Math.min(92, ((step + 1) / STEPS.length) * 92);

  return (
    <div
      role="status"
      aria-live="polite"
      className="overlay-in fixed inset-0 z-[70] grid place-items-center overflow-hidden bg-ink/92 px-6 backdrop-blur-xl"
    >
      <div className="bg-grid pointer-events-none absolute inset-0 opacity-70" />
      <div className="aurora-a pointer-events-none absolute left-1/2 top-1/2 size-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-focus/[0.14] blur-[110px]" />

      <div className="relative flex w-full max-w-sm flex-col items-center text-center">
        {/* Halka */}
        <div className="relative grid size-40 place-items-center">
          {done && <span className="burst absolute inset-6 rounded-full border-2 border-break/60" />}
          {!done &&
            [0, 1, 2].map((i) => (
              <span
                key={i}
                className="orbit absolute left-1/2 top-1/2 -ml-1 -mt-1 size-2 rounded-full"
                style={
                  {
                    "--r": `${70 + i * 6}px`,
                    "--d": `${3 + i * 0.6}s`,
                    // Her nokta halkanın farklı bir yerinden başlasın
                    animationDelay: `${-((3 + i * 0.6) * i) / 3}s`,
                    background: ["#ff6b4a", "#7c9cff", "#3ad8a0"][i],
                    boxShadow: `0 0 12px ${["#ff6b4a", "#7c9cff", "#3ad8a0"][i]}`,
                  } as React.CSSProperties
                }
              />
            ))}
          <svg viewBox="0 0 120 120" className="size-32">
            <defs>
              <linearGradient id="co-g" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#ff6b4a" />
                <stop offset="1" stopColor="#ffb35c" />
              </linearGradient>
            </defs>
            <circle cx="60" cy="60" r={R} fill="none" stroke="#1f2534" strokeWidth="7" />
            {done ? (
              <circle
                key="fill"
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke="#3ad8a0"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={C}
                strokeDashoffset={C}
                transform="rotate(-90 60 60)"
                className="ring-fill"
              />
            ) : (
              <g className="ring-spin">
                <circle
                  cx="60"
                  cy="60"
                  r={R}
                  fill="none"
                  stroke="url(#co-g)"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={`${C * 0.28} ${C}`}
                />
              </g>
            )}
          </svg>
          <span className="absolute grid place-items-center">
            {done ? (
              <span className="check-pop grid size-14 place-items-center rounded-full bg-break text-ink shadow-[0_0_40px_-4px_rgba(58,216,160,0.7)]">
                <Check className="size-7" strokeWidth={3} />
              </span>
            ) : (
              <span className="size-3 animate-pulse rounded-full bg-gradient-to-br from-focus to-focus-2 shadow-[0_0_20px] shadow-focus" />
            )}
          </span>
        </div>

        <p className="mt-8 text-[12px] font-semibold uppercase tracking-[0.22em] text-muted">
          {done ? "Odan hazır" : "Odan hazırlanıyor"}
        </p>
        <h2 className="mt-2 max-w-full truncate font-display text-[38px] italic leading-tight">{roomName}</h2>

        {/* İlerleme çubuğu */}
        <div className="mt-6 h-1 w-full overflow-hidden rounded-full bg-line-soft">
          <div
            className={cn("h-full rounded-full transition-[width] duration-500 ease-out", done ? "bg-break" : "bg-gradient-to-r from-focus to-focus-2")}
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Adımlar */}
        <ul className="mt-6 w-full space-y-2.5 text-left">
          {STEPS.map((s, i) => {
            const state = i < step ? "done" : i === step ? "active" : "wait";
            return (
              <li
                key={s}
                className={cn(
                  "flex items-center gap-3 text-[14px] transition-all duration-300",
                  state === "wait" ? "translate-y-0.5 opacity-35" : "opacity-100",
                )}
              >
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full border transition-colors duration-300",
                    state === "done" ? "border-break bg-break text-ink" : state === "active" ? "border-focus/60" : "border-line",
                  )}
                >
                  {state === "done" ? (
                    <Check className="size-3" strokeWidth={3.5} />
                  ) : state === "active" ? (
                    <Loader2 className="size-3 animate-spin text-focus" />
                  ) : null}
                </span>
                <span className={state === "done" ? "text-fg-2" : state === "active" ? "text-fg" : "text-muted"}>{s}</span>
              </li>
            );
          })}
        </ul>

        <p className={cn("mt-7 text-[13px] text-muted transition-opacity duration-300", done ? "opacity-100" : "opacity-0")}>
          Odaya giriyorsun…
        </p>
      </div>
    </div>
  );
}
