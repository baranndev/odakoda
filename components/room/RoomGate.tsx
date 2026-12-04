"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Ban, Clock, DoorOpen, Hourglass, Lock, LogIn, LogOut, RefreshCw, Users, Wrench } from "lucide-react";
import { Button, ErrorNote } from "../ui";
import { Logo } from "../Logo";
import { ConsentFields, NicknameField } from "../EntryDialogs";
import { RoomApp } from "./RoomApp";
import { ToastProvider } from "./bits";
import { StudyCardPanel, sessionMinutes } from "./StudyCard";
import { readSessionStats, type SessionStats } from "@/lib/client/sessionStats";
import { api, clearToken, formatClock, getToken, setToken } from "@/lib/client/session";
import type { ExitReason } from "@/lib/client/useRoom";
import { LIMITS, type RoomPreview } from "@/lib/shared/types";

type View =
  | { kind: "loading" }
  | { kind: "join"; preview: RoomPreview; offset: number }
  | { kind: "in"; token: string }
  | { kind: "end"; reason: ExitReason | "not_found"; message?: string; canReturn?: boolean };

export function RoomGate({ roomId }: { roomId: string }) {
  const [view, setView] = useState<View>({ kind: "loading" });

  const loadPreview = useCallback(async () => {
    const res = await api<RoomPreview>(`/api/rooms/${roomId}`);
    if (!res.ok && res.code === "maintenance") return setView({ kind: "end", reason: "maintenance", message: res.error });
    if (!res.ok) return setView({ kind: "end", reason: "not_found" });
    setView({ kind: "join", preview: res.data, offset: res.data.serverNow - Date.now() });
  }, [roomId]);

  useEffect(() => {
    const token = getToken(roomId);
    if (token) setView({ kind: "in", token });
    else void loadPreview();
  }, [roomId, loadPreview]);

  const onExit = useCallback(
    (reason: ExitReason, message?: string, keepToken = false) => {
      if (reason === "unauthorized") {
        clearToken(roomId);
        return void loadPreview();
      }
      // Bakımda çıkarılan, bakım bitince (oda duruyorsa) aynı kimlikle geri dönebilsin
      // Oda sahibi ayrılınca anahtarı bu tarayıcıda kalır: aynı ad ve sahiplikle geri dönebilir
      if (reason !== "full" && reason !== "maintenance" && !keepToken) clearToken(roomId);
      setView({ kind: "end", reason, message, canReturn: keepToken });
    },
    [roomId, loadPreview],
  );

  if (view.kind === "in")
    return (
      <ToastProvider>
        <RoomApp roomId={roomId} token={view.token} onExit={onExit} />
      </ToastProvider>
    );

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <div className="bg-grid pointer-events-none absolute inset-x-0 top-0 h-[600px]" />
      <div className="glow-focus pointer-events-none absolute left-1/2 top-24 size-[520px] -translate-x-1/2 opacity-40 blur-3xl" />
      <header className="relative z-10 mx-auto w-full max-w-6xl px-4 py-5 sm:px-6">
        <Logo />
      </header>
      <main className="relative z-10 grid flex-1 place-items-center px-4 pb-16">
        {view.kind === "loading" && <div className="size-6 animate-spin rounded-full border-2 border-line border-t-focus" />}
        {view.kind === "join" && (
          <JoinCard
            preview={view.preview}
            offset={view.offset}
            onJoined={(token) => {
              setToken(roomId, token);
              setView({ kind: "in", token });
            }}
            onRetry={loadPreview}
          />
        )}
        {view.kind === "end" && <EndCard roomId={roomId} reason={view.reason} message={view.message} canReturn={view.canReturn} />}
      </main>
    </div>
  );
}

