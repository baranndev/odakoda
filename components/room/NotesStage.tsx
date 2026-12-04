"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, FileDown, ImagePlus, Link2, Loader2, Pencil, PenLine, Shapes, Trash2, Type } from "lucide-react";
import { Button, cn } from "../ui";
import { DrawingPad } from "./NoteDrawing";
import { ShareDialog } from "./NotesShare";
import {
  CONTENT_W,
  COVER_MIN_H,
  Cover,
  FOOTER_H,
  Footer,
  GAP,
  PAD_X,
  PAGE_H,
  PAGE_W,
  PieceView,
  SmallHeader,
  TOP,
  blockPieces,
  contentTop,
  makeMeta,
  paginate,
  type Piece,
} from "./notesLayout";
import { NOTE_LIMITS, canModerate, type Attachment, type Member, type NoteBlock, type NoteDrawing } from "@/lib/shared/types";

type Call = <T = unknown>(event: string, payload?: unknown) => Promise<{ ok: true; data?: T } | { ok: false; error: string }>;
type Subscribe = (event: string, fn: (...args: any[]) => void) => () => void;
type Confirm = (opts: { title: string; text: string; label: string; run: () => void }) => void;

interface Props {
  roomId: string;
  roomName: string;
  token: string;
  me: Member;
  call: Call;
  emit: (event: string, payload: unknown) => void;
  subscribe: Subscribe;
  connected: boolean;
  snapshotAt?: number;
  uploadMaxMb: number;
  toast: (text: string, tone?: "error" | "ok") => void;
  confirm: Confirm;
}

/** Başkası bir bölümü düzenliyorsa: o bölüm kilitli görünür (son sinyalden 8 sn sonra kilit düşer) */
type Editing = Record<string, { memberId: string; nickname: string; at: number }>;

/** Sayfaya yerleşen öğe: basılan bir parça, düzenlenen bölüm ya da boş bölüm yer tutucusu */
type Item = { key: string; blockId: string; block: NoteBlock; first: boolean } & (
  | { mode: "piece"; piece: Piece }
  | { mode: "edit" }
  | { mode: "empty" }
);

const PAGE_SPACING = 28; // ekranda sayfalar arası boşluk
const ZOOMS = [0.75, 1, 1.25];

const sortBlocks = (b: NoteBlock[]) => [...b].sort((x, y) => x.position - y.position);
const pageTop = (i: number) => i * (PAGE_H + PAGE_SPACING);

async function uploadImage(roomId: string, token: string, file: File, maxMb: number): Promise<Attachment> {
  // Büyük fotoğrafları tarayıcıda küçült (en uzun kenar 2000 px): hem hızlı yüklenir hem PDF küçük kalır
  let blob: Blob = file;
  if (file.type !== "image/gif") {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error("Görsel işlenemedi."))), "image/jpeg", 0.88));
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (blob.size > maxMb * 1024 * 1024) throw new Error(`Resim en fazla ${maxMb} MB olabilir.`);
  const fd = new FormData();
  fd.append("file", blob, "not-resmi.jpg");
  const res = await fetch(`/api/rooms/${roomId}/upload`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd })
    .then((r) => r.json())
    .catch(() => ({ ok: false, error: "Yüklenemedi. Bağlantını kontrol et." }));
  if (!res.ok) throw new Error(res.error ?? "Yüklenemedi.");
  return res.data as Attachment;
}

