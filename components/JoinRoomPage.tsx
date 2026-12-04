"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ClipboardPaste,
  Clock,
  Link2,
  Loader2,
  Lock,
  Plus,
  ScanLine,
  Search,
  Smartphone,
  Users,
} from "lucide-react";
import { Button, buttonClass, cn } from "./ui";
import { Logo, LogoMark } from "./Logo";
import { api, formatClock, parseRoomInput } from "@/lib/client/session";
import type { RoomPreview } from "@/lib/shared/types";

type Lookup =
  | { kind: "idle" }
  | { kind: "invalid" }
  | { kind: "checking"; id: string }
  | { kind: "found"; preview: RoomPreview; offset: number }
  | { kind: "missing"; id: string };

const CODE_LEN = 8;

export function JoinRoomPage() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [lookup, setLookup] = useState<Lookup>({ kind: "idle" });
  const [going, setGoing] = useState(false);
  const [canPaste, setCanPaste] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setCanPaste(typeof navigator !== "undefined" && !!navigator.clipboard?.readText), []);

  const id = parseRoomInput(value);

  // Yazarken odayı bul (kısa gecikmeyle)
  useEffect(() => {
    if (!value.trim()) return setLookup({ kind: "idle" });
    if (!id) return setLookup({ kind: "invalid" });
    setLookup({ kind: "checking", id });
    let alive = true;
    const t = setTimeout(async () => {
      const res = await api<RoomPreview>(`/api/rooms/${id}`);
      if (!alive) return;
      if (res.ok) setLookup({ kind: "found", preview: res.data, offset: res.data.serverNow - Date.now() });
      else setLookup({ kind: "missing", id });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [value, id]);

  // Kalan süre canlı aksın
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lookup.kind !== "found") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [lookup.kind]);

  const found = lookup.kind === "found" ? lookup.preview : null;
  const full = !!found && found.online >= found.maxMembers;
  const blocked = !!found && (found.locked || full);
  const canGo = !!found && !blocked;

  function go(e?: FormEvent) {
    e?.preventDefault();
    if (!canGo || !found) return;
    setGoing(true);
    router.push(`/oda/${found.id}`);
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setValue(text.trim());
      inputRef.current?.focus();
    } catch {
      inputRef.current?.focus();
    }
  }

  const code = (id ?? "").slice(0, CODE_LEN);

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="bg-grid absolute inset-x-0 top-0 h-[700px]" />
        <div className="aurora-a absolute -right-48 -top-48 size-[620px] rounded-full bg-info/[0.12] blur-[120px]" />
        <div className="aurora-b absolute -left-40 bottom-0 size-[560px] rounded-full bg-focus/[0.09] blur-[120px]" />
      </div>

      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Logo />
        <Link href="/" className="ml-auto inline-flex items-center gap-1.5 text-[13.5px] text-fg-2 transition hover:text-fg">
          <ArrowLeft className="size-4" /> <span className="hidden sm:inline">Ana sayfa</span>
        </Link>
        <Link
          href="/olustur"
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel/70 px-3 py-1.5 text-[13px] text-fg-2 backdrop-blur transition hover:text-fg"
        >
          <Plus className="size-4" /> Oda oluştur
        </Link>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] items-start gap-12 px-4 pb-20 pt-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-16 lg:pt-14">
        <section className="animate-fade-up">
          <p className="inline-flex items-center gap-2 rounded-full border border-line bg-panel/70 px-3 py-1 text-[12.5px] text-fg-2 backdrop-blur">
            <Users className="size-3.5 text-info" /> Bir çalışma odasına katıl
          </p>
          <h1 className="mt-5 text-[40px] font-bold leading-[1.02] tracking-[-0.03em] sm:text-[52px]">
            Linki yapıştır,
            <br />
            <span className="font-display text-[1.1em] font-normal italic text-gradient">içeri gir.</span>
          </h1>
          <p className="mt-4 max-w-md text-pretty text-[16px] leading-relaxed text-fg-2">
            Sana gönderilen davet linkini ya da 8 haneli oda kodunu yaz. Odayı bulup sana gösterelim.
          </p>

          <form onSubmit={go} className="edge-light noise relative mt-9 overflow-hidden rounded-3xl bg-panel/85 p-6 backdrop-blur sm:p-8">
            <label htmlFor="room-code" className="text-[15px] font-semibold">
              Davet linki veya oda kodu
            </label>
            <div
              className={cn(
                "mt-3 flex items-center gap-2 rounded-2xl border bg-ink/60 pl-4 pr-2 transition focus-within:ring-4",
                lookup.kind === "invalid" || lookup.kind === "missing"
                  ? "border-danger/50 focus-within:ring-danger/10"
                  : lookup.kind === "found"
                    ? blocked
                      ? "border-warn/50 focus-within:ring-warn/10"
                      : "border-break/50 focus-within:ring-break/10"
                    : "border-line focus-within:border-focus/60 focus-within:ring-focus/10",
              )}
            >
              <Link2 className="size-[18px] shrink-0 text-muted" />
              <input
                ref={inputRef}
                id="room-code"
                autoFocus
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="odakoda.com/oda/k7m2xq9a"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                className="h-14 min-w-0 flex-1 bg-transparent text-[16px] text-fg outline-hidden placeholder:text-faint"
              />
              {canPaste && !value && (
                <button
                  type="button"
                  onClick={paste}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-panel-3 px-3 text-[13px] text-fg-2 transition hover:text-fg"
                >
                  <ClipboardPaste className="size-4" /> Yapıştır
                </button>
              )}
            </div>

            {/* Kod kutucukları */}
            <div className="mt-5 flex items-center gap-1.5 sm:gap-2" aria-hidden>
              {Array.from({ length: CODE_LEN }).map((_, i) => {
                const ch = code[i];
                return (
                  <span
                    key={i}
                    className={cn(
                      "grid h-11 min-w-0 flex-1 place-items-center rounded-xl border font-mono text-[18px] font-semibold uppercase transition-all duration-200 sm:h-12",
                      ch
                        ? lookup.kind === "found"
                          ? blocked
                            ? "border-warn/40 bg-warn/10 text-warn"
                            : "border-break/40 bg-break/10 text-break"
                          : lookup.kind === "missing"
                            ? "border-danger/40 bg-danger/10 text-danger"
                            : "border-line bg-panel-2 text-fg"
                        : "border-line-soft bg-ink/40 text-faint",
                    )}
                    style={ch ? { transitionDelay: `${i * 25}ms` } : undefined}
                  >
                    {ch ?? "·"}
                  </span>
                );
              })}
            </div>

            {/* Sonuç */}
            <div className="mt-6 min-h-[132px]">
              {lookup.kind === "idle" && (
                <p className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-muted">
                  <Search className="mt-0.5 size-4 shrink-0" />
                  Linkin tamamını yapıştırabilirsin, kodu biz ayıklarız.
                </p>
              )}
              {lookup.kind === "invalid" && (
                <p className="flex animate-pop items-start gap-2.5 text-[13.5px] leading-relaxed text-danger">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  Bu bir oda linkine ya da koduna benzemiyor. Kod 8 karakterdir, örneğin k7m2xq9a.
                </p>
              )}
              {lookup.kind === "checking" && (
                <p className="flex items-center gap-2.5 text-[13.5px] text-fg-2">
                  <Loader2 className="size-4 animate-spin text-focus" /> Oda aranıyor…
                </p>
              )}
              {lookup.kind === "missing" && (
                <div className="animate-pop rounded-2xl border border-danger/25 bg-danger/[0.06] p-4">
                  <p className="flex items-center gap-2 text-[14px] font-semibold text-danger">
                    <AlertCircle className="size-4" /> Oda bulunamadı
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-fg-2">
                    Kod hatalı olabilir ya da oda silinmiş olabilir. Odalar 30 dakika sonra ya da 5 dakika boş kalınca silinir.
                  </p>
                </div>
              )}
              {found && (
                <div
                  className={cn(
                    "animate-pop rounded-2xl border p-4",
                    blocked ? "border-warn/25 bg-warn/[0.06]" : "border-break/25 bg-break/[0.06]",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <LogoMark className="size-10 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-[11px] font-semibold uppercase tracking-wider", blocked ? "text-warn" : "text-break")}>
                        {found.locked ? "Oda kilitli" : full ? "Oda dolu" : "Oda bulundu"}
                      </p>
                      <p className="truncate text-[17px] font-semibold">{found.name}</p>
                    </div>
                    {found.locked && <Lock className="size-5 shrink-0 text-warn" />}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-[12.5px]">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-fg-2">
                      <Clock className="size-3.5" />
                      <span className="font-mono tabular-nums">{formatClock(found.expiresAt - (now + (lookup.kind === "found" ? lookup.offset : 0)))}</span> kaldı
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-fg-2">
                      <Users className="size-3.5" /> {found.online}/{found.maxMembers} kişi içeride
                    </span>
                  </div>
                  {blocked && (
                    <p className="mt-3 text-[13px] leading-relaxed text-fg-2">
                      {found.locked
                        ? "Oda sahibi şu an yeni katılımcı kabul etmiyor. Kilidi açması için ona haber verebilirsin."
                        : "Odada en fazla kişi sayısına ulaşıldı. Birisi ayrılınca tekrar dene."}
                    </p>
                  )}
                </div>
              )}
            </div>

            <Button type="submit" variant="primary" size="lg" className="group mt-4 h-14 w-full text-[16px]" loading={going} disabled={!canGo}>
              {going ? (
                "Odaya gidiliyor…"
              ) : (
                <>
                  Devam et <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </Button>
            <p className="mt-3 text-center text-[12.5px] text-muted">Sonraki adımda takma adını yazıp içeri gireceksin.</p>
          </form>

          <p className="mt-6 text-center text-[13.5px] text-muted">
            Henüz bir odan yok mu?{" "}
            <Link href="/olustur" className="font-medium text-fg-2 underline decoration-line underline-offset-4 hover:text-fg hover:decoration-focus">
              Yeni oda oluştur
            </Link>
          </p>
        </section>

        <aside className="hidden animate-fade-up [animation-delay:120ms] lg:sticky lg:top-8 lg:block">
          <QrIllustration />
        </aside>
      </main>
    </div>
  );
}

