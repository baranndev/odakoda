"use client";

import { useEffect, useState } from "react";

/** Açılış sayfasındaki örnek Pomodoro: gerçekten geri sayar, sayfa canlı hissettirir. */
export function PomodoroMock({ size = 168, start = 18 * 60 + 4 }: { size?: number; start?: number }) {
  const total = 25 * 60;
  const [left, setLeft] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setLeft((v) => (v <= 1 ? total : v - 1)), 1000);
    return () => clearInterval(t);
  }, [total]);

  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#1f2534" strokeWidth="8" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#pm-g)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - left / total)}
          style={{ transition: "stroke-dashoffset 1s linear" }}
        />
        <defs>
          <linearGradient id="pm-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff6b4a" />
            <stop offset="1" stopColor="#ffb35c" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute text-center">
        <p className="font-mono font-semibold tabular-nums tracking-tight" style={{ fontSize: size * 0.2 }}>
          {mm}:{ss}
        </p>
        <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-focus">Odak</p>
      </div>
    </div>
  );
}

/** Oda süresi rozetindeki geri sayım. */
export function RoomCountdown({ start = 23 * 60 + 41 }: { start?: number }) {
  const [left, setLeft] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setLeft((v) => (v <= 1 ? 30 * 60 : v - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="font-mono tabular-nums">
      {String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}
    </span>
  );
}
