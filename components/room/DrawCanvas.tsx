"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Circle,
  Eraser,
  Highlighter,
  Lock,
  Minus,
  MoreHorizontal,
  PenLine,
  Redo2,
  Smartphone,
  Square,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { cn } from "../ui";
import { colorFor } from "./bits";
import { newBoardId, type BoardController } from "@/lib/client/useBoard";
import {
  BOARD_COLORS,
  BOARD_HIGHLIGHTS,
  BOARD_TEXT_MAX,
  canDrawOnBoard,
  type BoardItem,
  type BoardKind,
  type Member,
} from "@/lib/shared/types";

type Tool = BoardKind | "eraser";
type Background = "plain" | "grid" | "dots";

const PEN_SIZES = [3, 6, 12];
const HL_SIZES = [18, 30];
const TEXT_SIZES = [28, 40, 64];
const SHAPE_SIZES = [3, 6, 10];

const TOOLS: { id: Tool; icon: typeof PenLine; label: string; key: string }[] = [
  { id: "pen", icon: PenLine, label: "Kalem", key: "p" },
  { id: "highlighter", icon: Highlighter, label: "Fosforlu kalem", key: "h" },
  { id: "line", icon: Minus, label: "Çizgi", key: "l" },
  { id: "arrow", icon: ArrowUpRight, label: "Ok", key: "a" },
  { id: "rect", icon: Square, label: "Dikdörtgen", key: "r" },
  { id: "ellipse", icon: Circle, label: "Elips", key: "o" },
  { id: "text", icon: Type, label: "Yazı", key: "t" },
  { id: "eraser", icon: Eraser, label: "Silgi", key: "e" },
];

const sizesFor = (t: Tool) =>
  t === "highlighter" ? HL_SIZES : t === "text" ? TEXT_SIZES : t === "pen" ? PEN_SIZES : SHAPE_SIZES;

// ---------- Çizim yardımcıları ----------

function smoothPath(p: number[]) {
  if (p.length < 4) return p.length === 2 ? `M${p[0]} ${p[1]} l0.01 0` : "";
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = (p[i] + p[i + 2]) / 2;
    const my = (p[i + 1] + p[i + 3]) / 2;
    d += ` Q${p[i]} ${p[i + 1]} ${mx} ${my}`;
  }
  d += ` L${p[p.length - 2]} ${p[p.length - 1]}`;
  return d;
}

function textLines(t = "") {
  return t.split("\n");
}

const ItemShape = memo(function ItemShape({ item, ghost }: { item: BoardItem; ghost?: boolean }) {
  const { kind, color, size, points: p } = item;
  const common = {
    stroke: color,
    strokeWidth: size,
    fill: "none",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    opacity: ghost ? 0.75 : 1,
  };
  if (kind === "pen") return <path d={smoothPath(p)} {...common} />;
  if (kind === "highlighter")
    return <path d={smoothPath(p)} {...common} strokeLinecap="butt" opacity={0.45} style={{ mixBlendMode: "multiply" }} />;
  if (kind === "line") return <line x1={p[0]} y1={p[1]} x2={p[2]} y2={p[3]} {...common} />;
  if (kind === "arrow") {
    const ang = Math.atan2(p[3] - p[1], p[2] - p[0]);
    const head = Math.max(14, size * 4);
    const a1 = ang + Math.PI - 0.45;
    const a2 = ang + Math.PI + 0.45;
    return (
      <g {...common}>
        <line x1={p[0]} y1={p[1]} x2={p[2]} y2={p[3]} />
        <polyline
          points={`${p[2] + Math.cos(a1) * head},${p[3] + Math.sin(a1) * head} ${p[2]},${p[3]} ${p[2] + Math.cos(a2) * head},${p[3] + Math.sin(a2) * head}`}
        />
      </g>
    );
  }
  if (kind === "rect")
    return (
      <rect
        x={Math.min(p[0], p[2])}
        y={Math.min(p[1], p[3])}
        width={Math.abs(p[2] - p[0])}
        height={Math.abs(p[3] - p[1])}
        rx={4}
        {...common}
      />
    );
  if (kind === "ellipse")
    return (
      <ellipse cx={(p[0] + p[2]) / 2} cy={(p[1] + p[3]) / 2} rx={Math.abs(p[2] - p[0]) / 2} ry={Math.abs(p[3] - p[1]) / 2} {...common} />
    );
  if (kind === "text")
    return (
      <text
        x={p[0]}
        y={p[1]}
        fill={color}
        fontSize={size}
        fontWeight={500}
        style={{ fontFamily: "var(--font-sans)", whiteSpace: "pre" }}
        opacity={ghost ? 0.75 : 1}
      >
        {textLines(item.text).map((line, i) => (
          <tspan key={i} x={p[0]} dy={i === 0 ? size * 0.9 : size * 1.25}>
            {line || " "}
          </tspan>
        ))}
      </text>
    );
  return null;
});

