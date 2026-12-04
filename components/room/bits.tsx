"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { cn } from "../ui";
import type { Role } from "@/lib/shared/types";

const PALETTE = ["#7c9cff", "#3ad8a0", "#ff9a5c", "#e58cff", "#5cd0ff", "#ffc15c", "#ff7a9a", "#9be36b"];

export function colorFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function Avatar({ id, name, size = 36, online }: { id: string; name: string; size?: number; online?: boolean }) {
  const c = colorFor(id);
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <span
        className="grid size-full place-items-center rounded-full font-semibold"
        style={{
          background: `color-mix(in oklab, ${c} 22%, #151922)`,
          color: c,
          fontSize: size * 0.4,
          boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${c} 35%, transparent)`,
        }}
      >
        {name.trim().charAt(0).toLocaleUpperCase("tr")}
      </span>
      {online !== undefined && (
        <span
          className={cn(
            "absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-panel",
            online ? "bg-break" : "bg-faint",
          )}
        />
      )}
    </span>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  if (role === "member") return null;
  return (
    <span
      className={cn(
        "rounded-md px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider",
        role === "owner" ? "bg-focus/15 text-focus" : "bg-info/15 text-info",
      )}
    >
      {role === "owner" ? "Sahip" : "Mod"}
    </span>
  );
}

// ---------- Bildirimler (toast) ----------

type Toast = { id: number; text: string; tone: "error" | "ok" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "error") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-4 py-2.5 text-sm shadow-2xl animate-pop"
          >
            {t.tone === "error" ? (
              <AlertCircle className="size-4 shrink-0 text-danger" />
            ) : (
              <CheckCircle2 className="size-4 shrink-0 text-break" />
            )}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
