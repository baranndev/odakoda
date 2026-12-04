"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Clock, Coffee, Flag, Globe, Pause, Plus, Users, Zap } from "lucide-react";
import { Button, ErrorNote, Modal, buttonClass, cn } from "../ui";
import { CreatePublicLink, PublicClosedNotice } from "./PublicClosed";
import { api } from "@/lib/client/session";
import { LIMITS, ROOM_CATEGORIES, categoryLabel, type PublicRoom, type PublicRoomList, type PublicRoomsStatus, type RoomCategory } from "@/lib/shared/types";

/** Açık odalar listesini 15 sn'de bir yeniler; sekme arka plandayken durur. */
export function usePublicRooms() {
  const [data, setData] = useState<{ rooms: PublicRoom[]; offset: number; status: PublicRoomsStatus } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const r = await api<PublicRoomList>("/api/rooms/public");
    if (r.ok) {
      setData({ rooms: r.data.rooms, offset: r.data.serverNow - Date.now(), status: r.data.status });
      setFailed(false);
    } else setFailed(true);
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 15000);
    const onVis = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load]);

  return { rooms: data?.rooms ?? null, offset: data?.offset ?? 0, status: data?.status ?? null, failed, reload: load };
}

function useClock(offset: number) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    const t = setInterval(() => setNow(Date.now() + offset), 30000);
    return () => clearInterval(t);
  }, [offset]);
  return now;
}

function PhaseBadge({ room }: { room: PublicRoom }) {
  if (!room.running)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-panel-3 px-2 py-0.5 text-[11.5px] font-medium text-muted">
        <Pause className="size-3" /> Sayaç durdu
      </span>
    );
  return room.phase === "focus" ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-focus/12 px-2 py-0.5 text-[11.5px] font-semibold text-focus">
      <Zap className="size-3" /> Odakta
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-break/12 px-2 py-0.5 text-[11.5px] font-semibold text-break">
      <Coffee className="size-3" /> Molada
    </span>
  );
}

