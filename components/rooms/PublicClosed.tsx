"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { cn } from "../ui";
import { api } from "@/lib/client/session";
import type { PublicRoomsStatus } from "@/lib/shared/types";

/** Herkese açık oda kurulabilir mi (yönetici kapatabilir). Sekmeye geri dönünce yenilenir. */
export function usePublicRoomsStatus() {
  const [status, setStatus] = useState<PublicRoomsStatus | null>(null);
  useEffect(() => {
    const load = () => void api<PublicRoomsStatus>("/api/rooms/public-status").then((r) => r.ok && setStatus(r.data));
    load();
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  return [status, setStatus] as const;
}

/**
 * "Şu anda herkese açık oda oluşturulamıyor" uyarısı.
 * flash değiştikçe (kilitli seçeneğe tıklanınca) uyarı bir kez parlar.
 */
export function PublicClosedNotice({ message, flash = 0, className }: { message: string; flash?: number; className?: string }) {
  return (
    <div
      key={flash}
      role="status"
      className={cn(
        "flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/[0.06] px-3.5 py-3",
        flash ? "animate-notice-flash" : "animate-fade-up",
        className,
      )}
    >
      <span className="animate-lock-pulse mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-warn/15 text-warn">
        <Lock className="size-3.5" />
      </span>
      <div className="min-w-0 text-[12.5px] leading-relaxed">
        <p className="font-semibold text-warn">Şu anda herkese açık oda oluşturamazsın</p>
        <p className="mt-0.5 text-fg-2">{message}</p>
      </div>
    </div>
  );
}

/**
 * "Açık oda kur" bağlantısı. Kapalıyken kilitli görünür; tıklanınca sallanır ve uyarı açılır
 * (inline: altında, popover: altında açılan küçük kutu).
 */
export function CreatePublicLink({
  status,
  href,
  className,
  lockedClassName,
  notice = "inline",
  children,
}: {
  status: PublicRoomsStatus | null;
  href: string;
  className?: string;
  lockedClassName?: string;
  notice?: "inline" | "popover";
  children: ReactNode;
}) {
  const [shake, setShake] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Popover dışına tıklanınca kapanır
  useEffect(() => {
    if (!open || notice !== "popover") return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open, notice]);

  if (status?.open !== false)
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );

  return (
    <div ref={box} className={cn("relative", notice === "inline" && "flex flex-col items-center")}>
      <button
        key={shake}
        type="button"
        aria-disabled
        aria-expanded={open}
        onClick={() => {
          setShake((n) => n + 1);
          setOpen(true);
        }}
        className={cn(className, lockedClassName, "cursor-not-allowed", shake > 0 && "animate-lock-shake")}
      >
        {children}
        <Lock className="size-3.5 text-warn" />
      </button>
      {open &&
        (notice === "popover" ? (
          <div className="absolute right-0 top-full z-30 mt-2 w-[min(320px,calc(100vw-32px))] rounded-xl bg-panel text-left shadow-xl">
            <PublicClosedNotice message={status.message} flash={shake} />
          </div>
        ) : (
          <PublicClosedNotice message={status.message} flash={shake} className="mt-4 max-w-sm text-left" />
        ))}
    </div>
  );
}

/** /odalar sayfasının üst çubuğundaki "Açık oda kur" (kapalıyken kilitli, uyarı açılır kutuda) */
export function CreatePublicHeaderLink({ className, children }: { className?: string; children: ReactNode }) {
  const [status] = usePublicRoomsStatus();
  return (
    <CreatePublicLink status={status} href="/olustur?acik=1" className={className} lockedClassName="opacity-70" notice="popover">
      {children}
    </CreatePublicLink>
  );
}
