"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  BarChart3,
  CheckCircle2,
  Ticket,
  Clock,
  Copy,
  DoorClosed,
  FileText,
  Flag,
  Globe,
  MessageSquareText,
  Hash,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Server,
  Settings2,
  ShieldAlert,
  Trash2,
  Undo2,
  UserX,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { LogoMark } from "@/components/Logo";
import { Button, Checkbox, ErrorNote, Input, Label, Modal, cn } from "@/components/ui";
import { adminApi, fmtAgo, fmtTime } from "./adminApi";
import { UsageStatsTab } from "./UsageStats";
import { ServerHealthTab } from "./ServerHealth";
import { PassMark } from "@/components/pass/PassMark";
import { ADMIN_EXTEND_MINUTES, ADMIN_NOTICE_MAX, ROLE_LABEL, categoryLabel, type AdminRoomDetail, type FeedbackItem, type FeedbackKind } from "@/lib/shared/types";

// ---------- Tipler (sunucu yanıtları) ----------

type BanInfo = { id: string; ip: string; key: string; until: number | null; reason: string; reportId: string | null; createdAt: number };
type Person = { nickname: string; ip: string | null; banned: BanInfo | null; priorReports?: number };
type Report = {
  id: string;
  createdAt: number;
  status: "open" | "reviewed";
  roomId: string;
  roomName: string;
  roomAlive: boolean;
  messageId: string;
  messageAlive: boolean;
  shareAlive: boolean;
  reason: string;
  reporter: Person;
  reported: Person;
  content: string;
  messageAt: number;
  attachment: { mime: string | null; sha256: string | null } | null;
  reviewedAt: number | null;
  reviewNote: string | null;
};
type RoomRow = {
  id: string;
  name: string;
  createdAt: number;
  expiresAt: number;
  locked: boolean;
  isPublic: boolean;
  category: string | null;
  members: number;
  online: number;
};
type LogRow = {
  id: number;
  at: number;
  event: string;
  roomId: string | null;
  nickname: string | null;
  ip: string;
  port: number | null;
  userAgent: string | null;
  refId: string | null;
  sha256: string | null;
  detail: string | null;
};
type MaintInfo = { phase: "scheduled" | "active"; startsAt: number; endsAt: number; message: string; kickAll: boolean };
type Stats = { traffic?: "ok" | "warn" | "crit"; openReports: number; openFeedback: number; rooms: number; online: number; bans: number; maintenance: MaintInfo | null };

type Tab = "overview" | "usage" | "health" | "reports" | "feedback" | "bans" | "rooms" | "passes" | "logs" | "maintenance";
type Toast = { kind: "ok" | "err"; text: string } | null;

const DURATIONS = [
  { id: "1h", label: "1 saat" },
  { id: "1d", label: "1 gün" },
  { id: "7d", label: "7 gün" },
  { id: "30d", label: "30 gün" },
  { id: "perm", label: "Kalıcı" },
] as const;

/** Yerel (bu bilgisayar) adresleri: geliştirme sırasında herkes bu adresle görünür */
const isLocalIp = (ip: string) => ip === "::1" || ip === "127.0.0.1" || ip.startsWith("127.");

function IpTag({ ip, size = "md" }: { ip: string | null; size?: "md" | "sm" }) {
  const [copied, setCopied] = useState(false);
  if (ip === "") return <span className="text-[13px] italic text-faint" title="Saklama süresi dolduğu için silindi">IP silindi</span>;
  if (!ip) return <span className="text-[13px] italic text-faint">IP bilinmiyor</span>;
  const copy = () => {
    void navigator.clipboard?.writeText(ip).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  };
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1.5">
      <button
        onClick={copy}
        title="Kopyala"
        className={cn(
          "inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-ink/70 font-mono text-fg transition hover:border-faint",
          size === "md" ? "px-2 py-1 text-[13.5px]" : "px-1.5 py-0.5 text-[12px]",
        )}
      >
        <span className="truncate">{ip}</span>
        {copied ? <CheckCircle2 className="size-3 shrink-0 text-break" /> : <Copy className="size-3 shrink-0 text-faint" />}
      </button>
      {isLocalIp(ip) && <span className="rounded-md bg-info/10 px-1.5 py-0.5 text-[11px] font-medium text-info">bu bilgisayar (yerel)</span>}
    </span>
  );
}

const banUntil = (b: BanInfo) => (b.until ? `${fmtTime(b.until)} tarihine kadar` : "kalıcı");

// ---------- Ana bileşen ----------

