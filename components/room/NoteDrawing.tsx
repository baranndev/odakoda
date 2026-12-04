"use client";

import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Eraser, PenLine, Trash2, Undo2 } from "lucide-react";
import { Button, Modal, cn } from "../ui";
import { NOTE_COLORS, NOTE_DRAW_W, NOTE_LIMITS, type NoteDrawing, type NoteStroke } from "@/lib/shared/types";

const SIZES = [3, 6, 12];
const DEFAULT_H = 600;

/** Noktaları yumuşatılmış SVG yoluna çevirir (orta noktalar arasında ikinci derece eğri). */
export function strokePath(p: number[]) {
  if (p.length < 4) return p.length === 2 ? `M${p[0]} ${p[1]}l0.01 0` : "";
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = (p[i] + p[i + 2]) / 2;
    const my = (p[i + 1] + p[i + 3]) / 2;
    d += `Q${p[i]} ${p[i + 1]} ${mx} ${my}`;
  }
  return d + `L${p[p.length - 2]} ${p[p.length - 1]}`;
}

/** Çizimin görünümü: beyaz kâğıt üzerinde SVG (uygulamada ve PDF'te aynı) */
export const DrawingView = memo(function DrawingView({ drawing, className }: { drawing: NoteDrawing; className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${NOTE_DRAW_W} ${drawing.h}`}
      className={cn("block h-auto w-full rounded-xl bg-white", className)}
      role="img"
      aria-label="Çizim"
    >
      {drawing.strokes.map((s, i) => (
        <path key={i} d={strokePath(s.p)} fill="none" stroke={s.c} strokeWidth={s.w} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
});

/** Çizim penceresi: kalem (renk, kalınlık), silgi (dokunduğu çizgiyi siler), geri al, temizle. */
export function DrawingPad({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: NoteDrawing | null;
  onClose: () => void;
  onSave: (d: NoteDrawing) => Promise<boolean>;
}) {
  const [strokes, setStrokes] = useState<NoteStroke[]>([]);
  const [history, setHistory] = useState<NoteStroke[][]>([]);
  const [color, setColor] = useState<string>(NOTE_COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [eraser, setEraser] = useState(false);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<NoteStroke | null>(null);
  const h = initial?.h ?? DEFAULT_H;
  const svgRef = useRef<SVGSVGElement>(null);
  const drawing = useRef<NoteStroke | null>(null);

  useEffect(() => {
    if (!open) return;
    setStrokes(initial?.strokes ?? []);
    setHistory([]);
    setEraser(false);
  }, [open, initial]);

  const point = (e: RPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * NOTE_DRAW_W, ((e.clientY - r.top) / r.height) * h] as const;
  };

  const commit = useCallback((next: NoteStroke[]) => {
    setStrokes((prev) => {
      setHistory((hst) => [...hst.slice(-49), prev]);
      return next;
    });
  }, []);

  /** Silgi: noktaya 14 birimden yakın geçen çizgiyi siler */
  const eraseAt = (x: number, y: number) => {
    const hit = strokes.findIndex((s) => {
      for (let i = 0; i < s.p.length; i += 2) if (Math.hypot(s.p[i] - x, s.p[i + 1] - y) < 14 + s.w / 2) return true;
      return false;
    });
    if (hit >= 0) commit(strokes.filter((_, i) => i !== hit));
  };

  const down = (e: RPointerEvent<SVGSVGElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const [x, y] = point(e);
    if (eraser) return eraseAt(x, y);
    drawing.current = { c: color, w: size, p: [x, y] };
    setLive({ ...drawing.current });
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (eraser) {
      if (e.buttons) {
        const [x, y] = point(e);
        eraseAt(x, y);
      }
      return;
    }
    const s = drawing.current;
    if (!s) return;
    const [x, y] = point(e);
    const lx = s.p[s.p.length - 2];
    const ly = s.p[s.p.length - 1];
    if (Math.hypot(x - lx, y - ly) < 1.5) return;
    s.p.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
    setLive({ ...s, p: [...s.p] });
  };
  const up = () => {
    const s = drawing.current;
    drawing.current = null;
    setLive(null);
    if (s) commit([...strokes, s]);
  };

  const points = strokes.reduce((a, s) => a + s.p.length / 2, 0);
  const tooBig = strokes.length > NOTE_LIMITS.strokes || points > NOTE_LIMITS.points;

  async function save() {
    setBusy(true);
    const ok = await onSave({ h, strokes });
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={initial ? "Çizimi düzenle" : "Çizim ekle"} width="max-w-4xl">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-line bg-panel-2 p-1">
          {NOTE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setColor(c);
                setEraser(false);
              }}
              className={cn("grid size-8 place-items-center rounded-lg transition", !eraser && color === c ? "bg-panel-3" : "hover:bg-panel-3/60")}
              aria-label={`Renk ${c}`}
            >
              <span className={cn("size-5 rounded-full border", c === NOTE_COLORS[0] ? "border-white/40" : "border-transparent")} style={{ background: c }} />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-line bg-panel-2 p-1">
          {SIZES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setSize(s);
                setEraser(false);
              }}
              className={cn("grid size-8 place-items-center rounded-lg transition", !eraser && size === s ? "bg-panel-3" : "hover:bg-panel-3/60")}
              aria-label={`Kalınlık ${s}`}
            >
              <span className="rounded-full bg-fg-2" style={{ width: s + 2, height: s + 2 }} />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-line bg-panel-2 p-1">
          <button
            type="button"
            onClick={() => setEraser(false)}
            className={cn("grid size-8 place-items-center rounded-lg", !eraser ? "bg-panel-3 text-focus" : "text-fg-2 hover:bg-panel-3/60")}
            aria-label="Kalem"
            title="Kalem"
          >
            <PenLine className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setEraser(true)}
            className={cn("grid size-8 place-items-center rounded-lg", eraser ? "bg-panel-3 text-focus" : "text-fg-2 hover:bg-panel-3/60")}
            aria-label="Silgi"
            title="Silgi: dokunduğun çizgiyi siler"
          >
            <Eraser className="size-4" />
          </button>
          <button
            type="button"
            disabled={!history.length}
            onClick={() => {
              setStrokes(history[history.length - 1]);
              setHistory((hst) => hst.slice(0, -1));
            }}
            className="grid size-8 place-items-center rounded-lg text-fg-2 hover:bg-panel-3/60 disabled:opacity-40"
            aria-label="Geri al"
            title="Geri al"
          >
            <Undo2 className="size-4" />
          </button>
          <button
            type="button"
            disabled={!strokes.length}
            onClick={() => commit([])}
            className="grid size-8 place-items-center rounded-lg text-fg-2 hover:bg-panel-3/60 hover:text-danger disabled:opacity-40"
            aria-label="Temizle"
            title="Hepsini temizle"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>

      <div className="mt-3 overflow-hidden rounded-xl border border-line">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${NOTE_DRAW_W} ${h}`}
          className={cn("block h-auto w-full touch-none select-none bg-white", eraser ? "cursor-cell" : "cursor-crosshair")}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={(e) => e.buttons === 0 && up()}
        >
          {strokes.map((s, i) => (
            <path key={i} d={strokePath(s.p)} fill="none" stroke={s.c} strokeWidth={s.w} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {live && (
            <path d={strokePath(live.p)} fill="none" stroke={live.c} strokeWidth={live.w} strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
      </div>
      {tooBig && <p className="mt-2 text-[12.5px] text-danger">Çizim çok büyük; birkaç çizgiyi silip tekrar dene.</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Vazgeç
        </Button>
        <Button variant="primary" loading={busy} disabled={!strokes.length || tooBig} onClick={save}>
          {initial ? "Kaydet" : "Nota ekle"}
        </Button>
      </div>
    </Modal>
  );
}
