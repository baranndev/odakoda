"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Lock, RefreshCw } from "lucide-react";

import { cn } from "@/components/ui";
import { STAT_RANGES, type UsageStats } from "@/lib/shared/types";
import type { ApiResult } from "@/lib/client/session";

type Call = <T>(url: string, json?: unknown) => Promise<ApiResult<T>>;

const DOW = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const nf = new Intl.NumberFormat("tr-TR");
const dayLabel = (d: string, long = false) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("tr-TR", long ? { day: "numeric", month: "long", weekday: "long" } : { day: "numeric", month: "short" });

/** Kullanım istatistikleri: yalnızca günlük toplam sayılar (kişisel veri yok). */
export function UsageStatsTab({ call }: { call: Call }) {
  const [days, setDays] = useState<(typeof STAT_RANGES)[number]>(30);
  const [data, setData] = useState<UsageStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [table, setTable] = useState(false);

  const load = async (d = days) => {
    setLoading(true);
    const r = await call<UsageStats>(`/api/admin/stats/usage?days=${d}`);
    setLoading(false);
    if (r.ok) setData(r.data);
  };
  useEffect(() => {
    void load(days);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  const sums = useMemo(() => {
    if (!data) return null;
    const rooms = data.days.reduce((a, d) => a + d.rooms, 0);
    const joins = data.days.reduce((a, d) => a + d.joins, 0);
    return { rooms, joins, perRoom: rooms ? joins / rooms : 0 };
  }, [data]);

  return (
    <div className="space-y-5">
      {/* Filtreler tek satırda, grafiklerin üstünde */}
      <div className="flex flex-wrap items-center gap-2">
        {STAT_RANGES.map((d) => (
          <button
            key={d}
            onClick={() => setDays(d)}
            aria-pressed={days === d}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-[13px] font-medium transition",
              days === d ? "border-focus/40 bg-focus/10 text-focus" : "border-line text-muted hover:text-fg",
            )}
          >
            Son {d} gün
          </button>
        ))}
        <button
          onClick={() => void load()}
          className="grid size-8 place-items-center rounded-lg border border-line text-muted transition hover:text-fg"
          aria-label="Yenile"
          title="Yenile"
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        </button>
        <span className="ml-auto flex items-center gap-1.5 text-[12px] text-faint">
          <Lock className="size-3" /> Yalnızca toplam sayılar; kişiyle ilişkilendirilemez.
        </span>
      </div>

      {!data || !sums ? (
        <div className="h-72 animate-pulse rounded-2xl border border-line bg-panel" />
      ) : (
        <>
          <section className="grid grid-cols-3 gap-3">
            <Tile label="Kurulan oda" value={nf.format(sums.rooms)} />
            <Tile label="Odaya katılım" value={nf.format(sums.joins)} />
            <Tile label="Oda başına katılım" value={sums.perRoom.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Günlük kurulan oda">
              <Bars days={data.days.map((d) => ({ day: d.day, n: d.rooms }))} unit="oda" />
            </Card>
            <Card title="Günlük odaya katılım">
              <Bars days={data.days.map((d) => ({ day: d.day, n: d.joins }))} unit="katılım" />
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_1.35fr]">
            <Card title="Araç kullanımı" hint="Seçili dönemde kaç kez kullanıldı">
              <Ranking items={data.totals.filter((t) => t.metric !== "room_create" && t.metric !== "room_join")} />
            </Card>
            <Card title="Yoğun saatler" hint="Odaya katılımların gün ve saate dağılımı (Türkiye saati)">
              <Heatmap heat={data.heat} />
            </Card>
          </div>

          <div>
            <button onClick={() => setTable((t) => !t)} className="text-[13px] text-muted underline-offset-4 hover:text-fg hover:underline">
              {table ? "Tabloyu gizle" : "Günlük sayıları tablo olarak göster"}
            </button>
            {table && (
              <div className="mt-3 overflow-hidden rounded-2xl border border-line">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-panel-2 text-[12px] text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Gün</th>
                      <th className="px-4 py-2 text-right font-medium">Kurulan oda</th>
                      <th className="px-4 py-2 text-right font-medium">Katılım</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft bg-panel tabular-nums">
                    {[...data.days].reverse().map((d) => (
                      <tr key={d.day}>
                        <td className="px-4 py-1.5 text-fg-2">{dayLabel(d.day, true)}</td>
                        <td className="px-4 py-1.5 text-right">{d.rooms}</td>
                        <td className="px-4 py-1.5 text-right">{d.joins}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <div className="text-[12.5px] text-muted">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight">{value}</div>
    </div>
  );
}

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel p-4">
      <h3 className="text-[14px] font-semibold">{title}</h3>
      {hint && <p className="text-[12px] text-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Üst sınırı okunaklı bir sayıya yuvarlar (1, 2, 5, 10, 20, 50 …) */
function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/** Tek seri sütun grafik: ince sütunlar, 2px boşluk, üstte 4px yuvarlak; üzerine gelince gün ve değer. */
function Bars({ days, unit }: { days: { day: string; n: number }[]; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  // Grafik kartın gerçek genişliğinde çizilir: yazılar ölçeklenip küçülmesin
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(480);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 170;
  const padL = 28;
  const padB = 20;
  const max = niceMax(Math.max(...days.map((d) => d.n), 0));
  const step = (W - padL) / days.length;
  const bw = Math.max(2, step - 2);
  const padT = 8;
  const y = (n: number) => padT + (H - padB - padT) * (1 - n / max);
  const ticks = [0, max / 2, max];
  // Gün etiketleri çakışmasın: ~56 px'de bir etiket
  const labelEvery = Math.max(1, Math.ceil(56 / step));
  const h = hover != null ? days[hover] : null;

  return (
    <div ref={box} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" aria-label={`Günlük ${unit} sayısı, en yüksek ${Math.max(...days.map((d) => d.n))}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="var(--color-line-soft)" strokeWidth={1} />
            <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" className="fill-[var(--color-muted)] text-[11px] tabular-nums">
              {t}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = padL + i * step + 1;
          const top = y(d.n);
          const hgt = H - padB - top;
          const r = Math.min(4, bw / 2, hgt);
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* Görünmez geniş alan: üzerine gelmek kolay olsun */}
              <rect x={padL + i * step} y={0} width={step} height={H - padB} fill="transparent" />
              {d.n > 0 && (
                <path
                  d={`M${x},${H - padB} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${H - padB} Z`}
                  fill="var(--color-focus)"
                  opacity={hover == null || hover === i ? 1 : 0.45}
                />
              )}
              {i % labelEvery === 0 && (
                <text x={x + bw / 2} y={H - 5} textAnchor="middle" className="fill-[var(--color-muted)] text-[11px]">
                  {dayLabel(d.day)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {h && hover != null && (
        <div
          className="pointer-events-none absolute -top-1 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-line bg-panel-3 px-2.5 py-1.5 text-[12px] shadow-lg"
          style={{ left: `${((padL + (hover + 0.5) * step) / W) * 100}%` }}
        >
          <div className="text-muted">{dayLabel(h.day, true)}</div>
          <div className="font-semibold tabular-nums text-fg">
            {nf.format(h.n)} {unit}
          </div>
        </div>
      )}
    </div>
  );
}

/** Sıralı yatay çubuklar: etiket solda, değer sağda (metin rengi), çubuk tek renk. */
function Ranking({ items }: { items: { metric: string; label: string; n: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.n));
  const used = items.filter((i) => i.n > 0);
  if (!used.length)
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted">
        <BarChart3 className="size-4" /> Bu dönemde araç kullanımı yok.
      </p>
    );
  return (
    <ul className="space-y-2">
      {used.map((i) => (
        <li key={i.metric} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-2 text-[12.5px]" title={`${i.label}: ${nf.format(i.n)}`}>
          <span className="truncate text-fg-2">{i.label}</span>
          <span className="h-2.5 overflow-hidden rounded-r bg-panel-2">
            <span className="block h-full rounded-r bg-focus" style={{ width: `${(i.n / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-fg">{nf.format(i.n)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Gün × saat ısı haritası: tek renk, açıktan koyuya; boş hücreler zemin rengi. */
function Heatmap({ heat }: { heat: number[][] }) {
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const max = Math.max(1, ...heat.flat());
  // 5 basamaklı sıralı ölçek (aynı renk, artan yoğunluk)
  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
  const OPACITY = [0, 0.22, 0.45, 0.7, 1];
  const total = heat.flat().reduce((a, b) => a + b, 0);
  if (!total) return <p className="py-6 text-sm text-muted">Bu dönemde katılım yok.</p>;
  const cur = hover ? heat[hover.d][hover.h] : null;

  return (
    <div>
      <div className="grid grid-cols-[2rem_repeat(24,minmax(0,1fr))] gap-[2px]" onMouseLeave={() => setHover(null)}>
        {heat.map((row, d) => (
          <div key={d} className="contents">
            <span className="pr-1 text-right text-[10.5px] leading-[14px] text-faint">{DOW[d]}</span>
            {row.map((n, h) => (
              <span
                key={h}
                onMouseEnter={() => setHover({ d, h })}
                className={cn("h-[14px] rounded-[3px]", hover?.d === d && hover?.h === h && "ring-1 ring-fg")}
                style={{ background: n ? `color-mix(in oklab, var(--color-focus) ${OPACITY[level(n)] * 100}%, var(--color-panel-2))` : "var(--color-panel-2)" }}
                aria-label={`${DOW[d]} ${h}:00, ${n} katılım`}
              />
            ))}
          </div>
        ))}
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="text-center text-[9.5px] text-faint">
            {h % 3 === 0 ? h : ""}
          </span>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-3 text-[11.5px] text-muted">
        <span className="min-h-[18px] tabular-nums text-fg-2">
          {hover && cur != null ? `${DOW[hover.d]} ${String(hover.h).padStart(2, "0")}:00–${String(hover.h + 1).padStart(2, "0")}:00 · ${cur} katılım` : "Bir hücrenin üzerine gel"}
        </span>
        <span className="ml-auto flex items-center gap-1">
          az
          {OPACITY.map((o, i) => (
            <span
              key={i}
              className="size-3 rounded-[3px]"
              style={{ background: o ? `color-mix(in oklab, var(--color-focus) ${o * 100}%, var(--color-panel-2))` : "var(--color-panel-2)" }}
            />
          ))}
          çok
        </span>
      </div>
    </div>
  );
}