function JoinCard({
  preview,
  offset,
  onJoined,
  onRetry,
}: {
  preview: RoomPreview;
  offset: number;
  onJoined: (token: string) => void;
  onRetry: () => Promise<void>;
}) {
  const [nickname, setNickname] = useState("");
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now() + offset);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(t);
  }, [offset]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const res = await api<{ token: string }>(`/api/rooms/${preview.id}/join`, {
      method: "POST",
      json: { nickname, acceptTerms: terms, acceptPrivacy: privacy },
    });
    setBusy(false);
    if (!res.ok) {
      // Form doldurulurken oda kilitlendiyse kilit ekranına geç
      if (res.error.startsWith("Oda kilitli")) return void onRetry();
      return setError(res.error);
    }
    onJoined(res.data.token);
  }

  const [retrying, setRetrying] = useState(false);
  async function retry() {
    setRetrying(true);
    await onRetry();
    setRetrying(false);
  }

  const full = preview.online >= preview.maxMembers;
  const ready = nickname.trim().length >= LIMITS.nickname.min && terms && privacy && !full;

  return (
    <div className="w-full max-w-md animate-fade-up rounded-3xl border border-line bg-panel/95 p-7 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] backdrop-blur">
      <p className="text-[13px] font-medium text-focus">Bir çalışma odasına davet edildin</p>
      <h1 className="mt-1.5 text-2xl font-bold tracking-tight">{preview.name}</h1>
      <div className="mt-4 flex flex-wrap gap-2 text-[12.5px]">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-fg-2">
          <Clock className="size-3.5" /> <span className="font-mono">{formatClock(preview.expiresAt - now)}</span> kaldı
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-fg-2">
          <Users className="size-3.5" /> {preview.online}/{preview.maxMembers} kişi içeride
        </span>
      </div>

      {preview.locked ? (
        <div className="mt-6 rounded-2xl border border-warn/30 bg-warn/[0.07] p-5 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-warn/15">
            <Lock className="size-6 text-warn" />
          </span>
          <p className="mt-3 font-semibold">Oda kilitli</p>
          <p className="mx-auto mt-1 max-w-xs text-[13.5px] leading-relaxed text-fg-2">
            Oda sahibi şu an yeni katılımcı kabul etmiyor. Kilidi açması için ona haber verebilirsin.
          </p>
          <Button variant="secondary" className="mt-4" loading={retrying} onClick={retry}>
            <RefreshCw className="size-4" /> Tekrar dene
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4">
          <NicknameField value={nickname} onChange={setNickname} />
          <ConsentFields terms={terms} privacy={privacy} setTerms={setTerms} setPrivacy={setPrivacy} />
          <ErrorNote>{full ? "Oda şu anda dolu. Birisi ayrılınca tekrar dene." : error}</ErrorNote>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={!ready}>
            <DoorOpen className="size-[18px]" /> Odaya katıl
          </Button>
        </form>
      )}
    </div>
  );
}

const END: Record<string, { icon: typeof Clock; title: string; text: string }> = {
  expired: {
    icon: Hourglass,
    title: "Bu odanın süresi doldu",
    text: "30 dakika tamamlandı. Oda, içindeki tüm mesaj ve dosyalarla birlikte silindi.",
  },
  not_found: {
    icon: Hourglass,
    title: "Oda bulunamadı",
    text: "Link hatalı olabilir ya da oda silinmiş olabilir. Odalar 30 dakika sonra ya da 5 dakika boş kaldıklarında silinir.",
  },
  kicked: {
    icon: Ban,
    title: "Bu odaya girmen yasaklandı",
    text: "Oda sahibi veya bir moderatör seni bu odadan çıkardı ve tekrar girmeni yasakladı.",
  },
  removed: {
    icon: LogOut,
    title: "Odadan çıkarıldın",
    text: "Oda sahibi veya bir moderatör seni odadan çıkardı. İstersen linkle tekrar katılabilirsin.",
  },
  full: { icon: Users, title: "Oda dolu", text: "Bu odada şu an en fazla kişi sayısına ulaşıldı. Biraz sonra tekrar dene." },
  banned: {
    icon: Ban,
    title: "Erişimin engellendi",
    text: "Bu bağlantıdan Odakoda'ya erişim, kullanım koşullarının ihlali nedeniyle engellendi.",
  },
  closed: {
    icon: Ban,
    title: "Oda kapatıldı",
    text: "Bu oda, kullanım koşullarına aykırı içerik nedeniyle yönetim tarafından kapatıldı ve tüm içeriğiyle silindi.",
  },
  maintenance: {
    icon: Wrench,
    title: "Site bakımda",
    text: "Bakım sürerken yeni oda kurulamaz ve odalara katılınamaz.",
  },
  left: { icon: LogOut, title: "Odadan ayrıldın", text: "İyi çalışmalar! Yeni bir oda kurmak bir dakikadan kısa sürer." },
};

