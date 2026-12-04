"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  DoorOpen,
  Globe,
  Hash,
  Lock,
  Link2,
  QrCode,
  ShieldCheck,
  Sparkles,
  Timer,
  Trash2,
  Users,
  Volume2,
} from "lucide-react";
import { Button, ErrorNote, cn } from "./ui";
import { Logo, LogoMark } from "./Logo";
import { ConsentFields } from "./EntryDialogs";
import { Avatar } from "./room/bits";
import { CreatingOverlay } from "./CreatingOverlay";
import { RateLimitNotice } from "./RateLimitNotice";
import { PublicClosedNotice, usePublicRoomsStatus } from "./rooms/PublicClosed";
import { api, formatClock, setToken } from "@/lib/client/session";
import { LIMITS, ROOM_CATEGORIES, isRoomCategory, type RoomCategory } from "@/lib/shared/types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SUGGESTIONS = ["YKS Matematik Kampı", "Vize haftası", "Kodlama kampı", "İngilizce pratik", "KPSS tarih tekrarı"];

function Step({ n, title, done, last, children }: { n: number; title: string; done: boolean; last?: boolean; children: React.ReactNode }) {
  return (
    <div className="relative pl-12">
      {!last && (
        <span
          className={cn("absolute -bottom-6 left-4 top-10 w-px transition-colors duration-500", done ? "bg-focus/50" : "bg-line")}
          aria-hidden
        />
      )}
      <span
        className={cn(
          "absolute left-0 top-0 grid size-8 place-items-center rounded-full border font-mono text-[13px] transition-colors duration-300",
          done ? "border-focus bg-focus text-[#1a0c07]" : "border-line bg-panel-2 text-fg-2",
        )}
      >
        {done ? <Check className="size-4" strokeWidth={3} /> : n}
      </span>
      <p className="pt-1 text-[15px] font-semibold">{title}</p>
      <div className="mt-3">{children}</div>
    </div>
  );
}

const field =
  "h-12 w-full rounded-xl border border-line bg-ink/60 px-4 text-[15px] text-fg placeholder:text-faint outline-hidden transition focus:border-focus/60 focus:ring-4 focus:ring-focus/10";

