"use client";

import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";

import { cn } from "@/lib/cn";

export { cn };

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const VARIANT: Record<Variant, string> = {
  primary:
    "bg-gradient-to-b from-focus-2 to-focus text-[#1a0c07] font-semibold shadow-[0_8px_24px_-8px_rgba(255,107,74,0.6),inset_0_1px_0_rgba(255,255,255,0.35)] hover:brightness-110",
  secondary: "bg-panel-3 text-fg border border-line hover:bg-[#222839] hover:border-[#2e3649]",
  ghost: "text-fg-2 hover:text-fg hover:bg-panel-3",
  danger: "bg-danger/10 text-danger border border-danger/30 hover:bg-danger/20",
};

const SIZE: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] rounded-lg gap-1.5",
  md: "h-10 px-4 text-sm rounded-xl gap-2",
  lg: "h-12 px-6 text-[15px] rounded-xl gap-2.5",
};

const BUTTON_BASE =
  "inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-all duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50";

/** Düğme görünümündeki bağlantılar için (ör. <Link className={buttonClass("primary")}>). */
export function buttonClass(variant: Variant = "secondary", size: Size = "md", className?: string) {
  return cn(BUTTON_BASE, VARIANT[variant], SIZE[size], className);
}

export function Button({
  variant = "secondary",
  size = "md",
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cn(
        BUTTON_BASE,
        VARIANT[variant],
        SIZE[size],
        className,
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...rest}
      className={cn(
        "h-11 w-full rounded-xl border border-line bg-ink/60 px-3.5 text-[15px] text-fg placeholder:text-faint outline-hidden transition focus:border-focus/60 focus:ring-4 focus:ring-focus/10",
        className,
      )}
    />
  );
}

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-fg-2">
      {children}
    </label>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
  id,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
  id: string;
}) {
  return (
    <label htmlFor={id} className="group flex cursor-pointer items-start gap-3 text-[13.5px] leading-relaxed text-fg-2">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className={cn(
          "mt-[3px] grid size-[18px] shrink-0 place-items-center rounded-[6px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-focus/60",
          checked ? "border-focus bg-focus" : "border-line bg-ink group-hover:border-faint",
        )}
      >
        <svg viewBox="0 0 12 12" className={cn("size-3 transition", checked ? "opacity-100" : "opacity-0")}>
          <path d="M2.5 6.2 5 8.5 9.5 3.5" fill="none" stroke="#1a0c07" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span>{children}</span>
    </label>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  width = "max-w-md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // onClose her render'da değişebilir; efekt yalnızca açılıp kapanınca çalışsın (odak tekrar tekrar sıfırlanmasın)
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // İçerikte data-autofocus işaretli alan varsa ona, yoksa ilk alana odaklan
    (ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? ref.current?.querySelector<HTMLElement>("input,button,textarea,select"))?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-[fade-up_.2s_ease-out_both]" onClick={onClose} />
      <div
        ref={ref}
        className={cn(
          "relative max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl border border-line bg-panel p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] scroll-thin animate-pop",
          width,
        )}
      >
        <button
          onClick={onClose}
          aria-label="Kapat"
          className="absolute right-4 top-4 grid size-8 place-items-center rounded-lg text-muted transition hover:bg-panel-3 hover:text-fg"
        >
          <X className="size-4" />
        </button>
        <h2 className="pr-8 text-lg font-semibold tracking-tight">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        <div className="mt-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <div role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[13px] text-[#ff8a9c]">
      {children}
    </div>
  );
}