/** Telefon kamerasıyla QR okutma çizimi. */
function QrIllustration() {
  const n = 21;
  const finder = (x: number, y: number) =>
    [[0, 0], [n - 7, 0], [0, n - 7]].some(([fx, fy]) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7);
  const cells: [number, number][] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!finder(x, y) && (x * 5 + y * 11 + x * y) % 7 < 3) cells.push([x, y]);

  return (
    <div className="relative">
      <div className="glow-focus absolute -inset-16 -z-10 opacity-40 blur-3xl" />
      <p className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-faint">
        <ScanLine className="size-3.5" /> QR ile mi davet edildin?
      </p>

      <div className="edge-light noise relative overflow-hidden rounded-3xl bg-panel p-8">
        <div className="relative mx-auto w-[230px]">
          {/* Telefon */}
          <div className="relative rounded-[38px] border border-line bg-ink p-3 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.9)]">
            <div className="absolute left-1/2 top-3 z-10 h-5 w-20 -translate-x-1/2 rounded-full bg-black" />
            <div className="relative overflow-hidden rounded-[28px] bg-[#0d0f16] px-5 pb-6 pt-12">
              <p className="text-center text-[11px] font-medium text-muted">Kamera</p>
              <div className="relative mx-auto mt-4 aspect-square w-full">
                {/* Vizör köşeleri */}
                {["left-0 top-0 border-l-2 border-t-2 rounded-tl-xl", "right-0 top-0 border-r-2 border-t-2 rounded-tr-xl", "left-0 bottom-0 border-l-2 border-b-2 rounded-bl-xl", "right-0 bottom-0 border-r-2 border-b-2 rounded-br-xl"].map((c) => (
                  <span key={c} className={`absolute size-7 border-focus ${c}`} />
                ))}
                <div className="absolute inset-3 rounded-lg bg-[#eceef4] p-2">
                  <svg viewBox={`0 0 ${n} ${n}`} className="size-full" aria-hidden>
                    {[[0, 0], [n - 7, 0], [0, n - 7]].map(([x, y]) => (
                      <g key={`${x}-${y}`}>
                        <rect x={x} y={y} width="7" height="7" rx="1.6" fill="#0a0c11" />
                        <rect x={x + 1} y={y + 1} width="5" height="5" rx="1" fill="#eceef4" />
                        <rect x={x + 2} y={y + 2} width="3" height="3" rx="0.7" fill="#ff6b4a" />
                      </g>
                    ))}
                    {cells.map(([x, y]) => (
                      <rect key={`${x}.${y}`} x={x + 0.08} y={y + 0.08} width="0.84" height="0.84" rx="0.25" fill="#0a0c11" />
                    ))}
                  </svg>
                </div>
                {/* Tarama çizgisi */}
                <div className="scan-line absolute inset-x-1 h-0.5 rounded-full bg-focus shadow-[0_0_16px_2px_rgba(255,107,74,0.6)]" />
              </div>
              <div className="mt-5 flex items-center gap-2 rounded-xl border border-line-soft bg-panel/80 px-3 py-2">
                <LogoMark className="size-6 shrink-0" />
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-semibold">odakoda.com</p>
                  <p className="truncate text-[10px] text-muted">Odayı aç</p>
                </div>
                <ArrowRight className="ml-auto size-3.5 shrink-0 text-focus" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <ul className="mt-6 space-y-3">
        {[
          [Smartphone, "Telefon kamerasını aç", "Ayrı bir uygulama gerekmez."],
          [ScanLine, "QR koda doğrult", "Çıkan bağlantıya dokun, oda açılır."],
          [Link2, "Bilgisayardaysan", "Linki ya da kodu soldaki alana yapıştır."],
        ].map(([I, t, d]) => {
          const Icon = I as typeof Link2;
          return (
            <li key={t as string} className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-panel-2">
                <Icon className="size-4 text-info" />
              </span>
              <div>
                <p className="text-[14px] font-semibold">{t as string}</p>
                <p className="text-[13px] text-muted">{d as string}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <Link href="/olustur" className={buttonClass("ghost", "md", "mt-5 -ml-3")}>
        <Plus className="size-4" /> Kendi odanı kur
      </Link>
    </div>
  );
}