export function CreateRoomPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [category, setCategory] = useState<RoomCategory | null>(null);
  const [error, setError] = useState("");
  // Yönetici herkese açık oda kurmayı kapatabilir: kart kilitlenir, tıklayınca sallanır ve uyarı parlar
  const [pubStatus, setPubStatus] = usePublicRoomsStatus();
  const pubClosed = pubStatus?.open === false;
  const [shake, setShake] = useState(0);

  // "/olustur?acik=1&kategori=yks": açık odalar listesindeki "ilk odayı sen kur" düğmesinden gelince
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("acik") === "1") setIsPublic(true);
    const k = q.get("kategori");
    if (isRoomCategory(k)) setCategory(k);
  }, []);
  // Kapalıysa "herkese açık" seçimi özel odaya döner
  useEffect(() => {
    if (pubClosed && isPublic) setIsPublic(false);
  }, [pubClosed, isPublic]);
  const [busy, setBusy] = useState(false);
  /** Oluşturma animasyonu: null = kapalı, working = sunucu çalışıyor, done = hazır */
  const [phase, setPhase] = useState<null | "working" | "done">(null);
  /** Hız sınırına takılınca: tekrar denenebilecek an ve uyarının açık olup olmadığı */
  const [limitUntil, setLimitUntil] = useState<number | null>(null);
  const [limitOpen, setLimitOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!limitUntil) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= limitUntil && !limitOpen) setLimitUntil(null);
    }, 500);
    return () => clearInterval(t);
  }, [limitUntil, limitOpen]);
  const limited = limitUntil !== null && limitUntil > now;

  const nameOk = name.trim().length >= LIMITS.roomName.min;
  const nickOk = nickname.trim().length >= LIMITS.nickname.min;
  const consentOk = terms && privacy;
  const visibilityOk = !isPublic || category !== null;
  const ready = nameOk && nickOk && consentOk && visibilityOk;

  async function submit(e?: FormEvent, skipLimit = false) {
    e?.preventDefault();
    if (!ready || busy) return;
    if (limited && !skipLimit) return setLimitOpen(true);
    setError("");
    setBusy(true);
    setPhase("working");
    const started = Date.now();
    const res = await api<{ roomId: string; token: string }>("/api/rooms", {
      method: "POST",
      json: { name, nickname, acceptTerms: terms, acceptPrivacy: privacy, isPublic, category: isPublic ? category : null },
    });
    if (!res.ok) {
      // Hata olursa animasyon kapanır, form olduğu gibi geri gelir
      setPhase(null);
      setBusy(false);
      if (res.code === "rate_limited") {
        setLimitUntil(Date.now() + (res.retryAfterMs ?? 60_000));
        setNow(Date.now());
        return setLimitOpen(true);
      }
      // Sayfa açıkken yönetici kapattıysa: kartı kilitle, uyarıyı göster
      if (res.code === "public_closed") {
        setPubStatus({ open: false, message: res.error.replace(/^Şu anda herkese açık oda oluşturulamıyor\.\s*/, "") });
        setShake((n) => n + 1);
        return;
      }
      return setError(res.error);
    }
    setToken(res.data.roomId, res.data.token);
    const url = `/oda/${res.data.roomId}`;
    router.prefetch(url);
    // Animasyon yarıda kesilmesin: adımlar en az bir tur dönsün
    await sleep(Math.max(0, 2300 - (Date.now() - started)));
    setPhase("done");
    await sleep(1100);
    router.push(url);
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="bg-grid absolute inset-x-0 top-0 h-[700px]" />
        <div className="aurora-a absolute -left-48 -top-48 size-[620px] rounded-full bg-focus/[0.12] blur-[120px]" />
        <div className="aurora-b absolute -right-40 bottom-0 size-[560px] rounded-full bg-info/[0.08] blur-[120px]" />
      </div>

      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Logo />
        <Link href="/" className="ml-auto inline-flex items-center gap-1.5 text-[13.5px] text-fg-2 transition hover:text-fg">
          <ArrowLeft className="size-4" /> <span className="hidden sm:inline">Ana sayfa</span>
        </Link>
        <Link
          href="/katil"
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel/70 px-3 py-1.5 text-[13px] text-fg-2 backdrop-blur transition hover:text-fg"
        >
          <DoorOpen className="size-4" /> Odaya katıl
        </Link>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] items-start gap-12 px-4 pb-20 pt-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:gap-16 lg:pt-14">
        {/* Form */}
        <section className="animate-fade-up">
          <p className="inline-flex items-center gap-2 rounded-full border border-line bg-panel/70 px-3 py-1 text-[12.5px] text-fg-2 backdrop-blur">
            <Sparkles className="size-3.5 text-focus" /> Yeni çalışma odası
          </p>
          <h1 className="mt-5 text-[40px] font-bold leading-[1.02] tracking-[-0.03em] sm:text-[52px]">
            Odanı <span className="font-display text-[1.1em] font-normal italic text-gradient">kur,</span>
            <br />
            linki gönder.
          </h1>
          <p className="mt-4 max-w-md text-pretty text-[16px] leading-relaxed text-fg-2">
            Hesap açmana gerek yok. Oda 30 dakika açık kalır, sonra içindeki her şeyle birlikte silinir.
          </p>

          <form onSubmit={submit} className="edge-light noise relative mt-9 space-y-8 overflow-hidden rounded-3xl bg-panel/85 p-6 backdrop-blur sm:p-8">
            <Step n={1} title="Odaya bir ad ver" done={nameOk && visibilityOk}>
              <div className="relative">
                <input
                  id="room-name"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={LIMITS.roomName.max}
                  placeholder="Örn. YKS Matematik Kampı"
                  autoComplete="off"
                  aria-label="Oda adı"
                  className={cn(field, "pr-16")}
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono text-[11.5px] text-faint">
                  {name.length}/{LIMITS.roomName.max}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setName(s)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[12.5px] transition",
                      name === s ? "border-focus/50 bg-focus/10 text-focus" : "border-line-soft bg-panel-2/60 text-muted hover:border-line hover:text-fg-2",
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>

              {/* Görünürlük: özel (yalnızca link) ya da herkese açık (listede görünür) */}
              <div className="mt-5 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Oda görünürlüğü">
                {[
                  { pub: false, icon: Lock, title: "Özel oda", text: "Sadece linki olanlar girer" },
                  { pub: true, icon: Globe, title: "Herkese açık", text: "Listede görünür, herkes katılabilir" },
                ].map((o) => {
                  const on = isPublic === o.pub;
                  const locked = o.pub && pubClosed;
                  return (
                    <button
                      key={locked ? `${o.title}-${shake}` : o.title}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-disabled={locked}
                      onClick={() => (locked ? setShake((n) => n + 1) : setIsPublic(o.pub))}
                      className={cn(
                        "relative rounded-xl border p-3 text-left transition",
                        locked
                          ? cn("cursor-not-allowed border-dashed border-line-soft bg-panel-2/30", shake > 0 && "animate-lock-shake")
                          : on
                            ? "border-focus/60 bg-focus/[0.08]"
                            : "border-line-soft bg-panel-2/50 hover:border-line",
                      )}
                    >
                      {locked && (
                        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-warn/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-warn">
                          <Lock className="size-2.5" /> Kapalı
                        </span>
                      )}
                      <span
                        className={cn(
                          "flex items-center gap-1.5 text-[13.5px] font-semibold",
                          locked ? "text-faint" : on ? "text-focus" : "text-fg",
                        )}
                      >
                        <o.icon className="size-4" /> {o.title}
                      </span>
                      <span className={cn("mt-0.5 block text-[12px] leading-snug", locked ? "text-faint line-through decoration-faint/50" : "text-muted")}>
                        {o.text}
                      </span>
                    </button>
                  );
                })}
              </div>
              {pubClosed && <PublicClosedNotice message={pubStatus!.message} flash={shake} className="mt-3" />}
              {isPublic && (
                <div className="mt-3 animate-fade-up rounded-xl border border-line-soft bg-panel-2/40 p-3">
                  <p className="text-[12.5px] font-medium text-fg-2">Kategori seç</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {ROOM_CATEGORIES.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCategory(c.id)}
                        aria-pressed={category === c.id}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[12.5px] transition",
                          category === c.id
                            ? "border-focus/50 bg-focus/10 text-focus"
                            : "border-line-soft bg-panel-2/60 text-muted hover:border-line hover:text-fg-2",
                        )}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[12px] leading-relaxed text-muted">
                    Oda adı ve kişi sayısı listede herkese görünür; takma adlar görünmez. İstediğin an odayı kilitleyip yeni katılımı
                    durdurabilirsin.
                  </p>
                </div>
              )}
            </Step>

            <Step n={2} title="Seni nasıl görsünler?" done={nickOk}>
              <div className="flex items-center gap-3">
                <div className="transition-transform duration-300" style={{ transform: nickOk ? "scale(1)" : "scale(0.92)" }}>
                  <Avatar id={nickOk ? nickname.trim() : "?"} name={nickOk ? nickname : "?"} size={48} />
                </div>
                <input
                  id="nick"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={LIMITS.nickname.max}
                  placeholder="Takma adın, örn. Elif"
                  autoComplete="nickname"
                  aria-label="Takma adın"
                  className={field}
                />
              </div>
              <p className="mt-2 text-[12.5px] text-muted">Gerçek adını yazmak zorunda değilsin. Odadaki herkes bu adı görür.</p>
            </Step>

            <Step n={3} title="Kuralları onayla" done={consentOk} last>
              <ConsentFields terms={terms} privacy={privacy} setTerms={setTerms} setPrivacy={setPrivacy} />
            </Step>

            <div className="relative space-y-3 pt-1">
              <ErrorNote>{error}</ErrorNote>
              <Button
                type="submit"
                variant={limited ? "secondary" : "primary"}
                size="lg"
                className={cn("group h-14 w-full text-[16px]", limited && "text-warn")}
                loading={busy}
                disabled={!ready}
              >
                {busy ? (
                  "Oda hazırlanıyor…"
                ) : limited ? (
                  <span className="font-mono tabular-nums">
                    {formatClock(limitUntil! - now)} sonra tekrar deneyebilirsin
                  </span>
                ) : (
                  <>
                    Odayı oluştur <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </Button>
              <p className="text-center text-[12.5px] text-muted">
                {limited
                  ? "Kısa sürede çok oda kurdun. Süre dolunca düğme kendiliğinden açılır."
                  : ready
                    ? "Her şey hazır. Oluşturunca davet linkin ve QR kodun seni bekliyor olacak."
                    : isPublic && !category
                      ? "Herkese açık oda için bir kategori seç."
                      : "Üç adımı tamamlayınca düğme açılır."}
              </p>
            </div>
          </form>

          <div className="mt-6 grid grid-cols-3 gap-2 text-center text-[12px] text-muted">
            {[
              [Clock, "30 dakika"],
              [Users, "En fazla 10 kişi"],
              [ShieldCheck, "Üyelik yok"],
            ].map(([I, t]) => {
              const Icon = I as typeof Clock;
              return (
                <span key={t as string} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line-soft bg-panel/50 px-2 py-2.5">
                  <Icon className="size-3.5 text-fg-2" /> {t as string}
                </span>
              );
            })}
          </div>
        </section>

        {/* Canlı önizleme */}
        <aside className="hidden animate-fade-up [animation-delay:120ms] lg:sticky lg:top-8 lg:block">
          <Preview name={name} nickname={nickname} nickOk={nickOk} />
        </aside>
      </main>

      {phase && <CreatingOverlay roomName={name.trim()} done={phase === "done"} />}
      {limitOpen && limitUntil && (
        <RateLimitNotice
          until={limitUntil}
          onClose={() => setLimitOpen(false)}
          onJoin={() => router.push("/katil")}
          onRetry={() => {
            setLimitOpen(false);
            setLimitUntil(null);
            void submit(undefined, true);
          }}
        />
      )}
    </div>
  );
}