// ---------- Silgi için isabet testi ----------

function distToSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hits(item: BoardItem, x: number, y: number, r: number) {
  const p = item.points;
  const tol = r + item.size / 2;
  if (item.kind === "pen" || item.kind === "highlighter") {
    if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) < tol;
    for (let i = 0; i < p.length - 2; i += 2) if (distToSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) < tol) return true;
    return false;
  }
  if (item.kind === "line" || item.kind === "arrow") return distToSeg(x, y, p[0], p[1], p[2], p[3]) < tol;
  if (item.kind === "rect") {
    const [x1, y1, x2, y2] = p;
    return (
      distToSeg(x, y, x1, y1, x2, y1) < tol ||
      distToSeg(x, y, x2, y1, x2, y2) < tol ||
      distToSeg(x, y, x2, y2, x1, y2) < tol ||
      distToSeg(x, y, x1, y2, x1, y1) < tol
    );
  }
  if (item.kind === "ellipse") {
    const cx = (p[0] + p[2]) / 2;
    const cy = (p[1] + p[3]) / 2;
    const rx = Math.abs(p[2] - p[0]) / 2;
    const ry = Math.abs(p[3] - p[1]) / 2;
    for (let i = 0; i < 48; i++) {
      const a1 = (i / 48) * Math.PI * 2;
      const a2 = ((i + 1) / 48) * Math.PI * 2;
      if (distToSeg(x, y, cx + rx * Math.cos(a1), cy + ry * Math.sin(a1), cx + rx * Math.cos(a2), cy + ry * Math.sin(a2)) < tol)
        return true;
    }
    return false;
  }
  if (item.kind === "text") {
    const lines = textLines(item.text);
    const w = Math.max(...lines.map((l) => l.length)) * item.size * 0.56;
    const h = lines.length * item.size * 1.25;
    return x > p[0] - r && x < p[0] + w + r && y > p[1] - r && y < p[1] + h + r;
  }
  return false;
}

// ---------- Ortak çizim yüzeyi (tahta ve belge) ----------

export interface DrawSurface {
  /** "" = beyaz tahta, dolu = üzerine çizilen belgenin kimliği */
  doc: string;
  page: number;
  /** Mantıksal boyut: genişlik hep 1600, yükseklik yüzeyin oranına göre */
  W: number;
  H: number;
  /** Çizimlerin altındaki katman (ör. PDF sayfası) */
  under?: React.ReactNode;
  /** PNG dışa aktarırken altta çizilecek görüntü */
  exportUnder?: () => CanvasImageSource | null;
  fit: "page" | "width";
  exportName: string;
  ready: boolean;
}

export interface DrawMenuApi {
  close: () => void;
  exportPng: () => Promise<void>;
}

