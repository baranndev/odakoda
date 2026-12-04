"use client";

import { useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Cpu, Database, HardDrive, MemoryStick, Network, Radio, RefreshCw, type LucideIcon } from "lucide-react";

import { cn } from "@/components/ui";
import type { ServerHealth } from "@/lib/shared/types";
import type { ApiResult } from "@/lib/client/session";

type Call = <T>(url: string, json?: unknown) => Promise<ApiResult<T>>;

const GB = 1024 ** 3;
const fmtBytes = (b: number) => {
  if (b >= 1e12) return `${(b / 1e12).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} TB`;
  if (b >= GB) return `${(b / GB).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} GB`;
  if (b >= 1024 ** 2) return `${Math.round(b / 1024 ** 2)} MB`;
  return `${Math.round(b / 1024)} KB`;
};
const fmtUptime = (s: number) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} gün ${h} sa` : h ? `${h} sa ${m} dk` : `${m} dk`;
};

type Level = "ok" | "warn" | "crit";
const levelOf = (pct: number, warn: number, crit: number): Level => (pct >= crit ? "crit" : pct >= warn ? "warn" : "ok");
const LEVEL = {
  ok: { bar: "bg-break", text: "text-break", label: "İyi", icon: CheckCircle2 },
  warn: { bar: "bg-warn", text: "text-warn", label: "Dikkat", icon: AlertTriangle },
  crit: { bar: "bg-danger", text: "text-[#ff8a9c]", label: "Kritik", icon: AlertTriangle },
} as const;

/** Sunucu sağlığı: 10 saniyede bir yenilenir. Kişisel veri yok. */
export function ServerHealthTab({ call }: { call: Call }) {
  const [h, setH] = useState<ServerHealth | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    const r = await call<ServerHealth>("/api/admin/health");
    setLoading(false);
    if (r.ok) {
      setH(r.data);
      setErr("");
    } else setErr(r.error);
  };
  useEffect(() => {
    void load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!h)
    return err ? <p className="text-sm text-[#ff8a9c]">{err}</p> : <div className="h-72 animate-pulse rounded-2xl border border-line bg-panel" />;

  const memUsed = h.host.memTotal - h.host.memFree;
  const memPct = (memUsed / h.host.memTotal) * 100;
  const diskPct = h.disk ? ((h.disk.total - h.disk.free) / h.disk.total) * 100 : null;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        <span>{h.host.platform}</span>
        <span>·</span>
        <span>Node {h.app.node.replace(/^v/, "")}</span>
        <span className="ml-auto">Her 10 saniyede yenilenir</span>
        <button onClick={() => void load()} className="grid size-8 place-items-center rounded-lg border border-line transition hover:text-fg" aria-label="Yenile">
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        </button>
      </div>

      <Traffic t={h.traffic} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Meter
          icon={Cpu}
          title="İşlemci"
          pct={h.host.cpuPct}
          level={h.host.cpuPct == null ? "ok" : levelOf(h.host.cpuPct, 70, 90)}
          main={h.host.cpuPct == null ? "ölçülüyor…" : `%${h.host.cpuPct.toLocaleString("tr-TR")}`}
          sub={`${h.host.cpus} çekirdek${h.host.load ? ` · yük ${h.host.load.map((x) => x.toLocaleString("tr-TR")).join(" / ")}` : ""}`}
        />
        <Meter
          icon={MemoryStick}
          title="Bellek (sunucu)"
          pct={memPct}
          level={levelOf(memPct, 80, 92)}
          main={`${fmtBytes(memUsed)} / ${fmtBytes(h.host.memTotal)}`}
          sub={`Uygulama ${fmtBytes(h.app.rss)} kullanıyor`}
        />
        {h.disk && diskPct != null ? (
          <Meter
            icon={HardDrive}
            title="Disk"
            pct={diskPct}
            level={levelOf(diskPct, 80, 92)}
            main={`${fmtBytes(h.disk.free)} boş`}
            sub={`Toplam ${fmtBytes(h.disk.total)} · yüklenen dosyalar ${fmtBytes(h.disk.storageBytes)}`}
          />
        ) : (
          <Info icon={HardDrive} title="Disk" main="okunamadı" />
        )}
        <Info
          icon={Database}
          title="Veritabanı"
          main={h.db.pingMs == null ? "yanıt yok" : `${h.db.pingMs.toLocaleString("tr-TR")} ms`}
          sub={h.db.sizeBytes != null ? `Boyut ${fmtBytes(h.db.sizeBytes)}` : undefined}
          level={h.db.pingMs == null ? "crit" : h.db.pingMs > 50 ? "warn" : "ok"}
        />
        <Info
          icon={Radio}
          title="Canlı bağlantı"
          main={`${h.live.sockets} bağlantı`}
          sub={`${h.live.rooms} açık oda · ${h.live.online} çevrimiçi · ${h.live.voice} seste`}
        />
        <Info icon={Activity} title="Çalışma süresi" main={fmtUptime(h.app.uptimeSec)} sub={`Sunucu ${fmtUptime(h.host.uptimeSec)} açık`} />
      </div>
    </div>
  );
}

function Traffic({ t }: { t: ServerHealth["traffic"] }) {
  if (!t.available)
    return (
      <section className="flex items-center gap-3 rounded-2xl border border-dashed border-line bg-panel p-4">
        <Network className="size-5 shrink-0 text-faint" />
        <div>
          <div className="text-[14px] font-semibold">Aylık trafik</div>
          <p className="text-[13px] text-muted">{t.reason}</p>
        </div>
      </section>
    );
  const tb = t.txBytes / 1e12;
  const level: Level = tb >= t.critTb ? "crit" : tb >= t.warnTb ? "warn" : "ok";
  const L = LEVEL[level];
  const pct = Math.min(100, (tb / t.quotaTb) * 100);
  return (
    <section className={cn("rounded-2xl border bg-panel p-4", level === "ok" ? "border-line" : level === "warn" ? "border-warn/40" : "border-danger/40")}>
      <div className="flex flex-wrap items-center gap-2">
        <Network className="size-4 text-muted" />
        <span className="text-[14px] font-semibold">Aylık giden trafik</span>
        <span className="text-[12.5px] text-muted">({t.month})</span>
        <span className={cn("ml-auto inline-flex items-center gap-1 text-[12.5px] font-medium", L.text)}>
          <L.icon className="size-3.5" /> {L.label}
        </span>
      </div>
      <div className="mt-2 text-2xl font-bold tabular-nums tracking-tight">
        {fmtBytes(t.txBytes)} <span className="text-[14px] font-medium text-muted">/ {t.quotaTb} TB</span>
      </div>
      <div className="relative mt-3 h-2.5 rounded-full bg-panel-2">
        <div className={cn("h-full rounded-full transition-all", L.bar)} style={{ width: `${pct}%` }} />
        {[t.warnTb, t.critTb].map((x) => (
          <span key={x} className="absolute -top-1 h-[18px] w-px bg-fg-2/60" style={{ left: `${(x / t.quotaTb) * 100}%` }} title={`${x} TB`} />
        ))}
      </div>
      <p className="mt-2 text-[12.5px] text-muted">
        {t.warnTb} TB'ta uyarı, {t.critTb} TB'ta kritik uyarı. Gelen trafik: {fmtBytes(t.rxBytes)} (çoğu barındırma firması yalnızca gideni sayar).
      </p>
    </section>
  );
}

function Meter({ icon: Icon, title, pct, level, main, sub }: { icon: LucideIcon; title: string; pct: number | null; level: Level; main: string; sub?: string }) {
  const L = LEVEL[level];
  return (
    <section className="rounded-2xl border border-line bg-panel p-4">
      <div className="flex items-center gap-2 text-[13px] text-muted">
        <Icon className="size-4" /> {title}
        <span className={cn("ml-auto inline-flex items-center gap-1 text-[12px] font-medium", L.text)}>
          <L.icon className="size-3" /> {L.label}
        </span>
      </div>
      <div className="mt-1.5 text-[17px] font-semibold tabular-nums">{main}</div>
      <div className="mt-2 h-1.5 rounded-full bg-panel-2">
        <div className={cn("h-full rounded-full transition-all", L.bar)} style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
      </div>
      {sub && <p className="mt-2 text-[12px] text-muted">{sub}</p>}
    </section>
  );
}

function Info({ icon: Icon, title, main, sub, level }: { icon: LucideIcon; title: string; main: string; sub?: string; level?: Level }) {
  const L = level ? LEVEL[level] : null;
  return (
    <section className="rounded-2xl border border-line bg-panel p-4">
      <div className="flex items-center gap-2 text-[13px] text-muted">
        <Icon className="size-4" /> {title}
        {L && (
          <span className={cn("ml-auto inline-flex items-center gap-1 text-[12px] font-medium", L.text)}>
            <L.icon className="size-3" /> {L.label}
          </span>
        )}
      </div>
      <div className="mt-1.5 text-[17px] font-semibold tabular-nums">{main}</div>
      {sub && <p className="mt-2 text-[12px] text-muted">{sub}</p>}
    </section>
  );
}