/** Çalışma kartı yalnızca odanın süresi dolunca ya da kişi kendisi ayrılınca, en az 2 dakikalık oturumda çıkar. */
const CARD_REASONS = new Set(["expired", "left"]);

function EndCard({
  roomId,
  reason,
  message,
  canReturn,
}: {
  roomId: string;
  reason: string;
  message?: string;
  canReturn?: boolean;
}) {
  const c = END[reason] ?? END.not_found;
  const Icon = c.icon;
  const [stats, setStats] = useState<SessionStats | null>(null);
  useEffect(() => {
    if (!CARD_REASONS.has(reason)) return;
    const s = readSessionStats(roomId);
    if (s && sessionMinutes(s) >= 2) setStats(s);
  }, [roomId, reason]);
  return (
    <div className="w-full max-w-md animate-fade-up text-center">
      <span className="mx-auto grid size-16 place-items-center rounded-2xl border border-line bg-panel-2">
        <Icon className="size-7 text-focus" />
      </span>
      <h1 className="mt-6 text-3xl font-bold tracking-tight">{c.title}</h1>
      <p className="mx-auto mt-3 max-w-sm leading-relaxed text-fg-2">{message || c.text}</p>
      {reason === "maintenance" && <MaintenanceWatch />}
      <div className="mt-8 flex justify-center gap-3">
        {canReturn && (
          <Button onClick={() => window.location.reload()}>
            <LogIn className="size-4" /> Odaya geri dön
          </Button>
        )}
        {reason === "removed" && (
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Tekrar katıl
          </Button>
        )}
        {reason === "full" && (
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Tekrar dene
          </Button>
        )}
        <Link href={stats ? "/olustur" : "/"}>
          <Button variant={stats ? "secondary" : "primary"}>{stats ? "Yeni oda kur" : "Ana sayfaya dön"}</Button>
        </Link>
      </div>
      {stats && (
        <div className="mt-8">
          <StudyCardPanel stats={stats} />
        </div>
      )}
    </div>
  );
}

/** Bakım bitince sayfayı yeniler: oda hâlâ duruyorsa ve oturum sürüyorsa kişi odasına döner. */
function MaintenanceWatch() {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      const r = await api<{ phase: string; endsAt: number } | null>("/api/site-status");
      if (stop || !r.ok) return;
      if (!r.data || r.data.phase !== "active") window.location.reload();
      else setEndsAt(r.data.endsAt);
    };
    void check();
    const t = setInterval(check, 15000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);
  return (
    <p className="mx-auto mt-4 inline-flex items-center gap-2 rounded-full border border-line bg-panel-2 px-3 py-1.5 text-[12.5px] text-muted">
      <span className="size-2 animate-pulse rounded-full bg-break" />
      {endsAt
        ? `Bakım ${new Intl.DateTimeFormat(
            "tr-TR",
            new Date(endsAt).toDateString() === new Date().toDateString()
              ? { hour: "2-digit", minute: "2-digit" }
              : { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" },
          ).format(endsAt)} itibarıyla bitiyor; bu sayfa kendiliğinden açılacak`
        : "Bakım bitince bu sayfa kendiliğinden açılacak"}
    </p>
  );
}