export function DrawCanvas({
  board,
  me,
  members,
  surface,
  header,
  controls,
  menu: renderMenu,
  paper = false,
}: {
  board: BoardController;
  me: Member;
  members: Member[];
  surface: DrawSurface;
  /** Araç çubuğunun üstünde ince bilgi şeridi */
  header?: React.ReactNode;
  /** Araç çubuğunun sağındaki kontroller (sayfa gezinme vb.) */
  controls: React.ReactNode;
  /** "…" menüsünün içeriği */
  menu: (api: DrawMenuApi) => React.ReactNode;
  /** Beyaz kâğıt arka planı ve desen seçimi (tahta için) */
  paper?: boolean;
}) {
  const { doc, page, W, H } = surface;
  const svgRef = useRef<SVGSVGElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState<string>(BOARD_COLORS[0]);
  const [hlColor, setHlColor] = useState<string>(BOARD_HIGHLIGHTS[0]);
  const [sizeIdx, setSizeIdx] = useState<Record<string, number>>({ pen: 1, highlighter: 0, text: 1, shape: 1 });
  const [bg, setBg] = useState<Background>("grid");
  const [menu, setMenu] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Telefon dik tutulurken tahta küçük kalır: bir kez "yan çevir" ipucu göster
  const [rotateHint, setRotateHint] = useState(false);
  useEffect(() => {
    if (!paper) return;
    const mq = window.matchMedia("(orientation: portrait) and (max-width: 640px)");
    let seen = false;
    try {
      seen = localStorage.getItem("odakoda:rotate-hint") === "1";
    } catch {}
    const update = () => setRotateHint(mq.matches && !seen);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [paper]);
  const dismissRotate = () => {
    setRotateHint(false);
    try {
      localStorage.setItem("odakoda:rotate-hint", "1");
    } catch {}
  };
  const paletteRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!paletteOpen) return;
    const close = (e: PointerEvent) => !paletteRef.current?.contains(e.target as Node) && setPaletteOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [paletteOpen]);
  const [drawing, setDrawing] = useState<BoardItem | null>(null);
  const [erasing, setErasing] = useState<Set<string>>(new Set());
  const [eraserAt, setEraserAt] = useState<{ x: number; y: number } | null>(null);
  const [textAt, setTextAt] = useState<{ x: number; y: number } | null>(null);
  const [textValue, setTextValue] = useState("");
  const lastDraft = useRef(0);
  const lastCursor = useRef(0);
  const menuRef = useRef<HTMLDivElement>(null);

  const { open, locked, items } = board;
  useEffect(() => open(), [open]);

  // Yüzeyi alana sığdır: "page" tamamını gösterir, "width" genişliğe yayar ve dikey kaydırır
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = (cw: number, ch: number) => {
      const w = Math.max(0, surface.fit === "width" ? cw : Math.min(cw, ch * (W / H)));
      setFit({ w, h: w * (H / W) });
    };
    // İlk ölçüm hemen: ResizeObserver bazı durumlarda (arka plandaki sekme) geç tetiklenir
    measure(el.clientWidth, el.clientHeight);
    const ro = new ResizeObserver(([e]) => measure(e.contentRect.width, e.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, [board.loaded, surface.ready, surface.fit, W, H]);
  const scale = fit.w / W;
  /** Silgi ekranda hep ~12 piksel yarıçaplı görünsün */
  const eraserR = scale > 0 ? 12 / scale : 12;

  const canDraw = canDrawOnBoard(me.role, locked);
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  const sizeKey = tool === "pen" || tool === "highlighter" || tool === "text" ? tool : "shape";
  const sizes = sizesFor(tool);
  const size = sizes[Math.min(sizeIdx[sizeKey] ?? 0, sizes.length - 1)];
  const activeColor = tool === "highlighter" ? hlColor : color;

  const onSurface = useCallback((i: { doc?: string; page: number }) => (i.doc ?? "") === doc && i.page === page, [doc, page]);
  const pageItems = useMemo(() => items.filter((i) => onSurface(i) && !erasing.has(i.id)), [items, onSurface, erasing]);
  const pageDrafts = Object.values(board.drafts).filter((d) => onSurface(d) && !items.some((i) => i.id === d.id));

  // Tahta arka plan tercihi bu tarayıcıda hatırlansın
  useEffect(() => {
    try {
      const v = localStorage.getItem("odakoda:board-bg") as Background | null;
      if (v === "plain" || v === "grid" || v === "dots") setBg(v);
    } catch {}
  }, []);
  const changeBg = (v: Background) => {
    setBg(v);
    try {
      localStorage.setItem("odakoda:board-bg", v);
    } catch {}
  };

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  // Sayfa/belge değişince yarım kalan işleri bırak
  useEffect(() => {
    setDrawing(null);
    setTextAt(null);
    setTextValue("");
    setErasing(new Set());
  }, [doc, page]);

  const toBoard = useCallback((e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = svg.getScreenCTM();
    const r = m ? pt.matrixTransform(m.inverse()) : pt;
    return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10 };
  }, []);

  const base = useCallback(
    (kind: BoardKind) => ({ id: newBoardId(), ...(doc ? { doc } : {}), page, memberId: me.id, kind }),
    [doc, page, me.id],
  );

  const commitText = useCallback(() => {
    if (textAt && textValue.trim()) {
      void board.add({
        ...base("text"),
        color,
        size: TEXT_SIZES[Math.min(sizeIdx.text ?? 1, TEXT_SIZES.length - 1)],
        points: [textAt.x, textAt.y],
        text: textValue.slice(0, BOARD_TEXT_MAX),
      });
    }
    setTextAt(null);
    setTextValue("");
  }, [textAt, textValue, board, base, color, sizeIdx.text]);

  const lastErase = useRef<{ x: number; y: number } | null>(null);
  const eraseAt = useCallback(
    (x: number, y: number) => {
      const r = eraserR;
      // Hızlı sürüklemede aradaki noktaları atlamamak için önceki konumdan buraya kadar tara
      const from = lastErase.current ?? { x, y };
      const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / 6));
      const found = new Set<string>();
      for (let k = 0; k <= steps; k++) {
        const px = from.x + ((x - from.x) * k) / steps;
        const py = from.y + ((y - from.y) * k) / steps;
        for (const i of pageItems) if (!found.has(i.id) && hits(i, px, py, r)) found.add(i.id);
      }
      lastErase.current = { x, y };
      if (found.size) setErasing((s) => new Set([...s, ...found]));
    },
    [pageItems, eraserR],
  );

  function onDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (!canDraw) return;
    const { x, y } = toBoard(e);
    if (tool === "text") {
      // Tarayıcı varsayılanı odağı yüzeye çekip yeni yazı kutusunu hemen kapatmasın
      e.preventDefault();
      // Açık bir yazı kutusu varsa önce o kaydedilir
      (document.activeElement as HTMLElement | null)?.blur();
      setTextAt({ x, y });
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (tool === "eraser") {
      setErasing(new Set());
      lastErase.current = null;
      eraseAt(x, y);
      return;
    }
    const kind = tool as BoardKind;
    const pts = kind === "pen" || kind === "highlighter" ? [x, y] : [x, y, x, y];
    setDrawing({ ...base(kind), color: activeColor, size, points: pts });
  }

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const { x, y } = toBoard(e);
    const now = performance.now();
    if (now - lastCursor.current > 50) {
      lastCursor.current = now;
      board.cursor({ doc, page, x, y });
    }
    if (tool === "eraser") setEraserAt({ x, y });
    if (!canDraw) return;
    if (tool === "eraser" && e.buttons & 1) return eraseAt(x, y);
    if (!drawing) return;
    let next: BoardItem;
    if (drawing.kind === "pen" || drawing.kind === "highlighter") {
      const p = drawing.points;
      if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) < 1.5) return;
      if (p.length >= 5998) return;
      next = { ...drawing, points: [...p, x, y] };
    } else {
      let x2 = x;
      let y2 = y;
      // Shift: kare / daire / 45° çizgi
      if (e.shiftKey) {
        const dx = x - drawing.points[0];
        const dy = y - drawing.points[1];
        if (drawing.kind === "rect" || drawing.kind === "ellipse") {
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          x2 = drawing.points[0] + Math.sign(dx || 1) * d;
          y2 = drawing.points[1] + Math.sign(dy || 1) * d;
        } else {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(dx, dy);
          x2 = drawing.points[0] + Math.cos(ang) * len;
          y2 = drawing.points[1] + Math.sin(ang) * len;
        }
      }
      next = { ...drawing, points: [drawing.points[0], drawing.points[1], x2, y2] };
    }
    setDrawing(next);
    if (now - lastDraft.current > 45) {
      lastDraft.current = now;
      board.draft(next);
    }
  }

  function onUp() {
    if (tool === "eraser") {
      lastErase.current = null;
      const ids = erasing;
      if (ids.size) void board.remove(items.filter((i) => ids.has(i.id))).finally(() => setErasing(new Set()));
      return;
    }
    if (!drawing) return;
    const d = drawing;
    setDrawing(null);
    const p = d.points;
    const tiny = d.kind !== "pen" && d.kind !== "highlighter" && Math.hypot(p[2] - p[0], p[3] - p[1]) < 4;
    if (!tiny) void board.add(d);
  }

  // Klavye kısayolları
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!canDraw) return;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void (e.shiftKey ? board.redo() : board.undo());
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        void board.redo();
        return;
      }
      if (mod || e.altKey) return;
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t) setTool(t.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [board, canDraw]);

  // PNG olarak indir (belgede: PDF sayfası + çizimler)
  const exportPng = useCallback(async () => {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("width", String(W));
    clone.setAttribute("height", String(H));
    clone.querySelectorAll("[data-ui]").forEach((n) => n.remove());
    const font = getComputedStyle(document.body).fontFamily;
    clone.querySelectorAll("text").forEach((t) => (t.style.fontFamily = font));
    const xml = new XMLSerializer().serializeToString(clone);
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    const under = surface.exportUnder?.();
    if (under) ctx.drawImage(under, 0, 0, W, H);
    ctx.drawImage(img, 0, 0);
    canvas.toBlob((b) => {
      if (!b) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = `${surface.exportName}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
    setMenu(false);
  }, [W, H, surface]);

  const cursorList = Object.entries(board.cursors).filter(([, c]) => c.doc === doc && c.page === page);
  const othersHere = new Set(cursorList.map(([id]) => id));

  // Yazı kutusunun ekrandaki yeri (yüzde)
  const textBox = textAt && { left: `${(textAt.x / W) * 100}%`, top: `${(textAt.y / H) * 100}%` };
  const ready = board.loaded && surface.ready;

  /** Renk ve kalınlık seçimi (masaüstünde çubukta, telefonda açılır pencerede) */
  const palette = (
    <>
            {(tool === "highlighter" ? BOARD_HIGHLIGHTS : BOARD_COLORS).map((c) => {
              const on = c === activeColor;
              return (
                <button
                  key={c}
                  onClick={() => (tool === "highlighter" ? setHlColor(c) : setColor(c))}
                  aria-label={`Renk ${c}`}
                  aria-pressed={on}
                  className={cn("grid size-8 place-items-center rounded-lg transition", on ? "bg-panel-3" : "hover:bg-panel-3/60")}
                >
                  <span
                    className={cn("size-[18px] rounded-full transition-transform", on && "scale-110")}
                    style={{ background: c, boxShadow: on ? `0 0 0 2px #10131a, 0 0 0 4px ${c}` : "inset 0 0 0 1px rgba(255,255,255,0.15)" }}
                  />
                </button>
              );
            })}
            <span className="mx-0.5 h-5 w-px bg-line" />
            {sizes.map((s, i) => {
              const on = s === size;
              const dot = tool === "text" ? null : Math.max(4, Math.min(16, s * (tool === "highlighter" ? 0.45 : 1.1)));
              return (
                <button
                  key={s}
                  onClick={() => setSizeIdx((v) => ({ ...v, [sizeKey]: i }))}
                  aria-label={`Kalınlık ${i + 1}`}
                  aria-pressed={on}
                  className={cn("grid size-8 place-items-center rounded-lg transition", on ? "bg-panel-3" : "hover:bg-panel-3/60")}
                >
                  {dot ? (
                    <span className="rounded-full bg-fg-2" style={{ width: dot, height: dot }} />
                  ) : (
                    <span className="font-semibold text-fg-2" style={{ fontSize: 10 + i * 3 }}>
                      A
                    </span>
                  )}
                </button>
              );
            })}
    </>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-ink">
      {header}

      {/* Üst çubuk */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line-soft px-3 py-2 sm:px-4">
        <div className={cn("relative flex items-center gap-0.5 rounded-xl border border-line bg-panel p-1", !canDraw && "pointer-events-none opacity-40")}>
          {TOOLS.map(({ id, icon: Icon, label, key }) => (
            <button
              key={id}
              onClick={() => setTool(id)}
              title={`${label} (${key.toUpperCase()})`}
              aria-label={label}
              aria-pressed={tool === id}
              className={cn(
                "grid size-8 place-items-center rounded-lg transition",
                tool === id ? "bg-focus/15 text-focus" : "text-fg-2 hover:bg-panel-3 hover:text-fg",
              )}
            >
              <Icon className="size-[17px]" />
            </button>
          ))}
          {tool !== "eraser" && (
            <div ref={paletteRef} className="sm:hidden">
              <button
                onClick={() => setPaletteOpen((v) => !v)}
                aria-label="Renk ve kalınlık"
                aria-expanded={paletteOpen}
                className={cn("grid size-8 place-items-center rounded-lg transition", paletteOpen ? "bg-panel-3" : "hover:bg-panel-3")}
              >
                <span
                  className="grid size-[20px] place-items-center rounded-full"
                  style={{ background: activeColor, boxShadow: "0 0 0 2px #10131a, 0 0 0 3.5px rgba(255,255,255,0.35)" }}
                >
                  <span className="rounded-full bg-white/80" style={{ width: Math.max(3, Math.min(9, size * 0.6)), height: Math.max(3, Math.min(9, size * 0.6)) }} />
                </span>
              </button>
              {paletteOpen && (
                <div className="absolute left-0 top-full z-30 mt-2 flex w-max max-w-[calc(100vw-1.5rem)] animate-pop flex-wrap items-center gap-1 rounded-xl border border-line bg-panel-2 p-1.5 shadow-2xl">
                  {palette}
                </div>
              )}
            </div>
          )}
        </div>

        {tool !== "eraser" && (
          <div className={cn("hidden items-center gap-1 rounded-xl border border-line bg-panel p-1 sm:flex", !canDraw && "pointer-events-none opacity-40")}>
            {palette}
          </div>
        )}

        <div className="flex items-center gap-0.5 rounded-xl border border-line bg-panel p-1">
          <button
            onClick={() => void board.undo()}
            disabled={!canDraw || !board.canUndo}
            title="Geri al (Ctrl+Z)"
            aria-label="Geri al"
            className="grid size-8 place-items-center rounded-lg text-fg-2 transition hover:bg-panel-3 hover:text-fg disabled:opacity-30"
          >
            <Undo2 className="size-[17px]" />
          </button>
          <button
            onClick={() => void board.redo()}
            disabled={!canDraw || !board.canRedo}
            title="Yinele (Ctrl+Shift+Z)"
            aria-label="Yinele"
            className="grid size-8 place-items-center rounded-lg text-fg-2 transition hover:bg-panel-3 hover:text-fg disabled:opacity-30"
          >
            <Redo2 className="size-[17px]" />
          </button>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {controls}
          <div ref={menuRef} className="relative">
            <button
              onClick={() => setMenu((v) => !v)}
              aria-label="Seçenekler"
              className="grid size-10 place-items-center rounded-xl border border-line bg-panel text-fg-2 hover:text-fg"
            >
              <MoreHorizontal className="size-[18px]" />
            </button>
            {menu && (
              <div className="absolute right-0 top-full z-30 mt-2 w-64 animate-pop rounded-xl border border-line bg-panel-2 p-1.5 shadow-2xl">
                {paper && (
                  <>
                    <p className="px-2.5 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-faint">Arka plan</p>
                    <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                      {(
                        [
                          ["plain", "Düz"],
                          ["grid", "Kareli"],
                          ["dots", "Noktalı"],
                        ] as [Background, string][]
                      ).map(([v, l]) => (
                        <button
                          key={v}
                          onClick={() => changeBg(v)}
                          className={cn(
                            "rounded-lg px-2 py-1.5 text-[12.5px] transition",
                            bg === v ? "bg-focus/15 text-focus" : "text-fg-2 hover:bg-panel-3",
                          )}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                    <div className="my-1 h-px bg-line-soft" />
                  </>
                )}
                {renderMenu({ close: () => setMenu(false), exportPng })}
              </div>
            )}
          </div>
        </div>
      </div>

      {!canDraw && (
        <div className="flex items-center justify-center gap-2 bg-warn/10 px-4 py-1.5 text-[12.5px] text-warn">
          <Lock className="size-3.5" /> Çizim kilitli: şu an yalnızca oda sahibi ve moderatörler çizebilir.
        </div>
      )}

      {/* Yüzey */}
      <div className="relative min-h-0 flex-1 p-3 sm:p-5">
        {paper && rotateHint && (
          <div className="pointer-events-auto absolute inset-x-3 bottom-3 z-10 flex animate-pop items-center gap-2.5 rounded-xl border border-line bg-panel-2/95 px-3 py-2 text-[12.5px] text-fg-2 shadow-xl backdrop-blur">
            <Smartphone className="size-4 shrink-0 rotate-90 text-info" />
            <span className="flex-1">Daha büyük tahta için telefonunu yan çevir.</span>
            <button onClick={dismissRotate} aria-label="İpucunu kapat" className="grid size-7 place-items-center rounded-md text-muted hover:text-fg">
              <X className="size-4" />
            </button>
          </div>
        )}
        <div
          ref={areaRef}
          className={cn("size-full", surface.fit === "width" ? "scroll-thin overflow-y-auto" : "grid place-items-center")}
        >
          {!ready ? (
            <div className="grid size-full place-items-center">
              <div className="size-6 animate-spin rounded-full border-2 border-line border-t-focus" />
            </div>
          ) : (
            <div
              className={cn("relative rounded-xl shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]", surface.fit === "width" && "mx-auto")}
              style={{ width: fit.w, height: fit.h }}
            >
              {surface.under && <div className="absolute inset-0 overflow-hidden rounded-xl bg-white">{surface.under}</div>}
              <svg
                ref={svgRef}
                viewBox={`0 0 ${W} ${H}`}
                className={cn(
                  "absolute inset-0 size-full touch-none select-none rounded-xl",
                  !surface.under && "bg-white",
                  canDraw ? (tool === "eraser" ? "cursor-none" : tool === "text" ? "cursor-text" : "cursor-crosshair") : "cursor-default",
                )}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
                onPointerLeave={() => {
                  setEraserAt(null);
                  board.cursor(null);
                }}
              >
                {paper && (
                  <>
                    <defs>
                      <pattern id="wb-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                        <path d="M40 0H0V40" fill="none" stroke="#e3e6ee" strokeWidth="1.5" />
                      </pattern>
                      <pattern id="wb-dots" width="32" height="32" patternUnits="userSpaceOnUse">
                        <circle cx="16" cy="16" r="1.8" fill="#d0d5df" />
                      </pattern>
                    </defs>
                    <rect width={W} height={H} fill="#ffffff" />
                    {bg !== "plain" && <rect width={W} height={H} fill={`url(#wb-${bg})`} />}
                  </>
                )}

                {pageItems.map((i) => (
                  <ItemShape key={i.id} item={i} />
                ))}
                {pageDrafts.map((d) => (
                  <ItemShape key={`d-${d.id}`} item={d} ghost />
                ))}
                {drawing && <ItemShape item={drawing} />}

                {/* Silgi imleci */}
                {tool === "eraser" && eraserAt && canDraw && (
                  <circle
                    data-ui
                    cx={eraserAt.x}
                    cy={eraserAt.y}
                    r={eraserR}
                    fill="rgba(229,72,77,0.08)"
                    stroke="#e5484d"
                    strokeWidth={2 / (scale || 1)}
                  />
                )}

                {/* Diğerlerinin imleçleri */}
                {cursorList.map(([id, c]) => {
                  const m = byId.get(id);
                  if (!m || id === me.id) return null;
                  const col = colorFor(id);
                  return (
                    <g
                      data-ui
                      key={id}
                      transform={`translate(${c.x} ${c.y}) scale(${scale > 0 ? 0.85 / scale : 1})`}
                      style={{ transition: "transform 80ms linear" }}
                    >
                      <path d="M0 0 L0 26 L7 20 L12 31 L17 29 L12 18 L21 18 Z" fill={col} stroke="#fff" strokeWidth={2} strokeLinejoin="round" />
                      <g transform="translate(18 30)">
                        <rect height={26} width={m.nickname.length * 9.5 + 18} rx={8} fill={col} />
                        <text x={9} y={18} fontSize={15} fontWeight={600} fill="#0a0c11" style={{ fontFamily: "var(--font-sans)" }}>
                          {m.nickname}
                        </text>
                      </g>
                    </g>
                  );
                })}
              </svg>

              {/* Yazı kutusu */}
              {textAt && textBox && (
                <textarea
                  autoFocus
                  value={textValue}
                  onChange={(e) => setTextValue(e.target.value.slice(0, BOARD_TEXT_MAX))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      commitText();
                    } else if (e.key === "Escape") {
                      setTextAt(null);
                      setTextValue("");
                    }
                  }}
                  onBlur={commitText}
                  placeholder="Yaz, Enter ile ekle"
                  rows={Math.max(1, textValue.split("\n").length)}
                  className="absolute z-10 min-w-40 resize-none rounded-md border-2 border-dashed border-focus/70 bg-white/90 px-1 py-0.5 font-medium leading-[1.25] text-[#1b1f2a] outline-hidden placeholder:text-[#9aa1b2]"
                  style={{
                    left: textBox.left,
                    top: textBox.top,
                    color,
                    fontSize: TEXT_SIZES[Math.min(sizeIdx.text ?? 1, TEXT_SIZES.length - 1)] * scale,
                  }}
                />
              )}

              {/* Bu sayfada kimler var */}
              {othersHere.size > 0 && (
                <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/70 py-1 pl-1 pr-3 text-[12px] text-white backdrop-blur">
                  <div className="flex -space-x-1.5">
                    {[...othersHere].slice(0, 4).map((id) => {
                      const m = byId.get(id);
                      if (!m) return null;
                      return (
                        <span
                          key={id}
                          className="grid size-6 place-items-center rounded-full border-2 border-black/70 text-[10px] font-bold text-[#0a0c11]"
                          style={{ background: colorFor(id) }}
                        >
                          {m.nickname[0]?.toLocaleUpperCase("tr")}
                        </span>
                      );
                    })}
                  </div>
                  {othersHere.size} kişi bu sayfada
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function MenuBtn({
  icon: Icon,
  children,
  onClick,
  danger,
}: {
  icon: typeof Lock;
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition",
        danger ? "text-danger hover:bg-danger/10" : "text-fg-2 hover:bg-panel-3 hover:text-fg",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {children}
    </button>
  );
}

export function NavGroup({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-0.5 rounded-xl border border-line bg-panel p-1">{children}</div>;
}

export function NavBtn({
  icon: Icon,
  label,
  onClick,
  disabled,
  active,
}: {
  icon: typeof Lock;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "grid size-8 place-items-center rounded-lg transition disabled:opacity-30",
        active ? "bg-focus/15 text-focus" : "text-fg-2 hover:bg-panel-3 hover:text-fg",
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}