export function NotesStage(props: Props) {
  const { roomId, roomName, token, me, call, emit, subscribe, connected, snapshotAt, toast, confirm } = props;
  const [blocks, setBlocks] = useState<NoteBlock[] | null>(null);
  const [editing, setEditing] = useState<Editing>({});
  const [mine, setMine] = useState<string | null>(null); // şu an benim düzenlediğim bölüm
  const [cursor, setCursor] = useState<string | null>(null); // seçili bölüm: yeni içerik bunun altına eklenir
  const [draw, setDraw] = useState<{ block: NoteBlock | null } | null>(null);
  const [busy, setBusy] = useState<"" | "image" | "pdf">("");
  const [pdfStep, setPdfStep] = useState("");
  const [zoom, setZoom] = useState<number | null>(null); // null: genişliğe sığdır
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [coverH, setCoverH] = useState(COVER_MIN_H);
  const [viewW, setViewW] = useState(0);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const doc = useRef<HTMLDivElement>(null);
  const isMod = canModerate(me.role);

  // Yükle (ilk açılışta ve yeniden bağlanınca)
  useEffect(() => {
    if (!connected) return;
    let alive = true;
    void call<NoteBlock[]>("notes:list").then((r) => {
      if (alive && r.ok) setBlocks(sortBlocks(r.data ?? []));
    });
    return () => {
      alive = false;
    };
  }, [call, connected, snapshotAt]);

  const upsert = useCallback((list: NoteBlock[]) => {
    setBlocks((prev) => {
      const map = new Map((prev ?? []).map((b) => [b.id, b]));
      for (const b of list) map.set(b.id, b);
      return sortBlocks([...map.values()]);
    });
  }, []);

  useEffect(() => {
    const offs = [
      subscribe("notes:upsert", (list: NoteBlock[]) => upsert(list)),
      subscribe("notes:deleted", (id: string) => setBlocks((prev) => prev?.filter((b) => b.id !== id) ?? prev)),
      subscribe("notes:editing", (e: { memberId: string; nickname?: string; id: string | null }) =>
        setEditing((prev) => {
          const next: Editing = {};
          for (const [k, v] of Object.entries(prev)) if (v.memberId !== e.memberId) next[k] = v;
          if (e.id) next[e.id] = { memberId: e.memberId, nickname: e.nickname ?? "Biri", at: Date.now() };
          return next;
        }),
      ),
    ];
    // Eski düzenleme göstergelerini temizle
    const t = setInterval(
      () =>
        setEditing((prev) => {
          const now = Date.now();
          const keep = Object.entries(prev).filter(([, v]) => now - v.at < 8000);
          return keep.length === Object.keys(prev).length ? prev : Object.fromEntries(keep);
        }),
      2000,
    );
    return () => {
      offs.forEach((f) => f());
      clearInterval(t);
    };
  }, [subscribe, upsert]);

  // Düzenlerken 3 sn'de bir "yazıyorum" sinyali
  useEffect(() => {
    emit("notes:editing", { id: mine });
    if (!mine) return;
    const t = setInterval(() => emit("notes:editing", { id: mine }), 3000);
    return () => clearInterval(t);
  }, [mine, emit]);
  useEffect(() => () => emit("notes:editing", { id: null }), [emit]);

  const fail = useCallback(
    (r: { ok: boolean; error?: string }) => {
      if (!r.ok) toast(r.error ?? "Bir hata oluştu.", "error");
      return !r.ok;
    },
    [toast],
  );

  // ---------- Sayfa düzeni ----------

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const b of blocks ?? []) {
      if (mine === b.id) {
        out.push({ key: `${b.id}:edit`, blockId: b.id, block: b, first: true, mode: "edit" });
        continue;
      }
      const pieces = blockPieces(b);
      if (!pieces.length) out.push({ key: `${b.id}:empty`, blockId: b.id, block: b, first: true, mode: "empty" });
      else pieces.forEach((p, i) => out.push({ key: p.key, blockId: b.id, block: b, first: i === 0, mode: "piece", piece: p }));
    }
    return out;
  }, [blocks, mine]);

  // Her öğenin yüksekliğini ölç (resim yüklenince, yazı uzayınca yeniden)
  const measure = useCallback(() => {
    const root = doc.current;
    if (!root) return;
    const next: Record<string, number> = {};
    root.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => (next[el.dataset.k!] = el.offsetHeight));
    setHeights((prev) => {
      const a = Object.keys(prev);
      const b = Object.keys(next);
      return a.length === b.length && b.every((k) => prev[k] === next[k]) ? prev : next;
    });
    const c = root.querySelector<HTMLElement>("[data-cover]");
    if (c) setCoverH(c.offsetHeight);
  }, []);
  const ro = useRef<ResizeObserver | null>(null);
  useEffect(() => {
    ro.current = new ResizeObserver(() => measure());
    return () => ro.current?.disconnect();
  }, [measure]);
  useLayoutEffect(() => {
    doc.current?.querySelectorAll<HTMLElement>("[data-k],[data-cover]").forEach((el) => ro.current?.observe(el));
    measure();
  });

  // Ekran genişliği (sığdırma için)
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const o = new ResizeObserver(() => setViewW(el.clientWidth));
    o.observe(el);
    setViewW(el.clientWidth);
    return () => o.disconnect();
  }, [blocks === null]);

  const pages = useMemo(() => paginate(items, (k) => heights[k] ?? 0, coverH), [items, heights, coverH]);
  const pos = useMemo(() => {
    const m = new Map<string, number>();
    pages.forEach((list, i) => {
      let y = pageTop(i) + contentTop(i, coverH);
      for (const it of list) {
        m.set(it.key, y);
        y += heights[it.key] ?? 0;
      }
    });
    return m;
  }, [pages, heights, coverH]);

  const lastPage = pages.length - 1;
  const lastEnd = (pages[lastPage] ?? []).reduce((y, it) => y + (heights[it.key] ?? 0), contentTop(lastPage, coverH));
  const freeH = PAGE_H - FOOTER_H - 10 - lastEnd;
  const totalH = pageTop(pages.length) - PAGE_SPACING;
  const fit = viewW ? Math.min(1, (viewW - 32) / PAGE_W) : 1;
  const scale = zoom ?? fit;
  const meta = useMemo(() => (blocks ? makeMeta(blocks, roomName, roomId) : null), [blocks, roomName, roomId]);

  // Yeni eklenen bölümü görünür yap
  useEffect(() => {
    if (!scrollTo) return;
    const el = doc.current?.querySelector(`[data-block="${scrollTo}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setScrollTo(null);
    }
  });

  // ---------- İşlemler ----------

  async function add(kind: NoteBlock["kind"], extra: Record<string, unknown> = {}, atEnd = false) {
    const after = !atEnd && cursor && blocks?.some((b) => b.id === cursor) ? cursor : undefined;
    const r = await call<NoteBlock>("notes:add", { kind, after, ...extra });
    if (fail(r) || !r.ok || !r.data) return null;
    upsert([r.data]);
    setCursor(r.data.id);
    setScrollTo(r.data.id);
    return r.data;
  }

  async function addText(atEnd = false) {
    const b = await add("text", { text: "" }, atEnd);
    if (b) setMine(b.id);
  }

  async function onPickImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast("Yalnızca resim eklenebilir.", "error");
    setBusy("image");
    try {
      const att = await uploadImage(roomId, token, file, props.uploadMaxMb);
      await add("image", { attachmentId: att.id });
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy("");
    }
  }

  async function saveDrawing(d: NoteDrawing, block: NoteBlock | null) {
    if (block) {
      const r = await call<NoteBlock>("notes:update", { id: block.id, drawing: d });
      if (fail(r) || !r.ok || !r.data) return false;
      upsert([r.data]);
      return true;
    }
    return !!(await add("drawing", { drawing: d }));
  }

  async function move(b: NoteBlock, dir: -1 | 1) {
    const r = await call<NoteBlock[]>("notes:move", { id: b.id, dir });
    if (!fail(r) && r.ok && r.data) {
      upsert(r.data);
      setScrollTo(b.id);
    }
  }

  const dropBlock = useCallback(
    async (id: string) => {
      const r = await call<string | null>("notes:delete", { id });
      if (!fail(r)) {
        setBlocks((prev) => prev?.filter((x) => x.id !== id) ?? prev);
        setCursor((c) => (c === id ? null : c));
      }
    },
    [call, fail],
  );

  function remove(b: NoteBlock) {
    confirm({
      title: "Bu bölüm silinsin mi?",
      text: "Bölüm not defterinden herkes için silinir. Bu işlem geri alınamaz.",
      label: "Sil",
      run: () => void dropBlock(b.id),
    });
  }

  const startEdit = (b: NoteBlock) => {
    if (editing[b.id] && editing[b.id].memberId !== me.id) return;
    setCursor(b.id);
    setMine(b.id);
  };

  /** Düzenleme bitti: boş bıraktığım yeni metin bölümünü kaldır */
  const endEdit = useCallback(
    (b: NoteBlock, text: string) => {
      setMine((m) => (m === b.id ? null : m));
      if (b.kind === "text" && !text.trim() && b.authorId === me.id) void dropBlock(b.id);
    },
    [dropBlock, me.id],
  );

  async function downloadPdf() {
    if (!blocks?.length) return;
    setBusy("pdf");
    setPdfStep("Sayfalar hazırlanıyor…");
    try {
      const { exportNotesPdf } = await import("./notesPdf");
      await exportNotesPdf({ blocks, roomName, roomId, onStep: setPdfStep });
      toast("PDF indirildi.", "ok");
    } catch (err) {
      console.error(err);
      toast("PDF oluşturulamadı. Tekrar dene.", "error");
    } finally {
      setBusy("");
      setPdfStep("");
    }
  }

  if (!blocks || !meta)
    return (
      <div className="grid flex-1 place-items-center">
        <div className="size-6 animate-spin rounded-full border-2 border-line border-t-focus" />
      </div>
    );

  const printable = blocks.some((b) => blockPieces(b).length);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Üst çubuk: bilgi, yakınlaştırma, PDF */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-2.5 sm:px-6">
        <p className="min-w-0 flex-1 text-[12.5px] text-muted">
          {pages.length} sayfa
          <span className="hidden sm:inline"> · herkes birlikte yazabilir. Oda kapanınca notlar silinir; çıkmadan PDF olarak indir.</span>
        </p>
        <div className="flex items-center rounded-lg border border-line bg-panel-2 p-0.5 text-[12px]">
          <button
            type="button"
            onClick={() => setZoom(null)}
            className={cn("rounded-md px-2 py-1 transition", zoom === null ? "bg-panel-3 text-fg" : "text-muted hover:text-fg")}
          >
            Sığdır
          </button>
          {ZOOMS.map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => setZoom(z)}
              className={cn("rounded-md px-2 py-1 font-mono transition", zoom === z ? "bg-panel-3 text-fg" : "text-muted hover:text-fg")}
            >
              %{Math.round(z * 100)}
            </button>
          ))}
        </div>
        <Button size="sm" variant="secondary" disabled={!printable || !!busy} onClick={() => setShareOpen(true)}>
          <Link2 className="size-4" /> Paylaş
        </Button>
        <Button size="sm" variant="primary" loading={busy === "pdf"} disabled={!printable || !!busy} onClick={downloadPdf}>
          <FileDown className="size-4" /> {busy === "pdf" ? pdfStep || "Hazırlanıyor…" : "PDF indir"}
        </Button>
      </div>

      {/* Sayfalar */}
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto bg-ink/50" onClick={(e) => e.target === e.currentTarget && setCursor(null)}>
        <div style={{ width: PAGE_W * scale, height: totalH * scale, margin: "24px auto" }}>
          <div
            ref={doc}
            className="pdf-doc relative"
            style={{ width: PAGE_W, height: totalH, transform: `scale(${scale})`, transformOrigin: "0 0" }}
          >
            {pages.map((_, i) => (
              <div
                key={`page-${i}`}
                className="absolute left-0 overflow-hidden rounded-[3px] bg-white shadow-[0_10px_40px_-12px_rgba(0,0,0,.6)]"
                style={{ top: pageTop(i), width: PAGE_W, height: PAGE_H }}
              >
                <div className="absolute" style={{ left: PAD_X, top: TOP, width: CONTENT_W }}>
                  {i === 0 ? (
                    <div data-cover="">
                      <Cover m={meta} />
                    </div>
                  ) : (
                    <SmallHeader m={meta} />
                  )}
                </div>
                <Footer m={meta} page={i + 1} total={pages.length} />
                {i === lastPage && freeH >= 36 && (
                  <button
                    type="button"
                    onClick={() => void addText(true)}
                    className="group/zone absolute flex cursor-text items-start text-left"
                    style={{ left: PAD_X, top: lastEnd, width: CONTENT_W, height: freeH }}
                    aria-label="Sayfanın sonuna yaz"
                  >
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[13.5px] text-[#9aa1b0] transition",
                        blocks.length ? "opacity-0 group-hover/zone:opacity-100" : "opacity-100",
                      )}
                    >
                      <Type className="size-3.5" /> {blocks.length ? "Yazmaya devam etmek için tıkla" : "Yazmaya başlamak için tıkla…"}
                    </span>
                  </button>
                )}
              </div>
            ))}

            {items.map((it) => {
              const lock = editing[it.blockId];
              const lockedBy = lock && lock.memberId !== me.id ? lock.nickname : null;
              const idx = blocks.findIndex((b) => b.id === it.blockId);
              return (
                <PageItem
                  key={it.key}
                  item={it}
                  top={pos.get(it.key) ?? 0}
                  selected={cursor === it.blockId}
                  lockedBy={lockedBy}
                  canDelete={it.block.authorId === me.id || isMod}
                  isFirst={idx === 0}
                  isLast={idx === blocks.length - 1}
                  onSelect={() => setCursor(it.blockId)}
                  onEdit={() => startEdit(it.block)}
                  onEditDrawing={() => !lockedBy && setDraw({ block: it.block })}
                  onMove={(d) => move(it.block, d)}
                  onDelete={() => remove(it.block)}
                >
                  {it.mode === "edit" && (
                    <BlockEditor block={it.block} call={call} upsert={upsert} fail={fail} onDone={(text) => endEdit(it.block, text)} />
                  )}
                </PageItem>
              );
            })}
          </div>
        </div>
      </div>

      {/* Ekleme çubuğu */}
      <div className="flex flex-wrap items-center justify-center gap-2 border-t border-line-soft bg-panel/60 px-4 py-2.5 backdrop-blur">
        <span className="mr-1 hidden text-[12.5px] text-muted sm:inline">{cursor ? "Seçili bölümün altına ekle:" : "Sona ekle:"}</span>
        <Button size="sm" variant="secondary" onClick={() => void addText()} disabled={!!busy}>
          <Type className="size-4" /> Metin
        </Button>
        <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} loading={busy === "image"} disabled={!!busy}>
          <ImagePlus className="size-4" /> Resim
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setDraw({ block: null })} disabled={!!busy}>
          <Shapes className="size-4" /> Çizim
        </Button>
      </div>

      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickImage} />
      <ShareDialog open={shareOpen} onClose={() => setShareOpen(false)} roomId={roomId} roomName={roomName} token={token} blocks={blocks} />
      <DrawingPad
        open={!!draw}
        initial={draw?.block?.drawing ?? null}
        onClose={() => setDraw(null)}
        onSave={(d) => saveDrawing(d, draw?.block ?? null)}
      />
    </div>
  );
}

/** Sayfa üzerindeki bir öğe: tıklayınca düzenlenir; sağ kenar boşluğunda bölüm araçları */
function PageItem({
  item: it,
  top,
  selected,
  lockedBy,
  canDelete,
  isFirst,
  isLast,
  onSelect,
  onEdit,
  onEditDrawing,
  onMove,
  onDelete,
  children,
}: {
  item: Item;
  top: number;
  selected: boolean;
  lockedBy: string | null;
  canDelete: boolean;
  isFirst: boolean;
  isLast: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onEditDrawing: () => void;
  onMove: (d: -1 | 1) => void;
  onDelete: () => void;
  children?: ReactNode;
}) {
  const b = it.block;
  const editingMine = it.mode === "edit";
  const open = () => {
    onSelect();
    if (lockedBy) return;
    if (b.kind === "drawing" && b.drawing?.strokes.length) onEditDrawing();
    else onEdit();
  };
  const who = `${b.authorName}${b.updatedName !== b.authorName ? ` · ${b.updatedName} düzenledi` : ""}`;

  return (
    <div
      data-k={it.key}
      data-block={it.first ? it.blockId : undefined}
      className="group/item absolute"
      style={{ left: PAD_X, top, width: CONTENT_W, paddingBottom: GAP }}
    >
      {/* Seçim / düzenleme çerçevesi (yüksekliği etkilemez) */}
      {editingMine || lockedBy ? (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute -inset-x-2 -top-1.5 bottom-1.5 rounded-md border",
            editingMine ? "border-[#ff6b4a]/70 bg-[#fff7f3]" : "border-[#2f5fe0]/50 bg-[#f3f6ff]",
          )}
        />
      ) : (
        // Seçili/üzerine gelinen bölüm: sol kenar boşluğunda ince çizgi (bölümün tüm paragraflarında kesintisiz)
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute -left-4 bottom-0 top-0 w-[3px] rounded-full transition",
            selected ? "bg-[#ff9a5c]" : "bg-transparent group-hover/item:bg-[#d5d9e3]",
          )}
        />
      )}
      {lockedBy && it.first && (
        <span className="absolute -top-5 right-0 inline-flex items-center gap-1 rounded-full bg-[#2f5fe0] px-2 py-0.5 text-[10.5px] font-semibold text-white">
          <PenLine className="size-3" /> {lockedBy} düzenliyor…
        </span>
      )}

      <div className="relative">
        {editingMine ? (
          children
        ) : it.mode === "piece" ? (
          <div
            role="button"
            tabIndex={0}
            title={who}
            onClick={open}
            onKeyDown={(e) => e.key === "Enter" && open()}
            className={cn("outline-none", lockedBy ? "cursor-not-allowed" : it.piece.kind === "text" ? "cursor-text" : "cursor-pointer")}
          >
            <PieceView p={it.piece} />
          </div>
        ) : (
          <button type="button" onClick={open} className="block w-full py-1 text-left text-[13.5px] italic text-[#9aa1b0]">
            {b.kind === "text" ? "Boş metin. Yazmak için tıkla." : b.kind === "image" ? "Resim artık yok." : "Boş çizim. Çizmek için tıkla."}
          </button>
        )}
      </div>

      {/* Kenar boşluğundaki araçlar */}
      {it.first && !lockedBy && (
        <div
          className={cn(
            "absolute top-0 flex flex-col gap-0.5 rounded-lg border border-[#e3e6ee] bg-white p-0.5 shadow-sm transition",
            selected || editingMine ? "opacity-100" : "opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100",
          )}
          style={{ left: CONTENT_W + 12 }}
        >
          {b.kind === "drawing" && (
            <MarginBtn label="Çizimi düzenle" onClick={onEditDrawing}>
              <Shapes className="size-3.5" />
            </MarginBtn>
          )}
          {b.kind !== "text" && !editingMine && (
            <MarginBtn label="Açıklama yaz" onClick={onEdit}>
              <Pencil className="size-3.5" />
            </MarginBtn>
          )}
          <MarginBtn label="Yukarı taşı" onClick={() => onMove(-1)} disabled={isFirst}>
            <ArrowUp className="size-3.5" />
          </MarginBtn>
          <MarginBtn label="Aşağı taşı" onClick={() => onMove(1)} disabled={isLast}>
            <ArrowDown className="size-3.5" />
          </MarginBtn>
          {canDelete && (
            <MarginBtn label="Sil" onClick={onDelete} danger>
              <Trash2 className="size-3.5" />
            </MarginBtn>
          )}
        </div>
      )}
    </div>
  );
}

function MarginBtn({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      // Düzenlenen metnin odağını kaybetmeden tıklanabilsin
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-[26px] place-items-center rounded-md text-[#6b7385] transition hover:bg-[#f1f3f7] disabled:opacity-30",
        danger ? "hover:text-[#e5484d]" : "hover:text-[#151821]",
      )}
    >
      {children}
    </button>
  );
}

/** Sayfa üzerinde metin (Markdown) ya da resim/çizim açıklaması düzenleme */
function BlockEditor({
  block: b,
  call,
  upsert,
  fail,
  onDone,
}: {
  block: NoteBlock;
  call: Call;
  upsert: (b: NoteBlock[]) => void;
  fail: (r: { ok: boolean; error?: string }) => boolean;
  onDone: (text: string) => void;
}) {
  const [draft, setDraft] = useState(b.text);
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSent = useRef(b.text);
  const ta = useRef<HTMLTextAreaElement>(null);
  const isText = b.kind === "text";
  const max = isText ? NOTE_LIMITS.text : NOTE_LIMITS.caption;

  // Metin kutusu içeriğe göre büyüsün
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.max(isText ? 46 : 28, el.scrollHeight)}px`;
  }, [draft, isText]);

  // Açılınca imleci sona koy
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const save = useCallback(
    async (text: string) => {
      if (text === lastSent.current) return;
      lastSent.current = text;
      setSaving(true);
      const r = await call<NoteBlock>("notes:update", { id: b.id, text });
      setSaving(false);
      if (!fail(r) && r.ok && r.data) upsert([r.data]);
    },
    [b.id, call, fail, upsert],
  );

  const change = (text: string) => {
    setDraft(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(text), 700);
  };
  const finish = () => {
    if (timer.current) clearTimeout(timer.current);
    // Ekranda eski metin bir an görünmesin
    if (draft !== b.text && draft.trim()) upsert([{ ...b, text: draft }]);
    if (draft.trim() || !isText) void save(draft);
    onDone(draft);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const visual: Piece | null =
    b.kind === "image" && b.image
      ? { key: b.id, blockId: b.id, kind: "image", url: b.image.url, caption: "" }
      : b.kind === "drawing" && b.drawing?.strokes.length
        ? { key: b.id, blockId: b.id, kind: "drawing", block: b, caption: "" }
        : null;

  return (
    <div>
      {visual && <PieceView p={visual} />}
      <textarea
        ref={ta}
        value={draft}
        maxLength={max}
        onChange={(e) => change(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
        placeholder={isText ? "Yazmaya başla…  **kalın**, # başlık, - liste, $x^2$ formül" : "Resim açıklaması (isteğe bağlı)"}
        className={cn(
          "block w-full resize-none bg-transparent text-[13.5px] leading-[1.7] text-[#232836] outline-none placeholder:text-[#9aa1b0]",
          !isText && "mt-1.5 text-center italic",
        )}
      />
      <div className="mt-0.5 flex items-center justify-between text-[10.5px] text-[#9aa1b0]">
        <span className="inline-flex items-center gap-1">
          {saving && <Loader2 className="size-3 animate-spin" />}
          {isText ? "Markdown ve LaTeX ($…$) · Esc ya da dışarı tıkla: bitir" : "Esc ya da dışarı tıkla: bitir"}
        </span>
        <span className="font-mono">
          {draft.length}/{max}
        </span>
      </div>
    </div>
  );
}