function Preview({ name, nickname, nickOk }: { name: string; nickname: string; nickOk: boolean }) {
  const shown = name.trim();
  return (
    <div className="relative">
      <div className="glow-focus absolute -inset-16 -z-10 opacity-50 blur-3xl" />
      <p className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-faint">
        <span className="size-1.5 animate-pulse rounded-full bg-break" /> Canlı önizleme
      </p>

      <div className="edge-light noise relative overflow-hidden rounded-3xl bg-panel shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-1.5 border-b border-line-soft px-4 py-3">
          <span className="size-2.5 rounded-full bg-[#2a3142]" />
          <span className="size-2.5 rounded-full bg-[#2a3142]" />
          <span className="size-2.5 rounded-full bg-[#2a3142]" />
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-0.5 font-mono text-[11px] text-fg-2">
            <Clock className="size-3" /> 30:00
          </span>
        </div>

        <div className="grid grid-cols-[1fr_1.05fr]">
          <div className="border-r border-line-soft p-4">
            <div className="flex items-center gap-2.5">
              <LogoMark className="size-8 shrink-0" />
              <div className="min-w-0">
                <p className={cn("truncate text-[14.5px] font-semibold transition-colors", !shown && "text-faint")}>
                  {shown || "Oda adın"}
                </p>
                <p className="font-mono text-[10.5px] tracking-wider text-faint">••••••••</p>
              </div>
            </div>
            <p className="mt-5 px-1 text-[10px] font-semibold uppercase tracking-wider text-faint">Metin kanalları</p>
            <p className="mt-1 flex items-center gap-1.5 rounded-lg bg-panel-3 px-2 py-1.5 text-[13px]">
              <Hash className="size-3.5 text-focus" /> genel
            </p>
            <p className="mt-4 px-1 text-[10px] font-semibold uppercase tracking-wider text-faint">Sesli kanallar</p>
            <p className="mt-1 flex items-center gap-1.5 px-2 py-1.5 text-[13px] text-muted">
              <Volume2 className="size-3.5" /> Çalışma Salonu
            </p>
          </div>

          <div className="space-y-4 p-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">Katılımcılar — 1/10</p>
              <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-line-soft bg-panel-2/70 px-2.5 py-2">
                <Avatar id={nickOk ? nickname.trim() : "?"} name={nickOk ? nickname : "?"} size={30} online />
                <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", !nickOk && "text-faint")}>
                  {nickOk ? nickname.trim() : "Takma adın"}
                </span>
                <span className="rounded-md bg-focus/15 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-focus">Sahip</span>
              </div>
            </div>
            <div className="rounded-xl border border-line-soft bg-panel-2/70 p-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-fg-2">
                  <Timer className="size-3.5 text-focus" /> Pomodoro
                </span>
                <span className="text-muted">hazır</span>
              </div>
              <p className="mt-2 font-mono text-[30px] font-semibold tabular-nums leading-none tracking-tight">25:00</p>
              <div className="mt-3 flex gap-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <span key={i} className="h-1.5 flex-1 rounded-full bg-line" />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <ul className="mt-6 space-y-3">
        {[
          [Link2, "Davet linkin ve QR kodun hazır olur", "Arkadaşların tek tıkla katılır."],
          [Users, "Sen oda sahibi olursun", "Moderatör atayabilir, odayı kilitleyebilirsin."],
          [Trash2, "30 dakika sonra her şey silinir", "Herkes çıkarsa 5 dakika sonra silinir."],
        ].map(([I, t, d]) => {
          const Icon = I as typeof Clock;
          return (
            <li key={t as string} className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-panel-2">
                <Icon className="size-4 text-focus" />
              </span>
              <div>
                <p className="text-[14px] font-semibold">{t as string}</p>
                <p className="text-[13px] text-muted">{d as string}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-6 inline-flex items-center gap-1.5 text-[12px] text-faint">
        <QrCode className="size-3.5" /> Oda kurulunca “Davet et” düğmesiyle QR kodu gösterebilirsin.
      </p>
    </div>
  );
}