export function AdminPanel() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [banTarget, setBanTarget] = useState<{ ip: string; nickname?: string; reportId?: string } | null>(null);
  const [logQuery, setLogQuery] = useState<{ ip?: string; room?: string } | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  const notify = useCallback((t: Toast) => {
    setToast(t);
    if (t) setTimeout(() => setToast((c) => (c === t ? null : c)), 3500);
  }, []);

  /** Oturum düşerse giriş sayfasına */
  const call = useCallback(
    async <T,>(url: string, json?: unknown) => {
      const r = await adminApi<T>(url, json);
      if (!r.ok && /Oturum/.test(r.error)) router.replace("/admin/login");
      return r;
    },
    [router],
  );

  useEffect(() => {
    void adminApi<{ username: string }>("/api/admin/me").then((r) => (r.ok ? setMe(r.data.username) : router.replace("/admin/login")));
  }, [router]);

  useEffect(() => {
    if (!menuOpen) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [menuOpen]);

  useEffect(() => {
    if (!me) return;
    void call<Stats>("/api/admin/stats").then((r) => r.ok && setStats(r.data));
    const t = setInterval(() => void call<Stats>("/api/admin/stats").then((r) => r.ok && setStats(r.data)), 15000);
    return () => clearInterval(t);
  }, [me, call, tick]);

  const logout = async () => {
    await adminApi("/api/admin/logout", {});
    router.replace("/admin/login");
  };

  const openLogs = (q: { ip?: string; room?: string }) => {
    setLogQuery(q);
    setTab("logs");
  };

  if (!me)
    return (
      <main className="grid min-h-dvh place-items-center">
        <RefreshCw className="size-5 animate-spin text-muted" />
      </main>
    );

  const TABS: { id: Tab; label: string; hint: string; icon: typeof Flag; badge?: number }[] = [
    { id: "overview", label: "Genel bakış", hint: "Sitenin şu anki durumu", icon: LayoutDashboard },
    { id: "usage", label: "İstatistik", hint: "Günlük oda, katılım ve araç kullanımı (yalnızca toplam sayılar)", icon: BarChart3 },
    { id: "health", label: "Sunucu", hint: "İşlemci, bellek, disk, veritabanı ve aylık trafik", icon: Server, badge: stats?.traffic && stats.traffic !== "ok" ? 1 : undefined },
    { id: "reports", label: "Bildirimler", hint: "Kullanıcıların bildirdiği mesajlar", icon: Flag, badge: stats?.openReports },
    { id: "feedback", label: "Geri bildirim", hint: "Beta kullanıcılarından gelen hata ve öneriler", icon: MessageSquareText, badge: stats?.openFeedback },
    { id: "bans", label: "Engeller", hint: "Engellenen IP adresleri", icon: Ban, badge: stats?.bans },
    { id: "rooms", label: "Odalar", hint: "Şu an açık olan odalar", icon: DoorClosed, badge: stats?.rooms },
    { id: "passes", label: "Pass satışları", hint: "Oda Pass kodları, gelir ve kullanım", icon: Ticket },
    { id: "logs", label: "Kayıt arama", hint: "IP, oda veya takma ada göre geçmiş", icon: Search },
    { id: "maintenance", label: "Bakım modu", hint: "Siteyi geçici olarak ziyaretçilere kapat", icon: Wrench },
  ];
  const maint = stats?.maintenance ?? null;
  const current = TABS.find((t) => t.id === tab)!;
  const go = (t: Tab) => {
    setTab(t);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };

  const sidebar = (where: "desk" | "mob") => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <LogoMark className="size-8" id={`odk-g-${where}`} />
        <div>
          <div className="text-[15px] font-bold leading-tight tracking-tight">
            odak<span className="text-focus">oda</span>
          </div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-faint">Yönetim</div>
        </div>
        <button onClick={() => setMenuOpen(false)} aria-label="Menüyü kapat" className="ml-auto grid size-9 place-items-center rounded-lg text-muted hover:bg-panel-3 hover:text-fg lg:hidden">
          <X className="size-5" />
        </button>
      </div>
      <nav className="flex-1 space-y-1 px-3 pt-3" aria-label="Yönetim menüsü">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => go(t.id)}
            aria-current={tab === t.id ? "page" : undefined}
            className={cn(
              "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] font-medium transition",
              tab === t.id ? "bg-panel-3 text-fg shadow-[inset_0_0_0_1px_var(--color-line)]" : "text-muted hover:bg-panel-2 hover:text-fg",
            )}
          >
            <t.icon className={cn("size-[18px] shrink-0", tab === t.id && "text-focus")} />
            <span className="flex-1">{t.label}</span>
            {t.id === "maintenance" && maint && (
              <span className={cn("rounded-full px-1.5 text-[10.5px] font-semibold uppercase tracking-wide", maint.phase === "active" ? "bg-warn text-[#1f1503]" : "bg-warn/15 text-warn")}>
                {maint.phase === "active" ? "Açık" : "Planlı"}
              </span>
            )}
            {!!t.badge && (
              <span className={cn("min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold tabular-nums", t.id === "reports" ? "bg-focus text-[#1a0c07]" : "bg-panel-2 text-fg-2")}>
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </nav>
      <div className="border-t border-line-soft p-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <span className="grid size-9 place-items-center rounded-full bg-panel-3 text-sm font-bold uppercase text-fg-2">{me.slice(0, 1)}</span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-semibold">{me}</div>
            <div className="text-[11.5px] text-muted">Yönetici</div>
          </div>
          <button onClick={logout} title="Çıkış yap" aria-label="Çıkış yap" className="grid size-9 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger">
            <LogOut className="size-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Masaüstü: sabit sol menü */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-line-soft bg-panel lg:block">{sidebar("desk")}</aside>

      {/* Mobil: hamburger ile açılan çekmece */}
      <div className={cn("fixed inset-0 z-50 lg:hidden", menuOpen ? "" : "pointer-events-none")} aria-hidden={!menuOpen}>
        <div onClick={() => setMenuOpen(false)} className={cn("absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity", menuOpen ? "opacity-100" : "opacity-0")} />
        <aside className={cn("absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-line bg-panel shadow-2xl transition-transform duration-200", menuOpen ? "translate-x-0" : "-translate-x-full")}>
          {sidebar("mob")}
        </aside>
      </div>

      <header className="sticky top-0 z-30 border-b border-line-soft bg-ink/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4 lg:px-8">
          <button onClick={() => setMenuOpen(true)} aria-label="Menüyü aç" className="relative -ml-1 grid size-10 place-items-center rounded-xl text-fg-2 hover:bg-panel-3 lg:hidden">
            <Menu className="size-5" />
            {!!stats?.openReports && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-focus" />}
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[17px] font-bold tracking-tight">{current.label}</h1>
            <p className="hidden truncate text-[12px] text-muted sm:block">{current.hint}</p>
          </div>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={refresh} aria-label="Yenile" title="Yenile">
            <RefreshCw className="size-4" />
          </Button>
        </div>
      </header>

      {maint && tab !== "maintenance" && <MaintenanceStrip m={maint} onOpen={() => go("maintenance")} />}

      <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 lg:px-8">
        {tab === "maintenance" && <Maintenance call={call} notify={notify} online={stats?.online ?? 0} onChange={refresh} />}
        {tab === "overview" && (
          <div className="space-y-6">
            <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat icon={Flag} label="Bekleyen bildirim" value={stats?.openReports} tone={stats?.openReports ? "focus" : undefined} onClick={() => go("reports")} />
              <Stat icon={DoorClosed} label="Açık oda" value={stats?.rooms} onClick={() => go("rooms")} />
              <Stat icon={Users} label="Çevrimiçi kişi" value={stats?.online} onClick={() => go("rooms")} />
              <Stat icon={Ban} label="Aktif engel" value={stats?.bans} onClick={() => go("bans")} />
            </section>
            {stats?.traffic && stats.traffic !== "ok" && (
              <button
                onClick={() => go("health")}
                className={cn(
                  "flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition",
                  stats.traffic === "crit" ? "border-danger/40 bg-danger/10 hover:bg-danger/15" : "border-warn/40 bg-warn/10 hover:bg-warn/15",
                )}
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-black/20">
                  <Server className={cn("size-5", stats.traffic === "crit" ? "text-[#ff8a9c]" : "text-warn")} />
                </span>
                <span className="flex-1">
                  <span className="block font-semibold">{stats.traffic === "crit" ? "Aylık trafik kotası dolmak üzere" : "Aylık trafik uyarı eşiğini geçti"}</span>
                  <span className="block text-[13px] text-muted">Sunucu sekmesinde bu ayki giden trafiği gör.</span>
                </span>
                <span className="text-sm font-medium text-fg-2">Aç →</span>
              </button>
            )}
            {!!stats?.openFeedback && (
              <button onClick={() => go("feedback")} className="flex w-full items-center gap-4 rounded-2xl border border-line bg-panel p-4 text-left transition hover:bg-panel-2">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-info/15">
                  <MessageSquareText className="size-5 text-info" />
                </span>
                <span className="flex-1">
                  <span className="block font-semibold">{stats.openFeedback} yeni geri bildirim</span>
                  <span className="block text-[13px] text-muted">Kullanıcıların bildirdiği hata ve önerileri oku.</span>
                </span>
                <span className="text-sm font-medium text-info">Aç →</span>
              </button>
            )}
            {!!stats?.openReports && (
              <button onClick={() => go("reports")} className="flex w-full items-center gap-4 rounded-2xl border border-focus/30 bg-focus/[0.06] p-4 text-left transition hover:bg-focus/10">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-focus/15">
                  <ShieldAlert className="size-5 text-focus" />
                </span>
                <span className="flex-1">
                  <span className="block font-semibold">{stats.openReports} bildirim incelenmeyi bekliyor</span>
                  <span className="block text-[13px] text-muted">Bildirilen mesajları gör, gerekirse IP engelle.</span>
                </span>
                <span className="text-sm font-medium text-focus">Aç →</span>
              </button>
            )}
          </div>
        )}
        {tab === "reports" && <Reports key={tick} call={call} notify={notify} onBan={setBanTarget} onLogs={openLogs} onChange={refresh} />}
        {tab === "usage" && <UsageStatsTab call={call} />}
        {tab === "health" && <ServerHealthTab call={call} />}
        {tab === "feedback" && <Feedback key={tick} call={call} notify={notify} onLogs={openLogs} onChange={refresh} />}
        {tab === "bans" && <Bans key={tick} call={call} notify={notify} onBan={() => setBanTarget({ ip: "" })} onChange={refresh} />}
        {tab === "rooms" && <Rooms key={tick} call={call} notify={notify} onLogs={openLogs} onChange={refresh} onBan={setBanTarget} />}
        {tab === "passes" && <Passes key={tick} call={call} notify={notify} onLogs={openLogs} />}
        {tab === "logs" && <Logs key={JSON.stringify(logQuery)} call={call} initial={logQuery} onBan={setBanTarget} />}
      </main>

      <BanDialog
        target={banTarget}
        onClose={() => setBanTarget(null)}
        call={call}
        onDone={(text) => {
          setBanTarget(null);
          notify({ kind: "ok", text });
          refresh();
        }}
      />

      {toast && (
        <div
          role="status"
          className={cn(
            "fixed bottom-5 left-1/2 z-50 -translate-x-1/2 animate-pop rounded-xl border px-4 py-2.5 text-sm shadow-2xl",
            toast.kind === "ok" ? "border-break/30 bg-[#0f1d19] text-break" : "border-danger/30 bg-[#22111a] text-[#ff8a9c]",
          )}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

type Call = <T>(url: string, json?: unknown) => ReturnType<typeof adminApi<T>>;

function Stat({ icon: Icon, label, value, tone, onClick }: { icon: typeof Flag; label: string; value?: number; tone?: "focus"; onClick?: () => void }) {
  return (
    <div onClick={onClick} role={onClick ? "button" : undefined} className={cn("rounded-2xl border border-line bg-panel p-4", onClick && "cursor-pointer transition hover:border-faint hover:bg-panel-2")}>
      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        <Icon className={cn("size-4", tone === "focus" && "text-focus")} />
        {label}
      </div>
      <div className={cn("mt-2 text-2xl font-bold tabular-nums", tone === "focus" && "text-focus")}>{value ?? "–"}</div>
    </div>
  );
}

function Empty({ icon: Icon, text }: { icon: typeof Flag; text: string }) {
  return (
    <div className="grid place-items-center rounded-2xl border border-dashed border-line py-16 text-center">
      <Icon className="size-7 text-faint" />
      <p className="mt-3 text-sm text-muted">{text}</p>
    </div>
  );
}

function Chip({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "danger" | "ok" | "warn" | "focus" }) {
  const t = {
    muted: "border-line bg-panel-2 text-fg-2",
    danger: "border-danger/30 bg-danger/10 text-[#ff8a9c]",
    ok: "border-break/30 bg-break/10 text-break",
    warn: "border-warn/30 bg-warn/10 text-warn",
    focus: "border-focus/30 bg-focus/10 text-focus",
  }[tone];
  return <span className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11.5px] font-medium", t)}>{children}</span>;
}

// ---------- Bildirimler ----------

function Reports({
  call,
  notify,
  onBan,
  onLogs,
  onChange,
}: {
  call: Call;
  notify: (t: Toast) => void;
  onBan: (t: { ip: string; nickname?: string; reportId?: string }) => void;
  onLogs: (q: { ip?: string; room?: string }) => void;
  onChange: () => void;
}) {
  const [status, setStatus] = useState<"open" | "reviewed" | "all">("open");
  const [list, setList] = useState<Report[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await call<Report[]>(`/api/admin/reports?status=${status}`);
    if (r.ok) setList(r.data);
    else setError(r.error);
  }, [call, status]);

  useEffect(() => {
    setList(null);
    void load();
  }, [load]);

  const act = async (url: string, json: unknown, ok: string) => {
    const r = await call(url, json);
    notify(r.ok ? { kind: "ok", text: ok } : { kind: "err", text: r.error });
    if (r.ok) {
      void load();
      onChange();
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["open", "reviewed", "all"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-[13px] transition",
              status === s ? "border-focus/40 bg-focus/10 text-focus" : "border-line text-muted hover:text-fg",
            )}
          >
            {s === "open" ? "Bekleyen" : s === "reviewed" ? "İncelenen" : "Tümü"}
          </button>
        ))}
        <span className="ml-auto text-xs text-faint">Saatler Türkiye saatidir (GMT+3).</span>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!list ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-48 animate-pulse rounded-2xl border border-line bg-panel" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <Empty icon={CheckCircle2} text={status === "open" ? "Bekleyen bildirim yok. Her şey yolunda." : "Kayıt yok."} />
      ) : (
        <div className="space-y-4">
          {list.map((r) => (
            <ReportCard key={r.id} r={r} act={act} onBan={onBan} onLogs={onLogs} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReportCard({
  r,
  act,
  onBan,
  onLogs,
}: {
  r: Report;
  act: (url: string, json: unknown, ok: string) => Promise<void>;
  onBan: (t: { ip: string; nickname?: string; reportId?: string }) => void;
  onLogs: (q: { ip?: string; room?: string }) => void;
}) {
  const [note, setNote] = useState("");
  const fileUrl = `/api/admin/reports/${r.id}/file`;
  const mime = r.attachment?.mime ?? "";

  return (
    <article className={cn("overflow-hidden rounded-2xl border bg-panel", r.status === "open" ? "border-line" : "border-line-soft opacity-90")}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line-soft px-4 py-3">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold">
          <Clock className="size-3.5 text-muted" />
          {fmtTime(r.createdAt)}
        </span>
        <span className="text-xs text-faint">{fmtAgo(r.createdAt)}</span>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {r.status === "open" ? <Chip tone="focus">Bekliyor</Chip> : <Chip tone="ok">İncelendi</Chip>}
          {r.roomAlive ? <Chip tone="warn">Oda açık</Chip> : <Chip>Oda silindi</Chip>}
        </span>
      </header>

      <div className="grid gap-4 p-4 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="flex items-center gap-1 font-mono text-fg">
              <Hash className="size-3.5 text-muted" />
              {r.roomId}
            </span>
            <span className="truncate text-muted">“{r.roomName}”</span>
            <span className="text-faint">· mesaj {fmtTime(r.messageAt)}</span>
          </div>

          <div className="rounded-xl border border-line bg-ink/60 p-3.5">
            <div className="mb-1.5 text-[11.5px] font-medium uppercase tracking-wide text-faint">Bildirilen mesaj</div>
            {r.content ? (
              <p className="whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-fg">{r.content}</p>
            ) : (
              <p className="text-sm italic text-faint">(yazı yok)</p>
            )}
            {r.attachment && (
              <div className="mt-3">
                {mime.startsWith("image/") ? (
                  <a href={fileUrl} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={fileUrl} alt="Bildirilen görsel" className="max-h-72 rounded-lg border border-line object-contain" />
                  </a>
                ) : mime.startsWith("video/") ? (
                  <video src={fileUrl} controls className="max-h-72 rounded-lg border border-line" />
                ) : (
                  <a href={fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:bg-panel-3">
                    <FileText className="size-4" /> Eki aç ({mime || "dosya"})
                  </a>
                )}
                {r.attachment.sha256 && <div className="mt-1.5 truncate font-mono text-[11px] text-faint">SHA-256 {r.attachment.sha256}</div>}
              </div>
            )}
          </div>

          <div className="text-[13px]">
            <span className="text-muted">Bildirim nedeni: </span>
            <span className="text-fg-2">{r.reason}</span>
          </div>

          {r.status === "reviewed" && (
            <div className="text-[12.5px] text-muted">
              {r.reviewedAt && <>İncelendi: {fmtTime(r.reviewedAt)}</>}
              {r.reviewNote && <> · Not: {r.reviewNote}</>}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <PersonBox title="Yazan" p={r.reported} danger onBan={() => r.reported.ip && onBan({ ip: r.reported.ip, nickname: r.reported.nickname, reportId: r.id })} onLogs={() => r.reported.ip && onLogs({ ip: r.reported.ip })} />
          <PersonBox title="Bildiren" p={r.reporter} onBan={() => r.reporter.ip && onBan({ ip: r.reporter.ip, nickname: r.reporter.nickname, reportId: r.id })} onLogs={() => r.reporter.ip && onLogs({ ip: r.reporter.ip })} />
        </div>
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-line-soft bg-panel-2/50 px-4 py-3">
        {r.messageAlive && (
          <Button size="sm" variant="secondary" onClick={() => act("/api/admin/messages/delete", { roomId: r.roomId, messageId: r.messageId }, "Mesaj odadan silindi.")}>
            <Trash2 className="size-3.5" /> Mesajı sil
          </Button>
        )}
        {r.shareAlive && (
          <>
            <a
              href={`/n/${r.messageId.slice(4)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] hover:bg-panel-3"
            >
              <FileText className="size-3.5" /> PDF sayfası
            </a>
            <Button
              size="sm"
              variant="danger"
              onClick={() =>
                confirm("Bu PDF linki herkes için kaldırılsın mı? Bildirimdeki kanıt kopyası kalır.") &&
                act(`/api/admin/shares/${r.messageId.slice(4)}/delete`, {}, "PDF yayından kaldırıldı.")
              }
            >
              <Trash2 className="size-3.5" /> PDF'i kaldır
            </Button>
          </>
        )}
        {r.roomAlive && (
          <Button
            size="sm"
            variant="danger"
            onClick={() => confirm(`${r.roomId} odası herkes çıkarılarak kapatılsın ve tüm içeriği silinsin mi?`) && act(`/api/admin/rooms/${r.roomId}/close`, { reason: `bildirim ${r.id}` }, "Oda kapatıldı.")}
          >
            <DoorClosed className="size-3.5" /> Odayı kapat
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => onLogs({ room: r.roomId })}>
          <Search className="size-3.5" /> Oda kayıtları
        </Button>
        <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
          {r.status === "open" ? (
            <>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="Not (isteğe bağlı)"
                className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-ink/60 px-2.5 text-[13px] outline-hidden focus:border-focus/60 sm:w-48"
              />
              <Button size="sm" variant="primary" onClick={() => act(`/api/admin/reports/${r.id}/review`, { note }, "İncelendi olarak işaretlendi.")}>
                <CheckCircle2 className="size-3.5" /> İncelendi
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => act(`/api/admin/reports/${r.id}/review`, { reopen: true }, "Bildirim yeniden açıldı.")}>
              <RotateCcw className="size-3.5" /> Yeniden aç
            </Button>
          )}
        </div>
      </footer>
    </article>
  );
}

function PersonBox({ title, p, danger, onBan, onLogs }: { title: string; p: Person; danger?: boolean; onBan: () => void; onLogs: () => void }) {
  return (
    <div className={cn("rounded-xl border p-3", danger ? "border-danger/25 bg-danger/[0.04]" : "border-line bg-panel-2/60")}>
      <div className="flex items-center justify-between">
        <span className="text-[11.5px] font-medium uppercase tracking-wide text-faint">{title}</span>
        {!!p.priorReports && <Chip tone="warn">{p.priorReports} başka bildirim</Chip>}
      </div>
      <div className="mt-1 truncate text-[15px] font-semibold">{p.nickname}</div>
      <div className="mt-2 text-[11px] font-medium uppercase tracking-wide text-faint">IP adresi</div>
      <div className="mt-1">
        <IpTag ip={p.ip} />
      </div>
      {p.banned && (
        <div className="mt-2">
          <Chip tone="danger">
            <Ban className="size-3" /> Engelli · {banUntil(p.banned)}
          </Chip>
        </div>
      )}
      {p.ip && (
        <div className="mt-2.5 flex gap-1.5">
          {!p.banned && (
            <Button size="sm" variant={danger ? "danger" : "secondary"} onClick={onBan}>
              <Ban className="size-3.5" /> IP engelle
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onLogs}>
            <Search className="size-3.5" /> Kayıtlar
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------- Engel penceresi ----------

function BanDialog({
  target,
  onClose,
  call,
  onDone,
}: {
  target: { ip: string; nickname?: string; reportId?: string } | null;
  onClose: () => void;
  call: Call;
  onDone: (text: string) => void;
}) {
  const [ip, setIp] = useState("");
  const [duration, setDuration] = useState<string>("1d");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) return;
    setIp(target.ip);
    setDuration("1d");
    setReason("");
    setError("");
  }, [target]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await call<{ kicked: number }>("/api/admin/bans", { ip, duration, reason, reportId: target?.reportId });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    const d = DURATIONS.find((x) => x.id === duration)!.label.toLowerCase();
    onDone(`${ip} ${d} engellendi${r.data.kicked ? `, ${r.data.kicked} bağlantı düşürüldü` : ""}.`);
  };

  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title="IP adresini engelle"
      description={target?.nickname ? `“${target.nickname}” takma adlı kişinin bağlantısı` : "Engellenen adres oda kuramaz, odalara katılamaz, dosya yükleyemez."}
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="ban-ip">IP adresi</Label>
          <Input id="ban-ip" value={ip} onChange={(e) => setIp(e.target.value)} className="font-mono" required placeholder="ör. 85.105.12.34" />
          {isLocalIp(ip.trim()) ? (
            <p className="mt-1.5 text-xs text-info">Bu senin bilgisayarının yerel adresi. Engellersen bu bilgisayardan odalara giremezsin (panel etkilenmez).</p>
          ) : (
            ip.includes(":") && <p className="mt-1.5 text-xs text-muted">IPv6 adreslerinde engel /64 bloğunun tamamına uygulanır.</p>
          )}
        </div>
        <div>
          <Label>Süre</Label>
          <div className="grid grid-cols-5 gap-1.5">
            {DURATIONS.map((d) => (
              <button
                type="button"
                key={d.id}
                onClick={() => setDuration(d.id)}
                className={cn(
                  "rounded-lg border px-1 py-2 text-[13px] transition",
                  duration === d.id ? (d.id === "perm" ? "border-danger/50 bg-danger/10 text-[#ff8a9c]" : "border-focus/50 bg-focus/10 text-focus") : "border-line text-fg-2 hover:bg-panel-3",
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <Label htmlFor="ban-reason">Neden</Label>
          <Input id="ban-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Kullanım koşullarının ihlali" />
        </div>
        <p className="rounded-lg border border-warn/25 bg-warn/[0.06] px-3 py-2 text-[12.5px] leading-relaxed text-fg-2">
          Aynı ağı (okul, yurt, mobil operatör) paylaşan başka kişiler de etkilenebilir. Emin değilsen kısa süreli engel seç.
        </p>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" variant="danger" loading={busy}>
            <Ban className="size-4" /> Engelle
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- Engeller ----------

// ---------- Geri bildirim ----------

const FEEDBACK_KIND_LABEL: Record<FeedbackKind, { label: string; tone: "danger" | "focus" | "muted" }> = {
  bug: { label: "Hata", tone: "danger" },
  idea: { label: "Öneri", tone: "focus" },
  other: { label: "Diğer", tone: "muted" },
};

/** Tarayıcı bilgisinden kısa bir ad çıkarır (ör. "Chrome · Windows") */
function shortUa(ua: string | null) {
  if (!ua) return null;
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Tarayıcı";
  const o = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  return o ? `${b} · ${o}` : b;
}

function Feedback({
  call,
  notify,
  onLogs,
  onChange,
}: {
  call: Call;
  notify: (t: Toast) => void;
  onLogs: (q: { ip?: string; room?: string }) => void;
  onChange: () => void;
}) {
  const [status, setStatus] = useState<"open" | "done" | "all">("open");
  const [list, setList] = useState<FeedbackItem[] | null>(null);
  const load = useCallback(
    () => void call<FeedbackItem[]>(`/api/admin/feedback?status=${status}`).then((r) => r.ok && setList(r.data)),
    [call, status],
  );
  useEffect(load, [load]);

  const act = async (f: FeedbackItem, what: "done" | "open" | "delete") => {
    if (what === "delete" && !confirm("Bu geri bildirim kalıcı olarak silinsin mi?")) return;
    const r =
      what === "delete"
        ? await call(`/api/admin/feedback/${f.id}/delete`, {})
        : await call(`/api/admin/feedback/${f.id}/status`, { done: what === "done" });
    if (!r.ok) return notify({ kind: "err", text: r.error });
    // "Tümü" görünümünde durum yerinde güncellenir; diğerlerinde öğe listeden çıkar
    setList((l) => {
      if (!l) return l;
      if (what === "delete" || status !== "all") return l.filter((x) => x.id !== f.id);
      return l.map((x) => (x.id === f.id ? { ...x, status: what } : x));
    });
    onChange();
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(
          [
            ["open", "Yeni"],
            ["done", "Okundu"],
            ["all", "Tümü"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setStatus(k)}
            aria-pressed={status === k}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-[13px] font-medium transition",
              status === k ? "border-focus/40 bg-focus/10 text-focus" : "border-line text-muted hover:text-fg",
            )}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12.5px] text-faint">Bağlantı başına günde en fazla 5 geri bildirim alınır.</span>
      </div>
      {!list ? (
        <div className="h-40 animate-pulse rounded-2xl border border-line bg-panel" />
      ) : list.length === 0 ? (
        <Empty icon={MessageSquareText} text={status === "open" ? "Yeni geri bildirim yok." : "Geri bildirim yok."} />
      ) : (
        <div className="space-y-3">
          {list.map((f) => {
            const k = FEEDBACK_KIND_LABEL[f.kind] ?? FEEDBACK_KIND_LABEL.other;
            return (
              <article key={f.id} className={cn("rounded-2xl border border-line bg-panel p-4", f.status === "done" && "opacity-70")}>
                <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                  <Chip tone={k.tone}>{k.label}</Chip>
                  {f.status === "done" && <Chip tone="ok">Okundu</Chip>}
                  <span title={fmtTime(f.createdAt)}>{fmtAgo(f.createdAt)}</span>
                  {f.page && <span className="font-mono text-[12px] text-faint">{f.page}</span>}
                  {shortUa(f.userAgent) && <span title={f.userAgent ?? ""}>· {shortUa(f.userAgent)}</span>}
                </div>
                <p className="mt-3 whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-fg">{f.message}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                  <IpTag ip={f.ip} size="sm" />
                  {f.email && (
                    <a href={`mailto:${f.email}`} className="rounded-md border border-line px-1.5 py-0.5 text-[12px] text-info hover:border-info/40">
                      {f.email}
                    </a>
                  )}
                  {f.roomId && (
                    <button onClick={() => onLogs({ room: f.roomId! })} className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[12px] text-fg-2 hover:text-fg">
                      oda {f.roomId}
                    </button>
                  )}
                  <span className="ml-auto flex gap-1">
                    {f.status === "open" ? (
                      <Button size="sm" variant="ghost" onClick={() => act(f, "done")}>
                        <CheckCircle2 className="size-3.5" /> Okundu
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => act(f, "open")}>
                        <RotateCcw className="size-3.5" /> Yeniye al
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => act(f, "delete")} title="Sil">
                      <Trash2 className="size-3.5" />
                    </Button>
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Bans({ call, notify, onBan, onChange }: { call: Call; notify: (t: Toast) => void; onBan: () => void; onChange: () => void }) {
  const [list, setList] = useState<BanInfo[] | null>(null);
  const load = useCallback(() => void call<BanInfo[]>("/api/admin/bans").then((r) => r.ok && setList(r.data)), [call]);
  useEffect(load, [load]);

  const revoke = async (b: BanInfo) => {
    if (!confirm(`${b.ip} adresinin engeli kaldırılsın mı?`)) return;
    const r = await call(`/api/admin/bans/${b.id}/revoke`, {});
    notify(r.ok ? { kind: "ok", text: "Engel kaldırıldı." } : { kind: "err", text: r.error });
    if (r.ok) {
      load();
      onChange();
    }
  };

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">Süresi dolan engeller kendiliğinden kalkar. Tüm işlemler kayıt altındadır.</p>
        <Button size="sm" variant="primary" onClick={onBan}>
          <Ban className="size-3.5" /> Yeni engel
        </Button>
      </div>
      {!list ? (
        <div className="h-40 animate-pulse rounded-2xl border border-line bg-panel" />
      ) : list.length === 0 ? (
        <Empty icon={ShieldAlert} text="Aktif engel yok." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line">
          <table className="w-full text-left text-[13.5px]">
            <thead className="bg-panel-2 text-[12px] text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">IP</th>
                <th className="px-4 py-2.5 font-medium">Bitiş</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Neden</th>
                <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Eklendi</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft bg-panel">
              {list.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3">
                    <IpTag ip={b.ip} size="sm" />
                    {b.key !== b.ip && <div className="font-mono text-[11px] text-faint">{b.key}</div>}
                  </td>
                  <td className="px-4 py-3">{b.until ? fmtTime(b.until) : <Chip tone="danger">Kalıcı</Chip>}</td>
                  <td className="hidden max-w-[280px] truncate px-4 py-3 text-fg-2 md:table-cell">{b.reason}</td>
                  <td className="hidden px-4 py-3 text-muted sm:table-cell">{fmtAgo(b.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="ghost" onClick={() => revoke(b)}>
                      <Undo2 className="size-3.5" /> Kaldır
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------- Odalar ----------

type RoomsProps = {
  call: Call;
  notify: (t: Toast) => void;
  onLogs: (q: { room: string }) => void;
  onChange: () => void;
  onBan: (t: { ip: string; nickname?: string }) => void;
};

function Rooms(props: RoomsProps) {
  return (
    <div className="space-y-5">
      <PublicRoomsSwitch call={props.call} notify={props.notify} />
      <RoomsList {...props} />
    </div>
  );
}

type PublicSwitchState = { open: boolean; message: string; changedAt: number };

/** Herkese açık oda oluşturmayı aç/kapa. Kapatınca mevcut açık odalar süreleri bitene kadar listede kalır. */
function PublicRoomsSwitch({ call, notify }: { call: Call; notify: (t: Toast) => void }) {
  const [s, setS] = useState<PublicSwitchState | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void call<PublicSwitchState>("/api/admin/public-rooms").then((r) => {
      if (r.ok) {
        setS(r.data);
        setMessage(r.data.message);
      }
    });
  }, [call]);

  async function toggle(open: boolean) {
    if (!open && !confirm("Herkese açık oda oluşturma kapatılsın mı? Mevcut açık odalar süreleri bitene kadar listede kalır.")) return;
    setBusy(true);
    const r = await call<PublicSwitchState>("/api/admin/public-rooms", { open, message });
    setBusy(false);
    if (!r.ok) return notify({ kind: "err", text: r.error });
    setS(r.data);
    notify({ kind: "ok", text: open ? "Herkese açık oda oluşturma açıldı." : "Herkese açık oda oluşturma kapatıldı." });
  }

  if (!s) return <div className="h-24 animate-pulse rounded-2xl border border-line bg-panel" />;
  return (
    <section className={cn("rounded-2xl border p-4 sm:p-5", s.open ? "border-line bg-panel" : "border-warn/35 bg-warn/[0.05]")}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", s.open ? "bg-break/15 text-break" : "bg-warn/15 text-warn")}>
          {s.open ? <Globe className="size-5" /> : <Lock className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Herkese açık oda oluşturma: {s.open ? "Açık" : "Kapalı"}</div>
          <div className="text-[13px] text-muted">
            {s.open
              ? "Ziyaretçiler oda kurarken “Herkese açık” seçebilir."
              : `Yeni açık oda kurulamıyor${s.changedAt ? ` (${fmtTime(s.changedAt)} itibarıyla)` : ""}. Mevcut açık odalar süreleri bitene kadar listede.`}
          </div>
        </div>
        <Button size="sm" variant={s.open ? "danger" : "primary"} loading={busy} onClick={() => toggle(!s.open)}>
          {s.open ? (
            <>
              <Lock className="size-3.5" /> Kapat
            </>
          ) : (
            <>
              <Globe className="size-3.5" /> Yeniden aç
            </>
          )}
        </Button>
      </div>
      {s.open && (
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={200}
          placeholder="Kapatırken gösterilecek mesaj (isteğe bağlı) — örn. “Bakım nedeniyle kısa süreliğine kapalı.”"
          className="mt-3 h-9 w-full rounded-lg border border-line bg-ink/60 px-3 text-[13px] outline-hidden placeholder:text-faint focus:border-focus/60"
        />
      )}
      {!s.open && s.message && (
        <p className="mt-3 rounded-lg border border-line-soft bg-ink/40 px-3 py-2 text-[13px] text-fg-2">Gösterilen mesaj: “{s.message}”</p>
      )}
    </section>
  );
}

function RoomsList({ call, notify, onLogs, onChange, onBan }: RoomsProps) {
  const [list, setList] = useState<RoomRow[] | null>(null);
  const [manage, setManage] = useState<string | null>(null);
  const [vis, setVis] = useState<"all" | "public" | "private">("all");
  const [now, setNow] = useState(Date.now());
  const load = useCallback(() => void call<RoomRow[]>("/api/admin/rooms").then((r) => r.ok && setList(r.data)), [call]);
  useEffect(load, [load]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const close = async (room: RoomRow) => {
    if (!confirm(`“${room.name}” (${room.id}) kapatılsın mı? Herkes çıkarılır, tüm içerik silinir.`)) return;
    const r = await call(`/api/admin/rooms/${room.id}/close`, { reason: "yönetici kapattı" });
    notify(r.ok ? { kind: "ok", text: "Oda kapatıldı." } : { kind: "err", text: r.error });
    if (r.ok) {
      load();
      onChange();
    }
  };

  if (!list) return <div className="h-40 animate-pulse rounded-2xl border border-line bg-panel" />;
  if (!list.length) return <Empty icon={DoorClosed} text="Şu an açık oda yok." />;
  const pubCount = list.filter((r) => r.isPublic).length;
  const shown = list.filter((r) => vis === "all" || (vis === "public") === r.isPublic);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {(
          [
            ["all", `Tümü (${list.length})`],
            ["public", `Herkese açık (${pubCount})`],
            ["private", `Özel (${list.length - pubCount})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setVis(k)}
            className={cn(
              "rounded-full border px-3 py-1 text-[13px] transition",
              vis === k ? "border-focus/50 bg-focus/10 text-focus" : "border-line bg-panel text-fg-2 hover:text-fg",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {shown.map((r) => {
        const left = Math.max(0, Math.round((r.expiresAt - now) / 60000));
        return (
          <div key={r.id} className="rounded-2xl border border-line bg-panel p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-semibold">{r.name}</div>
                <div className="font-mono text-[12.5px] text-muted">{r.id}</div>
              </div>
              <div className="flex shrink-0 gap-1">
                {r.isPublic && <Chip>Açık · {categoryLabel(r.category)}</Chip>}
                {r.locked && <Chip>Kilitli</Chip>}
              </div>
            </div>
            <div className="mt-3 flex items-center gap-4 text-[13px] text-fg-2">
              <span className="flex items-center gap-1.5">
                <span className={cn("size-2 rounded-full", r.online ? "bg-break" : "bg-faint")} />
                {r.online} çevrimiçi
              </span>
              <span>{r.members} üye</span>
              <span className="ml-auto text-muted">{left} dk kaldı</span>
            </div>
            <div className="mt-3 flex gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => setManage(r.id)}>
                <Settings2 className="size-3.5" /> Yönet
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onLogs({ room: r.id })}>
                <Search className="size-3.5" /> Kayıtlar
              </Button>
              <Button size="sm" variant="danger" className="ml-auto" onClick={() => close(r)}>
                <DoorClosed className="size-3.5" /> Kapat
              </Button>
            </div>
          </div>
        );
      })}
    </div>
      <RoomManage
        roomId={manage}
        call={call}
        notify={notify}
        onBan={onBan}
        onClose={() => {
          setManage(null);
          load();
        }}
      />
    </div>
  );
}

/** Odaya müdahale: kimler var, yönetim mesajı, çıkar/yasakla, süre uzat. Mesaj içerikleri gösterilmez. */
function RoomManage({
  roomId,
  call,
  notify,
  onBan,
  onClose,
}: {
  roomId: string | null;
  call: Call;
  notify: (t: Toast) => void;
  onBan: (t: { ip: string; nickname?: string }) => void;
  onClose: () => void;
}) {
  const [d, setD] = useState<AdminRoomDetail | null>(null);
  const [gone, setGone] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    if (!roomId) return;
    const r = await call<AdminRoomDetail>(`/api/admin/rooms/${roomId}/detail`);
    if (r.ok) setD(r.data);
    else setGone(true);
  }, [roomId, call]);

  useEffect(() => {
    setD(null);
    setGone(false);
    setText("");
    if (!roomId) return;
    void load();
    // Açıkken kimin girip çıktığı canlı görünsün
    const t = setInterval(() => {
      void load();
      setNow(Date.now());
    }, 5000);
    return () => clearInterval(t);
  }, [roomId, load]);

  const run = async (key: string, url: string, body: unknown, ok: string) => {
    setBusy(key);
    const r = await call(url, body);
    setBusy(null);
    notify(r.ok ? { kind: "ok", text: ok } : { kind: "err", text: r.error });
    if (r.ok) void load();
    return r.ok;
  };

  const sendNotice = async (e: FormEvent) => {
    e.preventDefault();
    if (await run("notice", `/api/admin/rooms/${roomId}/notice`, { text }, "Mesaj odaya gönderildi.")) setText("");
  };

  const kick = (m: AdminRoomDetail["members"][number], ban: boolean) => {
    const q = ban
      ? `${m.nickname} odadan çıkarılsın ve bu odaya tekrar girmesi yasaklansın mı?`
      : `${m.nickname} odadan çıkarılsın mı? (Davet linkiyle tekrar girebilir.)`;
    if (!confirm(q)) return;
    void run(`kick:${m.id}`, `/api/admin/rooms/${roomId}/kick`, { memberId: m.id, ban }, ban ? "Çıkarıldı ve odaya yasaklandı." : "Odadan çıkarıldı.");
  };

  const left = d ? Math.max(0, Math.round((d.expiresAt - now) / 60000)) : 0;
  const online = d?.members.filter((m) => m.online).length ?? 0;

  return (
    <Modal open={!!roomId} onClose={onClose} width="max-w-2xl" title={d ? d.name : "Oda"} description={d ? <span className="font-mono">{d.id}</span> : undefined}>
      {gone ? (
        <Empty icon={DoorClosed} text="Oda kapanmış ya da süresi dolmuş." />
      ) : !d ? (
        <div className="h-48 animate-pulse rounded-2xl border border-line bg-panel-2" />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-2">
            <span className="flex items-center gap-1.5">
              <span className={cn("size-2 rounded-full", online ? "bg-break" : "bg-faint")} />
              {online} çevrimiçi · {d.members.length} üye
            </span>
            {d.isPublic && <Chip>Herkese açık</Chip>}
            {d.locked && <Chip>Kilitli</Chip>}
            {d.bans > 0 && <Chip tone="warn">{d.bans} yasaklı</Chip>}
            <span className="ml-auto flex items-center gap-1.5">
              <Clock className="size-3.5 text-muted" /> {left} dk kaldı
            </span>
          </div>

          {/* Süre uzat */}
          <section>
            <h3 className="mb-2 text-[12.5px] font-semibold uppercase tracking-wider text-muted">Süre uzat</h3>
            <div className="flex flex-wrap gap-2">
              {ADMIN_EXTEND_MINUTES.map((m) => (
                <Button
                  key={m}
                  size="sm"
                  loading={busy === `ext:${m}`}
                  onClick={() => void run(`ext:${m}`, `/api/admin/rooms/${roomId}/extend`, { minutes: m }, `Oda ${m} dakika uzatıldı.`)}
                >
                  +{m >= 60 ? `${m / 60} saat` : `${m} dk`}
                </Button>
              ))}
            </div>
          </section>

          {/* Yönetim mesajı */}
          <section>
            <h3 className="mb-2 text-[12.5px] font-semibold uppercase tracking-wider text-muted">Odaya yönetim mesajı</h3>
            <form onSubmit={sendNotice} className="flex gap-2">
              <Input
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={ADMIN_NOTICE_MAX}
                placeholder="Ör. Lütfen kullanım koşullarına uygun davranın."
              />
              <Button type="submit" variant="primary" loading={busy === "notice"} disabled={text.trim().length < 2}>
                <Send className="size-3.5" /> Gönder
              </Button>
            </form>
            <p className="mt-1.5 text-[12px] text-faint">
              Odadaki herkese üstte “Yönetim:” şeridi olarak görünür. Kaydedilmez; yalnızca o an içeride olanlar görür.
            </p>
          </section>

          {/* Kimler var */}
          <section>
            <h3 className="mb-2 text-[12.5px] font-semibold uppercase tracking-wider text-muted">Odadakiler</h3>
            {d.members.length === 0 ? (
              <p className="text-sm text-muted">Odada kimse yok.</p>
            ) : (
              <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line">
                {d.members.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-panel-2/40 px-3 py-2.5">
                    <span className={cn("size-2 shrink-0 rounded-full", m.online ? "bg-break" : "bg-faint")} title={m.online ? "çevrimiçi" : "çevrimdışı"} />
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium">{m.nickname}</span>
                      <span className="block text-[12px] text-muted">
                        {ROLE_LABEL[m.role]}
                        {m.voice && <> · 🔊 {m.voice}</>} · {fmtAgo(m.joinedAt, now)} katıldı
                      </span>
                    </span>
                    <span className="ml-auto flex flex-wrap items-center gap-1.5">
                      <IpTag ip={m.ip} size="sm" />
                      <Button size="sm" variant="ghost" loading={busy === `kick:${m.id}`} onClick={() => kick(m, false)} title="Odadan çıkar">
                        <LogOut className="size-3.5" /> Çıkar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => kick(m, true)} title="Odadan çıkar ve bu odaya yasakla">
                        <UserX className="size-3.5" /> Yasakla
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => onBan({ ip: m.ip, nickname: m.nickname })} title="Site geneli IP engeli">
                        <Ban className="size-3.5" />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-faint">
              <Lock className="size-3" /> Oda mesajları burada gösterilmez; yalnızca bildirilen mesajlar “Bildirimler”de incelenir.
            </p>
          </section>
        </div>
      )}
    </Modal>
  );
}

// ---------- Oda Pass ----------

type PassSum = { count: number; revenue: number };
type PassStats = {
  testMode: boolean;
  today: PassSum;
  month: PassSum;
  all: PassSum;
  test: PassSum;
  usesToday: number;
  usesAll: number;
  creditsOutstanding: number;
};
type PassRowT = {
  id: string;
  hint: string;
  packageId: string;
  credits: number;
  creditsLeft: number;
  amountTry: number;
  provider: "test" | "paddle" | "admin";
  providerRef: string | null;
  status: "active" | "revoked";
  replaced: boolean;
  ip: string;
  createdAt: number;
  uses: number;
  lastUse: number | null;
};
type PassUse = { roomId: string; roomName: string; nickname: string; ip: string; at: number };

const tl = (n: number) => `${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} TL`;
const PROVIDER_LABEL = { test: "Test", paddle: "Paddle", admin: "Yenileme" } as const;

type PassState = "active" | "used" | "revoked";
const passState = (p: PassRowT): PassState => (p.status !== "active" ? "revoked" : p.creditsLeft > 0 ? "active" : "used");
const PASS_TABS = [
  ["active", "Aktif"],
  ["used", "Bitti"],
  ["revoked", "İptal / Yenilendi"],
  ["all", "Tümü"],
] as const;

function Passes({ call, notify, onLogs }: { call: Call; notify: (t: Toast) => void; onLogs: (q: { ip?: string; room?: string }) => void }) {
  const [data, setData] = useState<{ stats: PassStats; list: PassRowT[] } | null>(null);
  const [filter, setFilter] = useState("");
  const [tab, setTab] = useState<PassState | "all">("active");
  const [open, setOpen] = useState<string | null>(null);
  const [uses, setUses] = useState<Record<string, PassUse[]>>({});
  const [fresh, setFresh] = useState<{ code: string; credits: number } | null>(null);
  const load = useCallback(() => void call<{ stats: PassStats; list: PassRowT[] }>("/api/admin/passes").then((r) => r.ok && setData(r.data)), [call]);
  useEffect(load, [load]);

  const toggle = async (id: string) => {
    if (open === id) return setOpen(null);
    setOpen(id);
    if (!uses[id]) {
      const r = await call<PassUse[]>(`/api/admin/passes/${id}/uses`);
      if (r.ok) setUses((u) => ({ ...u, [id]: r.data }));
    }
  };
  const revoke = async (p: PassRowT) => {
    if (!confirm(`…${p.hint} ile biten kod iptal edilsin mi? Kalan ${p.creditsLeft} hak kullanılamaz hale gelir.`)) return;
    const r = await call(`/api/admin/passes/${p.id}/revoke`, {});
    notify(r.ok ? { kind: "ok", text: "Kod iptal edildi." } : { kind: "err", text: r.error });
    if (r.ok) load();
  };
  const reissue = async (p: PassRowT) => {
    if (!confirm(`…${p.hint} ile biten kod iptal edilip kalan ${p.creditsLeft} hakla yeni kod üretilsin mi?`)) return;
    const r = await call<{ code: string; credits: number }>(`/api/admin/passes/${p.id}/reissue`, {});
    if (!r.ok) return notify({ kind: "err", text: r.error });
    setFresh(r.data);
    load();
  };

  if (!data) return <div className="h-40 animate-pulse rounded-2xl border border-line bg-panel" />;
  const { stats } = data;
  const q = filter.trim();
  const counts = { active: 0, used: 0, revoked: 0, all: data.list.length };
  for (const p of data.list) counts[passState(p)]++;
  // Arama yapılırken sekme yok sayılır: aranan kod hangi durumda olursa olsun bulunur
  const list = q
    ? data.list.filter((p) => p.hint === q.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(-4) || (!!p.ip && p.ip.includes(q)) || p.id === q)
    : tab === "all"
      ? data.list
      : data.list.filter((p) => passState(p) === tab);

  return (
    <div className="space-y-6">
      {stats.testMode && (
        <div className="flex items-start gap-3 rounded-2xl border border-info/30 bg-info/[0.07] p-4 text-[13.5px] text-[#b9c8ff]">
          <PassMark id="adm-pm" className="size-9 shrink-0" />
          <p>
            <b>Test modu açık.</b> Satın alma sayfası gerçek ödeme almadan kod üretiyor; test satışları gelire sayılmaz. Canlıya geçerken
            <code className="mx-1 rounded bg-ink/60 px-1">PASS_TEST_MODE=false</code> yapılmalı ve bir ödeme sağlayıcısı bağlanmalı (bu sürümde yok).
          </p>
        </div>
      )}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <PassStat label="Bugün gelir" value={tl(stats.today.revenue)} sub={`${stats.today.count} satış`} />
        <PassStat label="Son 30 gün" value={tl(stats.month.revenue)} sub={`${stats.month.count} satış`} />
        <PassStat label="Toplam gelir" value={tl(stats.all.revenue)} sub={`${stats.all.count} satış`} />
        <PassStat label="Kullanılan Pass" value={String(stats.usesAll)} sub={`bugün ${stats.usesToday} · bekleyen ${stats.creditsOutstanding}`} />
      </section>
      {stats.test.count > 0 && (
        <p className="-mt-3 text-[12.5px] text-faint">Test ya da yenileme ile üretilen kod: {stats.test.count} (gelire dahil değil)</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {PASS_TABS.map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            aria-pressed={tab === k}
            disabled={!!q}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-[13px] transition disabled:opacity-40",
              tab === k ? "border-focus/40 bg-focus/10 text-focus" : "border-line text-muted hover:text-fg",
            )}
          >
            {label} <span className="tabular-nums opacity-70">{counts[k]}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Kodun son 4 karakteri ya da IP" className="h-10 max-w-xs font-mono" />
        <span className="text-[12.5px] text-muted">{list.length} kod</span>
      </div>

      {list.length === 0 ? (
        <Empty icon={Ticket} text={!data.list.length ? "Henüz Pass satılmadı." : q ? "Aramaya uyan kod yok." : "Bu durumda kod yok."} />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line">
          <ul className="divide-y divide-line-soft bg-panel">
            {list.map((p) => (
              <li key={p.id}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <button onClick={() => void toggle(p.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <PassMark id={`ap-${p.id}`} className={cn("size-9 shrink-0", p.status !== "active" && "opacity-40 grayscale")} />
                    <span className="min-w-0">
                      <span className="block font-mono text-[13.5px]">
                        ODA-····-····-<b className="text-fg">{p.hint}</b>
                      </span>
                      <span className="block text-[12px] text-muted">
                        {fmtTime(p.createdAt)} · {PROVIDER_LABEL[p.provider]} · {tl(p.amountTry)}
                      </span>
                    </span>
                  </button>
                  <span className="text-[13px] tabular-nums">
                    <b className={p.creditsLeft > 0 && p.status === "active" ? "text-pass" : "text-muted"}>{p.creditsLeft}</b>
                    <span className="text-muted"> / {p.credits} hak</span>
                  </span>
                  {p.status === "active" ? (
                    p.creditsLeft > 0 ? <Chip tone="ok">Aktif</Chip> : <Chip>Bitti</Chip>
                  ) : (
                    <Chip tone="danger">{p.replaced ? "Yenilendi" : "İptal"}</Chip>
                  )}
                  {p.status === "active" && p.creditsLeft > 0 && (
                    <span className="flex gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => reissue(p)} title="Kalan haklarla yeni kod üret">
                        <RotateCcw className="size-3.5" /> Yeni kod
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => revoke(p)}>
                        <X className="size-3.5" /> İptal
                      </Button>
                    </span>
                  )}
                </div>
                {open === p.id && (
                  <div className="border-t border-line-soft bg-panel-2/60 px-4 py-3 text-[13px]">
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-muted">
                      Satın alan IP: <IpTag ip={p.ip} size="sm" />
                      {p.providerRef && <span className="font-mono text-[11.5px] text-faint">ref: {p.providerRef}</span>}
                    </div>
                    {!uses[p.id] ? (
                      <p className="text-muted">Yükleniyor…</p>
                    ) : uses[p.id].length === 0 ? (
                      <p className="text-muted">Henüz kullanılmadı.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {uses[p.id].map((u, i) => (
                          <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="tabular-nums text-fg-2">{fmtTime(u.at)}</span>
                            <span>{u.nickname}</span>
                            <button className="font-mono text-[12px] text-muted hover:text-focus" onClick={() => onLogs({ room: u.roomId })}>
                              “{u.roomName}” {u.roomId}
                            </button>
                            <IpTag ip={u.ip} size="sm" />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Modal open={!!fresh} onClose={() => setFresh(null)} title="Yeni kod üretildi" description="Bu kod yalnızca şimdi görünür. Kullanıcıya ilet; eski kod artık çalışmaz.">
        {fresh && (
          <div className="space-y-4">
            <div className="rounded-2xl border-2 border-dashed border-pass/60 bg-pass/[0.08] px-4 py-3 text-center">
              <p className="font-mono text-[20px] font-bold tracking-[0.1em] text-pass">{fresh.code}</p>
              <p className="mt-1 text-[12.5px] text-muted">{fresh.credits} hak</p>
            </div>
            <Button
              variant="primary"
              className="w-full"
              onClick={() => {
                void navigator.clipboard?.writeText(fresh.code);
                notify({ kind: "ok", text: "Kod kopyalandı." });
              }}
            >
              <Copy className="size-4" /> Kopyala
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

function PassStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <div className="text-[12.5px] text-muted">{label}</div>
      <div className="mt-2 text-xl font-bold tabular-nums">{value}</div>
      <div className="mt-0.5 text-[12px] text-faint">{sub}</div>
    </div>
  );
}

// ---------- Kayıt arama ----------

const EVENT_LABEL: Record<string, string> = {
  room_create: "Oda kurdu",
  room_join: "Odaya katıldı",
  room_expire: "Oda silindi",
  room_lock: "Oda kilidi",
  connect: "Bağlandı",
  disconnect: "Ayrıldı",
  message: "Mesaj",
  message_delete: "Mesaj sildi",
  upload: "Dosya yükledi",
  report: "Bildirim",
  feedback: "Geri bildirim",
  note_add: "Not ekledi",
  note_delete: "Not sildi",
  code_lock: "Kod editörünü kilitledi/açtı",
  kick: "Üye çıkardı",
  unban: "Oda yasağını kaldırdı",
  poll_create: "Anket açtı",
  role_change: "Rol değişti",
  voice_join: "Sese katıldı",
  voice_leave: "Sesten ayrıldı",
  screen_share: "Ekran paylaşımı",
  ai_ask: "Asistan sorusu",
  admin_login: "Yönetici girişi",
  admin_login_fail: "Hatalı yönetici girişi",
  admin_login_password_ok: "Yönetici şifresi doğru (2FA bekleniyor)",
  admin_login_2fa_fail: "Hatalı 2FA kodu",
  admin_login_backup_code: "Yedek kodla yönetici girişi",
  admin_ban: "Engel",
  admin_unban: "Engel kaldırma",
  admin_close_room: "Oda kapatma",
  admin_notice: "Yönetim mesajı",
  admin_kick: "Yönetim çıkardı",
  admin_extend: "Yönetim uzattı",
  admin_delete_message: "Mesaj silme (yönetici)",
  share_create: "PDF paylaşımı",
  share_delete: "PDF paylaşımı silme",
  admin_delete_share: "PDF kaldırma (yönetici)",
  admin_public_rooms: "Açık oda oluşturma (yönetici)",
  room_extend: "Oda uzatıldı (Pass)",
  pass_buy: "Pass satın alındı",
  admin_pass: "Pass işlemi (yönetici)",
};

function Logs({ call, initial, onBan }: { call: Call; initial: { ip?: string; room?: string } | null; onBan: (t: { ip: string; nickname?: string }) => void }) {
  const [ip, setIp] = useState(initial?.ip ?? "");
  const [room, setRoom] = useState(initial?.room ?? "");
  const [nick, setNick] = useState("");
  const [date, setDate] = useState("");
  const [list, setList] = useState<LogRow[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const search = useCallback(
    async (q: { ip: string; room: string; nick: string; date: string }) => {
      setBusy(true);
      setError("");
      const p = new URLSearchParams();
      if (q.ip.trim()) p.set("ip", q.ip.trim());
      if (q.room.trim()) p.set("room", q.room.trim());
      if (q.nick.trim()) p.set("nick", q.nick.trim());
      if (q.date) {
        // Seçilen gün, Türkiye saatine göre
        const start = new Date(`${q.date}T00:00:00+03:00`).getTime();
        p.set("from", String(start));
        p.set("to", String(start + 86400000 - 1));
      }
      const r = await call<LogRow[]>(`/api/admin/logs?${p}`);
      setBusy(false);
      if (r.ok) setList(r.data);
      else {
        setList(null);
        setError(r.error);
      }
    },
    [call],
  );

  useEffect(() => {
    if (initial?.ip || initial?.room) void search({ ip: initial.ip ?? "", room: initial.room ?? "", nick: "", date: "" });
  }, [initial, search]);

  const ips = useMemo(() => new Set(list?.map((l) => l.ip)), [list]);

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search({ ip, room, nick, date });
        }}
        className="grid gap-3 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_170px_auto]"
      >
        <div>
          <Label htmlFor="q-ip">IP adresi</Label>
          <Input id="q-ip" value={ip} onChange={(e) => setIp(e.target.value)} className="h-10 font-mono" placeholder="85.105.12.34" />
        </div>
        <div>
          <Label htmlFor="q-room">Oda kodu</Label>
          <Input id="q-room" value={room} onChange={(e) => setRoom(e.target.value)} className="h-10 font-mono" placeholder="ab3k9xqz" />
        </div>
        <div>
          <Label htmlFor="q-nick">Takma ad</Label>
          <Input id="q-nick" value={nick} onChange={(e) => setNick(e.target.value)} className="h-10" />
        </div>
        <div>
          <Label htmlFor="q-date">Gün</Label>
          <Input id="q-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10" />
        </div>
        <div className="flex items-end">
          <Button type="submit" variant="primary" className="w-full" loading={busy}>
            <Search className="size-4" /> Ara
          </Button>
        </div>
      </form>
      <p className="mt-2 text-xs text-faint">Mesaj içerikleri kayıtlarda tutulmaz; yalnızca kim, ne zaman, hangi odada ve hangi IP'den bilgisi vardır. En fazla 500 sonuç gösterilir.</p>
      <div className="mt-3">
        <ErrorNote>{error}</ErrorNote>
      </div>

      {list &&
        (list.length === 0 ? (
          <div className="mt-4">
            <Empty icon={Search} text="Bu ölçütlere uyan kayıt yok." />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-line scroll-thin">
            <div className="flex items-center justify-between border-b border-line-soft bg-panel-2 px-4 py-2 text-[12.5px] text-muted">
              <span>
                {list.length} kayıt · {ips.size} farklı IP
              </span>
            </div>
            <table className="w-full min-w-[820px] text-left text-[13px]">
              <thead className="bg-panel-2 text-[12px] text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Zaman</th>
                  <th className="px-3 py-2 font-medium">Olay</th>
                  <th className="px-3 py-2 font-medium">Oda</th>
                  <th className="px-3 py-2 font-medium">Takma ad</th>
                  <th className="px-3 py-2 font-medium">IP : port</th>
                  <th className="px-3 py-2 font-medium">Ayrıntı</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft bg-panel">
                {list.map((l) => (
                  <tr key={l.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-fg-2">{fmtTime(l.at)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{EVENT_LABEL[l.event] ?? l.event}</td>
                    <td className="px-3 py-2 font-mono text-[12px]">
                      {l.roomId ? (
                        <button className="hover:text-focus" onClick={() => void search({ ip: "", room: l.roomId!, nick: "", date: "" })}>
                          {l.roomId}
                        </button>
                      ) : (
                        "–"
                      )}
                    </td>
                    <td className="max-w-[140px] truncate px-3 py-2">{l.nickname ?? "–"}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px]">
                      <button className="hover:text-focus" title="Bu IP'nin kayıtları" onClick={() => void search({ ip: l.ip, room: "", nick: "", date: "" })}>
                        {l.ip}
                      </button>
                      {isLocalIp(l.ip) && <span className="ml-1 text-[10.5px] text-info">yerel</span>}
                      {l.port ? <span className="text-faint">:{l.port}</span> : null}
                      {l.ip !== "system" && (
                        <button className="ml-1.5 text-faint hover:text-danger" title="Bu IP'yi engelle" onClick={() => onBan({ ip: l.ip, nickname: l.nickname ?? undefined })}>
                          <Ban className="inline size-3" />
                        </button>
                      )}
                    </td>
                    <td className="max-w-[260px] px-3 py-2 text-[12px] text-muted">
                      <div className="truncate" title={[l.detail, l.userAgent].filter(Boolean).join("\n")}>
                        {l.detail ?? ""}
                        {l.sha256 && <span className="font-mono"> sha256:{l.sha256.slice(0, 12)}…</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </div>
  );
}

// ---------- Bakım modu ----------

const HOURS = [1, 2, 3, 4] as const;

const pad = (n: number) => String(n).padStart(2, "0");
/** <input type="datetime-local"> değeri (tarayıcının yerel saatiyle) */
const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const nextHour = () => {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d.getTime();
};
const fmtWhen = (ms: number) =>
  new Intl.DateTimeFormat("tr-TR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(ms);
const fmtClock = (ms: number) => new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(ms);
const sameLocalDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** Süre: "3 saat", "1 gün 4 saat", "45 dk" */
const fmtSpan = (ms: number) => {
  const mins = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  return [d && `${d} gün`, h && `${h} saat`, m && `${m} dk`].filter(Boolean).join(" ") || "0 dk";
};

/** "2 sa 15 dk", "4 dk 10 sn" */
const fmtLeft = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d} gün ${h} sa`;
  if (h) return `${h} sa ${m} dk`;
  if (m) return `${m} dk ${s % 60} sn`;
  return `${s} sn`;
};

function useTicker(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** Bakım planlıyken ya da sürerken panelin her sayfasında görünen şerit */
function MaintenanceStrip({ m, onOpen }: { m: MaintInfo; onOpen: () => void }) {
  const now = useTicker(true);
  const active = m.startsAt <= now;
  return (
    <button
      onClick={onOpen}
      className={cn(
        "flex w-full items-center justify-center gap-2 border-b px-4 py-2 text-[13px] transition",
        active ? "border-warn/25 bg-warn/10 text-warn hover:bg-warn/15" : "border-line-soft bg-panel-2 text-fg-2 hover:bg-panel-3",
      )}
    >
      <Wrench className="size-4 shrink-0" />
      <span className="truncate">
        {active ? (
          <>
            <b className="font-semibold">Site bakımda</b> · {fmtLeft(m.endsAt - now)} sonra kendiliğinden açılacak
          </>
        ) : (
          <>
            <b className="font-semibold">Bakım planlandı:</b> {fmtWhen(m.startsAt)}
          </>
        )}
      </span>
      <span className="shrink-0 underline underline-offset-2">Yönet</span>
    </button>
  );
}

function Maintenance({ call, notify, online, onChange }: { call: Call; notify: (t: Toast) => void; online: number; onChange: () => void }) {
  const [m, setM] = useState<MaintInfo | null | undefined>(undefined);
  const [when, setWhen] = useState<"now" | "later">("later");
  const [at, setAt] = useState(() => toLocalInput(nextHour()));
  /** 1–4 saat ya da "until" (seçilen tarih/saate kadar) */
  const [dur, setDur] = useState<number | "until">(1);
  const [untilAt, setUntilAt] = useState(() => toLocalInput(nextHour() + 24 * 3600_000));
  const [kickAll, setKickAll] = useState(false);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = useTicker(true);

  const load = useCallback(async () => {
    const r = await call<MaintInfo | null>("/api/admin/maintenance");
    if (r.ok) setM(r.data);
  }, [call]);
  useEffect(() => {
    void load();
  }, [load]);
  // Başlangıç ya da bitiş anı gelince durumu tazele
  useEffect(() => {
    if (!m) return;
    if ((m.phase === "scheduled" && m.startsAt <= now) || m.endsAt <= now) void load().then(onChange);
  }, [m, now, load, onChange]);

  const startsAt = when === "now" ? now : new Date(at).getTime();
  const endsAt = dur === "until" ? new Date(untilAt).getTime() : startsAt + dur * 3600_000;
  const startInvalid = when === "later" && (!Number.isFinite(startsAt) || startsAt < now - 60_000);
  const endInvalid =
    dur === "until" && (!Number.isFinite(endsAt) || endsAt < Math.max(startsAt, now) + 5 * 60_000 || endsAt > Math.max(startsAt, now) + 30 * 24 * 3600_000);
  const invalid = startInvalid || endInvalid;
  const invalidText = startInvalid
    ? "Başlangıç geçmiş bir zaman olamaz."
    : endInvalid
      ? Number.isFinite(endsAt) && endsAt > startsAt + 30 * 24 * 3600_000
        ? "Bakım en fazla 30 gün sürebilir."
        : "Bitiş, başlangıçtan en az 5 dakika sonra olmalı."
      : "";
  const endLabel = Number.isFinite(endsAt) ? (sameLocalDay(endsAt, startsAt) ? fmtClock(endsAt) : fmtWhen(endsAt)) : "";

  const start = async () => {
    setBusy(true);
    setError("");
    const r = await call<MaintInfo>("/api/admin/maintenance", {
      action: "start",
      startsAt: when === "now" ? "now" : startsAt,
      ...(dur === "until" ? { endsAt } : { hours: dur }),
      message: message.trim(),
      kickAll,
    });
    setBusy(false);
    setConfirm(false);
    if (!r.ok) return setError(r.error);
    setM(r.data);
    notify({ kind: "ok", text: r.data.phase === "active" ? "Site bakıma alındı." : `Bakım planlandı: ${fmtWhen(r.data.startsAt)}` });
    onChange();
  };
  const stop = async () => {
    setBusy(true);
    const r = await call("/api/admin/maintenance", { action: "stop" });
    setBusy(false);
    if (!r.ok) return notify({ kind: "err", text: r.error });
    const wasScheduled = !!m && m.startsAt > Date.now();
    setM(null);
    notify({ kind: "ok", text: wasScheduled ? "Planlanan bakım iptal edildi." : "Bakım bitti, site yeniden açık." });
    onChange();
  };

  if (m === undefined)
    return (
      <div className="grid place-items-center py-20">
        <RefreshCw className="size-5 animate-spin text-muted" />
      </div>
    );

  // --- Bakım sürüyor ya da planlı ---
  if (m) {
    const active = m.startsAt <= now;
    const total = m.endsAt - m.startsAt;
    const pct = active ? Math.min(100, ((now - m.startsAt) / total) * 100) : 0;
    return (
      <div className="space-y-5">
        <section className={cn("overflow-hidden rounded-2xl border", active ? "border-warn/35 bg-warn/[0.05]" : "border-info/30 bg-info/[0.04]")}>
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6">
            <span className={cn("grid size-14 shrink-0 place-items-center rounded-2xl", active ? "bg-warn/15 text-warn" : "bg-info/15 text-info")}>
              {active ? <Wrench className="size-6" /> : <Clock className="size-6" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-semibold uppercase tracking-wider text-muted">{active ? "Bakım sürüyor" : "Bakım planlandı"}</div>
              <h2 className="mt-1 text-xl font-bold tracking-tight">
                {active ? (
                  <>
                    Site yeni girişlere kapalı · <span className="tabular-nums text-warn">{fmtLeft(m.endsAt - now)}</span> kaldı
                  </>
                ) : (
                  <>
                    <span className="tabular-nums text-info">{fmtLeft(m.startsAt - now)}</span> sonra başlayacak
                  </>
                )}
              </h2>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
                {active
                  ? m.kickAll
                    ? "Odadakiler çıkarıldı. Ziyaretçiler bakım sayfasını görüyor; süre dolunca site kendiliğinden açılır."
                    : "Bakım başladığında odada olanların oturumu sürüyor; odadan ayrılan bakım bitene kadar geri giremez. Diğer herkes bakım sayfasını görüyor."
                  : "O zamana kadar site normal çalışır. Son bir saatte odadakiler üstte bir uyarı görür."}
              </p>
            </div>
          </div>
          {active && (
            <div className="h-1 bg-line-soft">
              <div className="h-full bg-warn transition-[width] duration-1000" style={{ width: `${pct}%` }} />
            </div>
          )}
          <dl className="grid border-t border-line-soft text-[13px] sm:grid-cols-3">
            <div className="border-b border-line-soft px-5 py-3 sm:border-b-0 sm:border-r sm:px-6">
              <dt className="text-muted">Başlangıç</dt>
              <dd className="mt-0.5 font-medium">{fmtTime(m.startsAt)}</dd>
            </div>
            <div className="border-b border-line-soft px-5 py-3 sm:border-b-0 sm:border-r sm:px-6">
              <dt className="text-muted">Bitiş ({fmtSpan(total)})</dt>
              <dd className="mt-0.5 font-medium">{fmtTime(m.endsAt)}</dd>
            </div>
            <div className="px-5 py-3 sm:px-6">
              <dt className="text-muted">Odadakiler</dt>
              <dd className="mt-0.5 font-medium">{m.kickAll ? "Başlangıçta çıkarılır" : "Oturumları sürer"}</dd>
            </div>
          </dl>
          {m.message && (
            <div className="border-t border-line-soft px-5 py-3 text-[13px] sm:px-6">
              <span className="text-muted">Ziyaretçiye mesaj: </span>
              <span className="break-words text-fg-2">{m.message}</span>
            </div>
          )}
        </section>

        <div className="flex flex-wrap gap-2">
          {active ? (
            <Button variant="primary" onClick={stop} loading={busy}>
              <CheckCircle2 className="size-4" /> Bakımı şimdi bitir, siteyi aç
            </Button>
          ) : (
            <Button variant="secondary" onClick={stop} loading={busy}>
              <Undo2 className="size-4" /> Planlanan bakımı iptal et
            </Button>
          )}
        </div>
      </div>
    );
  }

  // --- Bakım yok: planla ---
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <section className="rounded-2xl border border-line bg-panel p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-break/10 text-break">
            <CheckCircle2 className="size-5" />
          </span>
          <div>
            <div className="font-semibold">Site şu an açık</div>
            <div className="text-[13px] text-muted">{online ? `${online} kişi odalarda çevrimiçi` : "Şu an odalarda kimse yok"}</div>
          </div>
        </div>

        <div className="mt-6 space-y-5">
          <div>
            <Label>Ne zaman başlasın?</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {(["now", "later"] as const).map((w) => (
                <button
                  type="button"
                  key={w}
                  onClick={() => setWhen(w)}
                  aria-pressed={when === w}
                  className={cn("rounded-lg border px-2 py-2 text-[13px] transition", when === w ? "border-focus/50 bg-focus/10 text-focus" : "border-line text-fg-2 hover:bg-panel-3")}
                >
                  {w === "now" ? "Hemen" : "Tarih ve saat seç"}
                </button>
              ))}
            </div>
            {when === "later" && (
              <Input
                id="mt-at"
                type="datetime-local"
                value={at}
                min={toLocalInput(now)}
                onChange={(e) => setAt(e.target.value)}
                className="mt-2 [color-scheme:dark]"
              />
            )}
          </div>
          <div>
            <Label>Bakım süresi</Label>
            <div className="grid grid-cols-4 gap-1.5">
              {HOURS.map((h) => (
                <button
                  type="button"
                  key={h}
                  onClick={() => setDur(h)}
                  aria-pressed={dur === h}
                  className={cn("rounded-lg border px-1 py-2 text-[13px] transition", dur === h ? "border-focus/50 bg-focus/10 text-focus" : "border-line text-fg-2 hover:bg-panel-3")}
                >
                  {h} saat
                </button>
              ))}
              <button
                type="button"
                onClick={() => setDur("until")}
                aria-pressed={dur === "until"}
                className={cn(
                  "col-span-4 rounded-lg border px-2 py-2 text-[13px] transition",
                  dur === "until" ? "border-focus/50 bg-focus/10 text-focus" : "border-line text-fg-2 hover:bg-panel-3",
                )}
              >
                Belirli bir tarih ve saate kadar
              </button>
            </div>
            {dur === "until" && (
              <>
                <Input
                  id="mt-until"
                  type="datetime-local"
                  value={untilAt}
                  min={toLocalInput(Math.max(startsAt || now, now) + 5 * 60_000)}
                  onChange={(e) => setUntilAt(e.target.value)}
                  className="mt-2 [color-scheme:dark]"
                />
                {!invalid && <p className="mt-1.5 text-xs text-muted">Site {fmtSpan(endsAt - Math.max(startsAt, now))} kapalı kalacak ve seçtiğin dakikada kendiliğinden açılacak.</p>}
              </>
            )}
            {dur !== "until" && <p className="mt-1.5 text-xs text-muted">Süre dolunca site kendiliğinden açılır. İstersen daha erken de bitirebilirsin.</p>}
          </div>
          <div>
            <Label htmlFor="mt-msg">Ziyaretçiye mesaj (isteğe bağlı)</Label>
            <textarea
              id="mt-msg"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={400}
              rows={3}
              placeholder="Odakoda'yı daha iyi hale getirmek için kısa bir bakım yapıyoruz."
              className="w-full resize-none rounded-xl border border-line bg-ink/60 px-3.5 py-2.5 text-[15px] text-fg outline-hidden transition placeholder:text-faint focus:border-focus/60 focus:ring-4 focus:ring-focus/10"
            />
          </div>
          <Checkbox id="mt-kick" checked={kickAll} onChange={setKickAll}>
            <span className="font-medium text-fg">Odadakileri de hemen çıkar</span>
            <span className="block text-[12.5px] text-muted">Yalnızca acil durumlar için. İşaretlemezsen odada olanlar oturumlarını bitirebilir.</span>
          </Checkbox>

          {!invalid && (
            <div className="rounded-xl border border-line-soft bg-panel-2 px-4 py-3 text-[13.5px]">
              <span className="text-muted">Plan: </span>
              <b className="font-semibold">{when === "now" ? "Şimdi" : fmtWhen(startsAt)}</b>
              <span className="text-muted"> → </span>
              <b className="font-semibold">{endLabel}</b>
              <span className="text-muted"> ({fmtSpan(endsAt - Math.max(startsAt, now))})</span>
            </div>
          )}
          <ErrorNote>{invalid ? invalidText : error}</ErrorNote>
          <Button variant="danger" disabled={invalid} onClick={() => setConfirm(true)}>
            <Wrench className="size-4" /> {when === "now" ? "Siteyi şimdi bakıma al" : "Bakımı planla"}
          </Button>
        </div>
      </section>

      <aside className="space-y-3 rounded-2xl border border-line-soft bg-panel/50 p-5 text-[13px] leading-relaxed text-fg-2">
        <div className="font-semibold text-fg">Bakımda ne olur?</div>
        <ul className="space-y-2.5">
          <li className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-focus" />Yeni gelen herkes bakım sayfasını görür; oda kurulamaz, odalara katılınamaz.</li>
          <li className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-focus" />O an odada olanların oturumu sürer. Odadan ayrılan, bakım bitene kadar geri giremez.</li>
          <li className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-focus" />Odalar en fazla 30 dakika sürdüğü için en geç yarım saat içinde site tamamen boşalır.</li>
          <li className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-focus" />Süre dolunca site kendiliğinden açılır; bakım sayfası da kendini yeniler.</li>
          <li className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-focus" />Bu panel her zaman açık kalır. Sunucu yeniden başlasa da bakım sürer.</li>
        </ul>
      </aside>

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={when === "now" ? "Site şimdi bakıma alınsın mı?" : "Bakım planlansın mı?"}
        description={`${when === "now" ? "Şimdi" : fmtWhen(startsAt)} başlayacak, ${sameLocalDay(endsAt, startsAt) ? `saat ${endLabel}` : endLabel}'de kendiliğinden bitecek (${fmtSpan(endsAt - Math.max(startsAt, now))}). ${
          kickAll ? (online ? `Odalardaki ${online} kişi o an çıkarılacak.` : "Odadakiler o an çıkarılacak.") : "Odada olanlar oturumlarını bitirebilecek."
        }`}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Vazgeç
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void start()}>
            <Wrench className="size-4" /> {when === "now" ? "Bakıma al" : "Planla"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
