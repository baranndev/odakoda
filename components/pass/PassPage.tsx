"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Clock, Copy, KeyRound, Search, ShieldCheck, Trash2, Users, X } from "lucide-react";
import { Logo } from "../Logo";
import { SiteFooter } from "../SiteFooter";
import { Button, ErrorNote, Input, cn } from "../ui";
import { PassHero, PassMark } from "./PassMark";
import {
  forgetPass,
  formatTry,
  loadPasses,
  passApi,
  prettyCode,
  refreshSavedPasses,
  savePass,
  type PassConfig,
  type SavedPass,
} from "@/lib/client/pass";
import { PASS_EXTEND_MIN, PASS_MAX_AHEAD_MIN, PASS_PACKAGES, type PassInfo, type PassPackage } from "@/lib/shared/types";

const HOURS = PASS_EXTEND_MIN / 60;

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

export function PassPage() {
  const roomId = useSearchParams().get("oda")?.toLowerCase().replace(/[^a-z0-9]/g, "") || null;
  const [cfg, setCfg] = useState<PassConfig | null>(null);
  const [saved, setSaved] = useState<SavedPass[]>([]);
  const [buying, setBuying] = useState<PassPackage | null>(null);

  const reload = useCallback(async () => {
    setSaved(loadPasses());
    setSaved(await refreshSavedPasses());
  }, []);

  useEffect(() => {
    void passApi.config().then((r) => r.ok && setCfg(r.data));
    void reload();
  }, [reload]);

  const packages = cfg?.packages ?? PASS_PACKAGES;
  const best = packages.reduce((a, b) => (b.priceTry / b.credits < a.priceTry / a.credits ? b : a), packages[0]);

  return (
    <div className="min-h-dvh overflow-x-hidden">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        {roomId && (
          <a href={`/oda/${roomId}`} className="inline-flex items-center gap-1.5 text-[13.5px] text-fg-2 hover:text-fg">
            <ArrowLeft className="size-4" /> Odaya dön
          </a>
        )}
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-20 sm:px-6">
        {/* Giriş */}
        <section className="relative flex flex-col items-center pt-2 text-center">
          <div className="pointer-events-none absolute top-0 left-1/2 h-72 w-[38rem] max-w-full -translate-x-1/2 rounded-full bg-pass/10 blur-3xl" />
          <PassHero size={128} id="pass-page" />
          <p className="relative mt-1 text-[12.5px] font-semibold uppercase tracking-[0.24em] text-pass animate-[fade-up_.5s_ease-out_.25s_both]">
            Oda Pass
          </p>
          <h1 className="relative mt-2 max-w-2xl text-[32px] font-bold leading-[1.1] tracking-tight sm:text-[44px] animate-[fade-up_.5s_ease-out_.32s_both]">
            Süre bitti diye <span className="font-display font-normal italic text-pass">ders bitmesin.</span>
          </h1>
          <p className="relative mt-4 max-w-xl text-[15.5px] leading-relaxed text-fg-2 animate-[fade-up_.5s_ease-out_.4s_both]">
            Bir Pass, odanı <b className="text-fg">herkes için {HOURS} saat</b> uzatır. Üyelik yok, abonelik yok. Aldığın kodu istediğin
            zaman, istediğin odada kullan.
          </p>
          {roomId && (
            <p className="relative mt-4 inline-flex items-center gap-2 rounded-full border border-pass/30 bg-pass/10 px-3.5 py-1.5 text-[13px] text-pass animate-[fade-up_.5s_ease-out_.45s_both]">
              <Clock className="size-4" /> Satın aldıktan sonra oda sekmene dön: kodun orada hazır olur.
            </p>
          )}
        </section>

        {/* Paketler */}
        <section className="mx-auto mt-10 grid max-w-3xl gap-4 sm:grid-cols-2">
          {packages.map((p, i) => {
            const highlight = p.id === best.id && packages.length > 1;
            return (
              <div
                key={p.id}
                className={cn(
                  "relative flex flex-col overflow-hidden rounded-3xl border p-6 animate-[pass-card_.55s_cubic-bezier(.2,1.2,.4,1)_both]",
                  highlight
                    ? "border-pass/50 bg-gradient-to-b from-pass/[0.12] to-panel shadow-[0_30px_80px_-30px_rgba(255,201,40,0.45)]"
                    : "border-line bg-panel",
                )}
                style={{ animationDelay: `${0.45 + i * 0.1}s` }}
              >
                {highlight && (
                  <span className="absolute right-4 top-4">
                    <span className="pass-shine block rounded-full bg-pass px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#2a1d00]">
                      En avantajlı
                    </span>
                  </span>
                )}
                <div className="flex items-center gap-3">
                  <PassMark id={`pk-${p.id}`} className="size-12" />
                  <div>
                    <p className="text-[19px] font-bold">{p.label}</p>
                    <p className="text-[13px] text-muted">{p.credits * HOURS} saat ek süre</p>
                  </div>
                </div>
                <p className="mt-5 text-[38px] font-bold tracking-tight tabular-nums">
                  {formatTry(p.priceTry)}
                </p>
                {p.note && <p className={cn("text-[13.5px]", highlight ? "text-pass" : "text-fg-2")}>{p.note}</p>}
                <ul className="mt-4 flex-1 space-y-2 text-[13.5px] text-fg-2">
                  <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-break" /> Her Pass odayı {HOURS} saat uzatır</li>
                  <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-break" /> Arkadaşlarınla tek kodu paylaş</li>
                  <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-break" /> Süre sınırı yok, haklar bitene kadar geçerli</li>
                </ul>
                <button
                  onClick={() => setBuying(p)}
                  className={cn(
                    "mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-xl text-[15px] transition active:scale-[0.98]",
                    highlight ? "pass-btn pass-shine" : "border border-pass/40 font-semibold text-pass hover:bg-pass/10",
                  )}
                >
                  Satın al
                </button>
              </div>
            );
          })}
        </section>
        <p className="mt-4 text-center text-[12.5px] text-faint">
          {cfg?.testMode
            ? "Test modu açık: gerçek ödeme alınmaz, kartından para çekilmez."
            : "Ödemeler güvenli ödeme altyapısı üzerinden alınır; kart bilgilerin Odakoda'ya ulaşmaz."}
        </p>

        {/* Nasıl çalışır */}
        <section className="mx-auto mt-16 max-w-3xl">
          <h2 className="text-center text-[22px] font-bold tracking-tight">Nasıl çalışır?</h2>
          <ol className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              { icon: PassMark, title: "Pass al", text: "Paketini seç, ödemeyi tamamla." },
              { icon: KeyRound, title: "Kodunu al", text: "Kod bu tarayıcıya kaydedilir. Bir yere de not et." },
              { icon: Clock, title: "Odayı uzat", text: `Odada sayaca ya da "Uzat"a bas: oda ${HOURS} saat daha açık.` },
            ].map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="rounded-2xl border border-line-soft bg-panel p-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-7 place-items-center rounded-full bg-pass/15 text-[13px] font-bold text-pass">{i + 1}</span>
                  {Icon === PassMark ? <PassMark id="how-pm" className="size-6" /> : <Icon className="size-5 text-pass" />}
                </div>
                <p className="mt-3 font-semibold">{title}</p>
                <p className="mt-1 text-[13.5px] leading-snug text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Kodlarım */}
        <MyPasses saved={saved} onChange={reload} />

        {/* SSS */}
        <section className="mx-auto mt-16 max-w-3xl">
          <h2 className="text-center text-[22px] font-bold tracking-tight">Sık sorulanlar</h2>
          <div className="mt-6 space-y-2">
            {[
              {
                q: "Kodu arkadaşlarımla paylaşabilir miyim?",
                a: "Evet. Kodu bilen herkes kullanabilir; her kullanımda koddan 1 Pass düşer. Grupça alıp bölüşmek için idealdir.",
              },
              {
                q: "Oda en fazla ne kadar uzatılabilir?",
                a: `Oda aynı anda en fazla ${PASS_MAX_AHEAD_MIN / 60} saat ileriye uzatılabilir. Süre azalınca tekrar uzatabilirsin; Pass'lerin boşa gitmez.`,
              },
              {
                q: "Kodumu kaybedersem ne olur?",
                a: "Kod bu tarayıcıda saklanır; ödeme sonrası mutlaka bir yere kopyala. Kaybettiysen site yönetimi kalan haklarını yeni bir koda aktarabilir.",
              },
              {
                q: "Abonelik mi? Kartımdan her ay para çekilir mi?",
                a: "Hayır. Pass tek seferlik bir alımdır; otomatik yenileme yoktur.",
              },
              {
                q: "İade alabilir miyim?",
                a: "Evet. Koddan hiç Pass kullanılmadıysa 14 gün içinde tam iade alırsın. Mükerrer ödeme ve bizden kaynaklı arızalarda süre sınırı yoktur. Ayrıntılar İade Politikası sayfasında.",
              },
              {
                q: "Uzatılan odada ne değişir?",
                a: "Sadece süre uzar. Mesajlar, dosyalar, tahta ve kişiler aynen kalır. Oda 5 dakika boş kalırsa yine kapanır.",
              },
            ].map(({ q, a }) => (
              <details key={q} className="group rounded-2xl border border-line-soft bg-panel px-4 py-3 open:border-line">
                <summary className="cursor-pointer list-none font-medium marker:hidden">
                  <span className="flex items-center justify-between gap-3">
                    {q}
                    <span className="text-pass transition group-open:rotate-45">+</span>
                  </span>
                </summary>
                <p className="mt-2 text-[14px] leading-relaxed text-fg-2">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />

      <Checkout pkg={buying} cfg={cfg} roomId={roomId} onClose={() => setBuying(null)} onBought={reload} />
    </div>
  );
}

function MyPasses({ saved, onChange }: { saved: SavedPass[]; onChange: () => void }) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<(PassInfo & { code: string }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");

  async function check(e: FormEvent) {
    e.preventDefault();
    const c = prettyCode(code);
    setBusy(true);
    setError("");
    setResult(null);
    const r = await passApi.check(c);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setResult({ ...r.data, code: c });
    if (r.data.status === "active") {
      savePass({ code: c, credits: r.data.credits, creditsLeft: r.data.creditsLeft });
      onChange();
    }
  }

  return (
    <section className="mx-auto mt-16 max-w-3xl">
      <h2 className="text-center text-[22px] font-bold tracking-tight">Kodlarım</h2>
      <p className="mt-1 text-center text-[13.5px] text-muted">Bu tarayıcıya kaydedilen Pass kodları</p>

      {saved.length > 0 ? (
        <ul className="mt-5 space-y-2">
          {saved.map((p) => (
            <li key={p.code} className={cn("flex flex-wrap items-center gap-3 rounded-2xl border p-3", p.creditsLeft > 0 ? "border-pass/25 bg-pass/[0.05]" : "border-line-soft bg-panel opacity-70")}>
              <PassMark id={`my-${p.code}`} className="size-10 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[14px] tracking-wider">{p.code}</p>
                <p className={cn("text-[12.5px]", p.creditsLeft > 0 ? "text-pass" : "text-muted")}>
                  {p.creditsLeft > 0 ? `${p.creditsLeft} / ${p.credits} Pass kaldı` : "Hakları bitti"}
                </p>
              </div>
              <button
                onClick={async () => {
                  await copyText(p.code);
                  setCopied(p.code);
                  setTimeout(() => setCopied(""), 1600);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] text-fg-2 hover:text-fg"
              >
                {copied === p.code ? <Check className="size-4 text-break" /> : <Copy className="size-4" />}
                {copied === p.code ? "Kopyalandı" : "Kopyala"}
              </button>
              <button
                onClick={() => {
                  forgetPass(p.code);
                  onChange();
                }}
                title="Bu tarayıcıdan kaldır (kod geçerli kalır)"
                aria-label="Bu tarayıcıdan kaldır"
                className="grid size-9 place-items-center rounded-lg text-muted hover:bg-danger/10 hover:text-danger"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-5 rounded-2xl border border-dashed border-line px-4 py-6 text-center text-[13.5px] text-muted">
          Bu tarayıcıda kayıtlı kod yok.
        </p>
      )}

      <form onSubmit={check} className="mt-5 rounded-2xl border border-line-soft bg-panel p-4">
        <label htmlFor="check-code" className="mb-1.5 block text-[13px] font-medium text-fg-2">
          Elindeki kodu kontrol et ya da bu tarayıcıya ekle
        </label>
        <div className="flex gap-2">
          <Input
            id="check-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ODA-XXXX-XXXX-XXXX"
            autoComplete="off"
            spellCheck={false}
            className="font-mono uppercase tracking-wider placeholder:normal-case placeholder:tracking-normal"
          />
          <Button type="submit" loading={busy} disabled={code.trim().length < 12} className="shrink-0">
            <Search className="size-4" /> Kontrol et
          </Button>
        </div>
        <div className="mt-2">
          <ErrorNote>{error}</ErrorNote>
        </div>
        {result && (
          <div className="mt-3 rounded-xl border border-line-soft bg-ink/40 p-3 text-[13.5px]">
            <p className="font-semibold">
              {result.status === "active" ? (
                <span className="text-pass">{result.creditsLeft} / {result.credits} Pass kaldı</span>
              ) : (
                <span className="text-danger">Bu kod iptal edilmiş.</span>
              )}
            </p>
            {result.uses.length > 0 && (
              <ul className="mt-2 space-y-1 text-[12.5px] text-muted">
                {result.uses.slice(0, 8).map((u, i) => (
                  <li key={i} className="flex items-center gap-1.5">
                    <Users className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {u.nickname} · “{u.roomName}” ·{" "}
                      {new Date(u.at).toLocaleString("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

function Checkout({
  pkg,
  cfg,
  roomId,
  onClose,
  onBought,
}: {
  pkg: PassPackage | null;
  cfg: PassConfig | null;
  roomId: string | null;
  onClose: () => void;
  onBought: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const canPay = !!cfg?.testMode;

  useEffect(() => {
    if (!pkg) return;
    setError("");
    setCode(null);
    setCopied(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pkg]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pkg || typeof document === "undefined") return null;

  async function pay() {
    setBusy(true);
    setError("");
    const r = await passApi.testPurchase(pkg!.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    savePass({ code: r.data.code, credits: r.data.credits, creditsLeft: r.data.credits });
    setCode(r.data.code);
    onBought();
  }

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm animate-[fade-up_.2s_ease-out_both]" onClick={() => !busy && onClose()} />
      <div
        key={code ? "done" : "pay"}
        className="scroll-thin relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overflow-x-hidden rounded-3xl border border-pass/30 bg-panel p-6 shadow-[0_40px_120px_-30px_rgba(255,201,40,0.4)] animate-[pass-card_.5s_cubic-bezier(.2,1.2,.4,1)_both]"
      >
        <button
          onClick={onClose}
          disabled={busy}
          aria-label="Kapat"
          className="absolute right-4 top-4 z-10 grid size-8 place-items-center rounded-lg text-muted transition hover:bg-panel-3 hover:text-fg"
        >
          <X className="size-4" />
        </button>

        {!code ? (
          <>
            <h2 className="text-lg font-semibold tracking-tight">Ödeme</h2>
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-line-soft bg-panel-2 p-4">
              <PassMark id="co-pm" className="size-12 shrink-0" />
              <div className="flex-1">
                <p className="font-semibold">Oda Pass · {pkg.label}</p>
                <p className="text-[13px] text-muted">{pkg.credits} × {HOURS} saat oda uzatma</p>
              </div>
              <p className="text-[18px] font-bold tabular-nums">{formatTry(pkg.priceTry)}</p>
            </div>

            {cfg?.testMode ? (
              <div className="mt-4 flex gap-2.5 rounded-xl border border-info/30 bg-info/10 p-3 text-[13px] leading-relaxed text-[#b9c8ff]">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                <p>
                  <b>Test modu.</b> Gerçek ödeme alınmaz, kart bilgisi istenmez. Canlıda bu adımda güvenli ödeme sayfası açılacak.
                </p>
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-warn/30 bg-warn/10 p-3 text-[13px] text-warn">
                Ödeme altyapısı henüz bağlanmadı. Çok yakında!
              </p>
            )}

            <div className="mt-3">
              <ErrorNote>{error}</ErrorNote>
            </div>
            <button
              onClick={pay}
              disabled={busy || !canPay}
              className="pass-btn pass-shine mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] transition active:scale-[0.98] disabled:opacity-50"
            >
              {cfg?.testMode ? `Test ödemesini tamamla · ${formatTry(pkg.priceTry)}` : "Yakında"}
            </button>
            <p className="mt-3 text-center text-[12px] text-faint">
              Tek seferlik alım. Otomatik yenileme yoktur.{" "}
              <a href="/iade" target="_blank" className="underline hover:text-fg-2">
                İade politikası
              </a>
            </p>
          </>
        ) : (
          <div className="flex flex-col items-center text-center">
            <PassHero size={96} id="co-hero" />
            <p className="-mt-1 text-[12px] font-semibold uppercase tracking-[0.22em] text-pass animate-[fade-up_.45s_ease-out_.3s_both]">
              Pass'in hazır
            </p>
            <h2 className="mt-1 text-[22px] font-bold tracking-tight animate-[fade-up_.45s_ease-out_.35s_both]">{pkg.credits} Pass kodunda</h2>

            <div className="relative mt-5 w-full animate-[pass-reveal_.7s_cubic-bezier(.2,1,.3,1)_.45s_both]">
              <div className="pass-shine rounded-2xl border-2 border-dashed border-pass/60 bg-gradient-to-b from-pass/[0.14] to-pass/[0.04] px-4 py-4">
                <p className="text-[11.5px] font-medium uppercase tracking-wider text-muted">Pass kodun</p>
                <p className="mt-1 break-all font-mono text-[21px] font-bold tracking-[0.12em] text-pass sm:text-[23px]">{code}</p>
              </div>
            </div>
            <Button
              variant="secondary"
              className="mt-3 w-full animate-[fade-up_.45s_ease-out_.7s_both]"
              onClick={async () => {
                await copyText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? <Check className="size-4 text-break" /> : <Copy className="size-4" />}
              {copied ? "Kopyalandı" : "Kodu kopyala"}
            </Button>
            <p className="mt-3 text-[13px] leading-relaxed text-fg-2 animate-[fade-up_.45s_ease-out_.75s_both]">
              Kod bu tarayıcıya kaydedildi. Başka cihazda kullanmak ya da arkadaşınla paylaşmak için bir yere not et.
            </p>
            {roomId ? (
              <a
                href={`/oda/${roomId}`}
                className="pass-btn mt-5 inline-flex h-12 w-full items-center justify-center rounded-xl text-[15px] animate-[fade-up_.45s_ease-out_.8s_both]"
              >
                Odaya dön ve uzat
              </a>
            ) : (
              <button onClick={onClose} className="pass-btn mt-5 inline-flex h-12 w-full items-center justify-center rounded-xl text-[15px] animate-[fade-up_.45s_ease-out_.8s_both]">
                Tamam
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
