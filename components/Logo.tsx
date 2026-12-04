import Link from "next/link";
import { cn } from "@/lib/cn";
import { BetaBadge } from "./Feedback";

/**
 * Odakoda logosu: açık kitap (ders) ve üstünde yükselen ses dalgası (birlikte konuşma).
 *  - "full": üç çubuklu tam sürüm (24 px ve üstü)
 *  - "mini": tek kalın çubuklu sade sürüm (20 px ve altı; sekme simgesi gibi)
 * Sol sayfa turuncu, sağ sayfa şeftali, ses dalgası sarı.
 */
export const LOGO_COLORS = { tile: "#151922", left: "#ff6b4a", right: "#ffb35c", wave: "#ffd27a" } as const;

export const LOGO_PATHS = {
  full: {
    left: "M8 29q12-6.5 23 0v24q-11-6.5-23 0z",
    right: "M56 29q-12-6.5-23 0v24q11-6.5 23 0z",
    bars: [
      { x: 22.5, y: 13, w: 5.2, h: 10 },
      { x: 29.4, y: 7, w: 5.2, h: 16 },
      { x: 36.3, y: 13, w: 5.2, h: 10 },
    ],
  },
  mini: {
    left: "M5 28q13-7.5 25 0v29q-12-7.5-25 0z",
    right: "M59 28q-13-7.5-25 0v29q12-7.5 25 0z",
    bars: [{ x: 27.5, y: 5, w: 9, h: 17 }],
  },
} as const;

/** `id` eski kullanım için kabul edilir (gradyan yok, çakışma olmaz). */
export function LogoMark({
  className,
  variant = "full",
}: {
  className?: string;
  id?: string;
  variant?: "full" | "mini";
}) {
  const p = LOGO_PATHS[variant];
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden>
      <rect width="64" height="64" rx="16" fill={LOGO_COLORS.tile} />
      <rect x="0.5" y="0.5" width="63" height="63" rx="15.5" fill="none" stroke="#2a3142" />
      <path d={p.left} fill={LOGO_COLORS.left} />
      <path d={p.right} fill={LOGO_COLORS.right} />
      {p.bars.map((b) => (
        <rect key={b.x} x={b.x} y={b.y} width={b.w} height={b.h} rx={b.w / 2} fill={LOGO_COLORS.wave} />
      ))}
    </svg>
  );
}

export function Logo({ className, href = "/", beta = true }: { className?: string; href?: string; beta?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <Link href={href} className="inline-flex items-center gap-2.5" aria-label="Odakoda ana sayfa">
        <LogoMark />
        <span className="text-[17px] font-bold tracking-tight">
          odak<span className="text-focus">oda</span>
        </span>
      </Link>
      {beta && <BetaBadge />}
    </span>
  );
}
