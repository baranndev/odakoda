import { cn } from "@/lib/cn";
import { LOGO_PATHS } from "../Logo";

/**
 * Oda Pass logosu: sarı bir bilet, içinde Odakoda logosu (kitap + ses dalgası).
 * Aynı sayfada birden fazla kullanılırsa gradyan kimlikleri çakışmasın diye `id` verilebilir.
 */
export function PassMark({ className, id = "pass-g" }: { className?: string; id?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff09a" />
          <stop offset="0.45" stopColor="#ffd23f" />
          <stop offset="1" stopColor="#ffab12" />
        </linearGradient>
        <mask id={`${id}-m`}>
          <rect width="64" height="64" fill="#fff" />
          <circle cx="4" cy="32" r="6.5" fill="#000" />
          <circle cx="60" cy="32" r="6.5" fill="#000" />
        </mask>
      </defs>
      <g mask={`url(#${id}-m)`}>
        <rect x="4" y="12" width="56" height="40" rx="9" fill={`url(#${id})`} />
        <rect x="4.75" y="12.75" width="54.5" height="38.5" rx="8.25" fill="none" stroke="#fff6c4" strokeOpacity="0.7" strokeWidth="1.5" />
        <path d="M45 17v30" stroke="#a86a00" strokeOpacity="0.45" strokeWidth="1.6" strokeDasharray="2.6 2.6" />
      </g>
      {/* Odakoda logosu (kitap + ses dalgası), biletin üstüne koyu baskı gibi */}
      <g transform="translate(11.9 18.1) scale(0.44)">
        <path d={LOGO_PATHS.full.left} fill="#2a1d00" />
        <path d={LOGO_PATHS.full.right} fill="#2a1d00" fillOpacity="0.72" />
        {LOGO_PATHS.full.bars.map((b) => (
          <rect key={b.x} x={b.x} y={b.y} width={b.w} height={b.h} rx={b.w / 2} fill="#2a1d00" />
        ))}
      </g>
      <path d="M52.5 28.5v7M49 32h7" stroke="#2a1d00" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

/** Animasyonlu büyük logo: arkada dönen ışınlar, nabız gibi parlayan hale, süzülen bilet. */
export function PassHero({ size = 112, className, id = "pass-hero" }: { size?: number; className?: string; id?: string }) {
  return (
    <div className={cn("relative grid place-items-center", className)} style={{ width: size * 1.7, height: size * 1.4 }}>
      <div
        aria-hidden
        className="absolute inset-0 animate-[pass-rays_14s_linear_infinite] opacity-60 motion-reduce:animate-none"
        style={{
          background:
            "repeating-conic-gradient(from 0deg, rgba(255,210,63,0.22) 0deg 9deg, transparent 9deg 24deg)",
          maskImage: "radial-gradient(closest-side, #000 35%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(closest-side, #000 35%, transparent 100%)",
        }}
      />
      <div
        aria-hidden
        className="absolute rounded-full bg-pass/35 blur-2xl animate-[pass-glow_2.4s_ease-in-out_infinite] motion-reduce:animate-none"
        style={{ width: size, height: size * 0.8 }}
      />
      <div className="animate-[pass-pop_.7s_cubic-bezier(.2,1.4,.4,1)_both]">
        <div className="animate-[pass-float_3.2s_ease-in-out_.7s_infinite] motion-reduce:animate-none">
          <div className="pass-shine rounded-[18%]" style={{ width: size, height: size }}>
            <PassMark id={id} className="size-full drop-shadow-[0_14px_30px_rgba(255,180,20,0.45)]" />
          </div>
        </div>
      </div>
    </div>
  );
}