export function PublicRoomCard({ room, now, onReport }: { room: PublicRoom; now: number; onReport: (r: PublicRoom) => void }) {
  const full = room.online >= room.maxMembers;
  const left = Math.max(0, Math.round((room.expiresAt - now) / 60000));
  return (
    <div
      className={cn(
        "edge-light group relative flex flex-col rounded-2xl bg-panel/85 p-4 transition-colors hover:bg-panel",
        full && "opacity-60",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-[11.5px] font-semibold text-fg-2">
          {categoryLabel(room.category)}
        </span>
        <PhaseBadge room={room} />
        <button
          type="button"
          onClick={() => onReport(room)}
          className="ml-auto grid size-7 place-items-center rounded-lg text-faint opacity-70 transition hover:bg-panel-3 hover:text-danger hover:opacity-100"
          aria-label={`“${room.name}” odasını bildir`}
          title="Odayı bildir"
        >
          <Flag className="size-3.5" />
        </button>
      </div>
      <h3 className="mt-3 line-clamp-2 text-[16px] font-semibold leading-snug tracking-tight">{room.name}</h3>
      <div className="mt-auto flex items-center gap-3 pt-4 text-[12.5px] text-fg-2">
        <span className="inline-flex items-center gap-1.5">
          <Users className="size-3.5 text-info" />
          <span className="tabular-nums">
            <span className="font-semibold text-fg">{room.online}</span>/{room.maxMembers}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-muted">
          <Clock className="size-3.5" /> {left} dk kaldı
        </span>
        {full ? (
          <span className="ml-auto rounded-lg bg-panel-3 px-3 py-1.5 text-[12.5px] font-medium text-muted">Dolu</span>
        ) : (
          <Link
            href={`/oda/${room.id}`}
            className="ml-auto inline-flex items-center gap-1 rounded-lg bg-focus/12 px-3 py-1.5 text-[12.5px] font-semibold text-focus transition hover:bg-focus/20"
          >
            Katıl <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
    </div>
  );
}

export function ReportRoomDialog({ room, onClose }: { room: PublicRoom | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (room) {
      setReason("");
      setError("");
      setDone(false);
    }
  }, [room]);

  async function send() {
    if (!room) return;
    setBusy(true);
    setError("");
    const r = await api(`/api/rooms/${room.id}/report`, { method: "POST", json: { reason } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone(true);
  }

  return (
    <Modal open={!!room} onClose={onClose} title="Odayı bildir" description={room ? `“${room.name}”` : undefined}>
      {done ? (
        <div className="space-y-4">
          <p className="text-[14px] leading-relaxed text-fg-2">Teşekkürler. Bildirimin yönetime iletildi ve incelenecek.</p>
          <Button variant="primary" className="w-full" onClick={onClose}>
            Tamam
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[13.5px] leading-relaxed text-fg-2">
            Oda adı uygunsuzsa ya da odada kurallara aykırı bir şey olduğunu düşünüyorsan bize bildir.
          </p>
          <textarea
            data-autofocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={LIMITS.reportReason}
            rows={3}
            placeholder="Neden bildiriyorsun? (isteğe bağlı)"
            className="w-full resize-none rounded-xl border border-line bg-ink/60 px-3.5 py-2.5 text-[14px] text-fg outline-hidden placeholder:text-faint focus:border-focus/60"
          />
          <ErrorNote>{error}</ErrorNote>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button variant="danger" loading={busy} onClick={send}>
              <Flag className="size-4" /> Bildir
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function EmptyRooms({ category, status }: { category?: RoomCategory | null; status: PublicRoomsStatus | null }) {
  const closed = status?.open === false;
  const href = `/olustur?acik=1${category ? `&kategori=${category}` : ""}`;
  return (
    <div className="edge-light rounded-3xl bg-panel/70 px-6 py-12 text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-line bg-panel-2">
        <Globe className="size-6 text-focus" />
      </span>
      <p className="mt-5 text-[18px] font-semibold">
        {category ? `Şu an açık ${categoryLabel(category)} odası yok` : "Şu an açık oda yok"}
      </p>
      <p className="mx-auto mt-1.5 max-w-sm text-[14px] leading-relaxed text-muted">
        {closed
          ? "Yeni açık oda kurulumu şu an kapalı. Özel oda kurup linkini arkadaşlarınla paylaşabilirsin."
          : "İlk odayı sen kur; listede görünür, aynı sınava hazırlananlar yanına gelir."}
      </p>
      <div className="mt-6 flex justify-center">
        <CreatePublicLink
          status={status}
          href={href}
          className={buttonClass("primary")}
          lockedClassName="bg-none bg-panel-2 text-muted shadow-none border border-dashed border-line hover:brightness-100"
        >
          <Plus className="size-4" /> Açık oda kur
        </CreatePublicLink>
      </div>
    </div>
  );
}

function Skeleton({ n }: { n: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="h-[136px] animate-pulse rounded-2xl border border-line-soft bg-panel/60" />
      ))}
    </div>
  );
}

/** Ana sayfadaki "Şu an çalışanlar" bölümü */
export function PublicRoomsSection() {
  const { rooms, offset, status, failed } = usePublicRooms();
  const now = useClock(offset);
  const [report, setReport] = useState<PublicRoom | null>(null);
  const people = rooms?.reduce((a, r) => a + r.online, 0) ?? 0;
  if (failed && !rooms) return null;

  return (
    <section id="acik-odalar" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-24 sm:px-6">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <p className="inline-flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.16em] text-focus">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-break opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-break" />
            </span>
            Şu an çalışanlar
          </p>
          <h2 className="mt-3 text-[28px] font-bold leading-[1.1] tracking-[-0.02em] sm:text-[36px]">
            Açık odalara katıl, <span className="font-display font-normal italic text-gradient">yalnız çalışma.</span>
          </h2>
          <p className="mt-2 text-[15px] text-fg-2">
            {rooms && rooms.length
              ? `${rooms.length} açık odada ${people} kişi şu an çalışıyor.`
              : "Herkese açık odalar burada görünür. Aynı sınava hazırlananlarla birlikte çalış."}
          </p>
        </div>
        <Link
          href="/odalar"
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-line bg-panel/70 px-4 py-2 text-[14px] text-fg-2 transition hover:text-fg"
        >
          Tümünü gör <ArrowRight className="size-4" />
        </Link>
      </div>
      <div className="mt-8">
        {!rooms ? (
          <Skeleton n={3} />
        ) : rooms.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.slice(0, 6).map((r) => (
              <PublicRoomCard key={r.id} room={r} now={now} onReport={setReport} />
            ))}
          </div>
        ) : (
          <EmptyRooms status={status} />
        )}
      </div>
      <ReportRoomDialog room={report} onClose={() => setReport(null)} />
    </section>
  );
}

/** /odalar sayfasının listesi: kategori filtresiyle */
export function PublicRoomsBrowser() {
  const { rooms, offset, status, failed, reload } = usePublicRooms();
  const now = useClock(offset);
  const [cat, setCat] = useState<RoomCategory | null>(null);
  const [report, setReport] = useState<PublicRoom | null>(null);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rooms ?? []) m.set(r.category, (m.get(r.category) ?? 0) + 1);
    return m;
  }, [rooms]);
  const shown = (rooms ?? []).filter((r) => !cat || r.category === cat);

  const chip = (on: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] transition",
      on ? "border-focus/50 bg-focus/10 text-focus" : "border-line-soft bg-panel/60 text-fg-2 hover:border-line hover:text-fg",
    );

  return (
    <div>
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Kategori">
        <button type="button" role="tab" aria-selected={!cat} className={chip(!cat)} onClick={() => setCat(null)}>
          Tümü <span className="font-mono text-[11.5px] opacity-70">{rooms?.length ?? 0}</span>
        </button>
        {ROOM_CATEGORIES.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={chip(cat === c.id)} onClick={() => setCat(c.id)}>
            {c.label}
            {counts.get(c.id) ? <span className="font-mono text-[11.5px] opacity-70">{counts.get(c.id)}</span> : null}
          </button>
        ))}
      </div>
      {status?.open === false && !!rooms?.length && (
        <PublicClosedNotice message={`Yeni açık oda kurulamıyor ama aşağıdaki odalara katılabilirsin. ${status.message}`} className="mt-5" />
      )}
      <div className="mt-6">
        {failed && !rooms ? (
          <div className="rounded-2xl border border-line bg-panel/70 p-6 text-center text-[14px] text-fg-2">
            Liste yüklenemedi.{" "}
            <button type="button" className="font-medium text-focus hover:underline" onClick={() => void reload()}>
              Tekrar dene
            </button>
          </div>
        ) : !rooms ? (
          <Skeleton n={6} />
        ) : shown.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((r) => (
              <PublicRoomCard key={r.id} room={r} now={now} onReport={setReport} />
            ))}
          </div>
        ) : (
          <EmptyRooms category={cat} status={status} />
        )}
      </div>
      <p className="mt-6 text-center text-[12.5px] text-muted">
        Liste kendiliğinden yenilenir. Kilitli odalar ve süresi bitmek üzere olanlar görünmez.
      </p>
      <ReportRoomDialog room={report} onClose={() => setReport(null)} />
    </div>
  );
}
