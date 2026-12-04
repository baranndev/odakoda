"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Crown,
  Download,
  FileDown,
  FileText,
  Hash,
  Lock,
  LockOpen,
  Presentation,
  Shrink,
  Trash2,
  Undo2,
  XCircle,
} from "lucide-react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { Button } from "../ui";
import { DrawCanvas, MenuBtn, NavBtn, NavGroup } from "./DrawCanvas";
import type { BoardController } from "@/lib/client/useBoard";
import { formatBytes } from "@/lib/client/session";
import { BOARD_W, DOC_MAX_H, canModerate, type Attachment, type DocState, type Member } from "@/lib/shared/types";

// ---------- pdf.js (yalnızca gerektiğinde yüklenir) ----------

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;
function loadPdfjs() {
  if (!pdfjsPromise)
    pdfjsPromise = import("pdfjs-dist").then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      return m;
    });
  return pdfjsPromise;
}

/** PDF sayfasını, kendi ekran genişliğine göre keskin çizer. */
function PdfPage({
  pdf,
  page,
  canvasRef,
}: {
  pdf: PDFDocumentProxy;
  page: number;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [rendering, setRendering] = useState(true);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout>;
    setWidth(Math.round(el.clientWidth));
    const ro = new ResizeObserver(([e]) => {
      clearTimeout(t);
      t = setTimeout(() => setWidth(Math.round(e.contentRect.width)), 120);
    });
    ro.observe(el);
    return () => (ro.disconnect(), clearTimeout(t));
  }, []);

  useEffect(() => {
    if (!width) return;
    let task: RenderTask | null = null;
    let alive = true;
    setRendering(true);
    void (async () => {
      const p = await pdf.getPage(page + 1);
      if (!alive) return;
      const base = p.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const scale = Math.min((width * dpr) / base.width, 4096 / base.width);
      const viewport = p.getViewport({ scale });
      // Yeni sayfayı ekrandakinin üstüne değil, arka planda hazırlayıp tek seferde değiştir
      const off = document.createElement("canvas");
      off.width = Math.floor(viewport.width);
      off.height = Math.floor(viewport.height);
      // "print" amacı requestAnimationFrame beklemez: sekme arka plandayken de sayfa hazırlanır
      task = p.render({ canvas: off, canvasContext: off.getContext("2d")!, viewport, intent: "print" });
      try {
        await task.promise;
      } catch {
        return;
      }
      const c = canvasRef.current;
      if (!alive || !c) return;
      c.width = off.width;
      c.height = off.height;
      c.getContext("2d")!.drawImage(off, 0, 0);
      setRendering(false);
    })();
    return () => {
      alive = false;
      task?.cancel();
    };
  }, [pdf, page, width, canvasRef]);

  return (
    <div ref={boxRef} className="relative size-full">
      <canvas ref={canvasRef} className="size-full" />
      {rendering && (
        <div className="absolute inset-0 grid place-items-center bg-white/60">
          <div className="size-6 animate-spin rounded-full border-2 border-[#d0d5df] border-t-focus" />
        </div>
      )}
    </div>
  );
}

// ---------- Belge sahnesi ----------

export function DocStage({
  doc,
  board,
  me,
  members,
  call,
  toast,
  pdfs,
  onPresent,
  onGoChat,
  onClearRequest,
}: {
  doc: DocState | null;
  board: BoardController;
  me: Member;
  members: Member[];
  call: <T = unknown>(event: string, payload?: unknown) => Promise<{ ok: true; data?: T } | { ok: false; error: string }>;
  toast: (text: string, tone?: "error" | "ok") => void;
  /** Odada paylaşılmış PDF'ler (boş sahnede seçmek için) */
  pdfs: Attachment[];
  onPresent: (a: Attachment) => void;
  onGoChat: () => void;
  onClearRequest: (page: number, doc: string) => void;
}) {
  if (!doc) return <EmptyStage pdfs={pdfs} onPresent={onPresent} onGoChat={onGoChat} />;
  return (
    <ActiveDoc
      key={doc.attachmentId}
      doc={doc}
      board={board}
      me={me}
      members={members}
      call={call}
      toast={toast}
      onClearRequest={onClearRequest}
    />
  );
}

function ActiveDoc({
  doc,
  board,
  me,
  members,
  call,
  toast,
  onClearRequest,
}: {
  doc: DocState;
  board: BoardController;
  me: Member;
  members: Member[];
  call: <T = unknown>(event: string, payload?: unknown) => Promise<{ ok: true; data?: T } | { ok: false; error: string }>;
  toast: (text: string, tone?: "error" | "ok") => void;
  onClearRequest: (page: number, doc: string) => void;
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [following, setFollowing] = useState(true);
  const [localPage, setLocalPage] = useState(doc.page);
  const [aspect, setAspect] = useState<number | null>(null);
  const [fit, setFit] = useState<"page" | "width">("page");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isController = doc.presenterId === me.id || canModerate(me.role);
  const presenter = members.find((m) => m.id === doc.presenterId);
  const numPages = pdf?.numPages ?? 0;
  const viewPage = Math.min(following ? doc.page : localPage, Math.max(0, numPages - 1));

  // Sığdırma tercihi bu tarayıcıda hatırlansın
  useEffect(() => {
    try {
      const v = localStorage.getItem("odakoda:doc-fit");
      if (v === "page" || v === "width") setFit(v);
    } catch {}
  }, []);
  const changeFit = (v: "page" | "width") => {
    setFit(v);
    try {
      localStorage.setItem("odakoda:doc-fit", v);
    } catch {}
  };

  // PDF'i yükle
  useEffect(() => {
    let alive = true;
    let loaded: PDFDocumentProxy | null = null;
    setPdf(null);
    setError("");
    void (async () => {
      try {
        const pdfjs = await loadPdfjs();
        loaded = await pdfjs.getDocument({ url: doc.url }).promise;
        if (alive) setPdf(loaded);
        else void loaded.loadingTask.destroy();
      } catch {
        if (alive) setError("Belge açılamadı. Dosya bozuk ya da silinmiş olabilir.");
      }
    })();
    return () => {
      alive = false;
      void loaded?.loadingTask.destroy();
    };
  }, [doc.url]);

  // Gösterilen sayfanın oranı (çizim yüzeyinin yüksekliği buna göre)
  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    void pdf.getPage(viewPage + 1).then((p) => {
      const v = p.getViewport({ scale: 1 });
      if (alive) setAspect(v.height / v.width);
    });
    return () => void (alive = false);
  }, [pdf, viewPage]);

  const H = aspect ? Math.min(DOC_MAX_H, Math.round(BOARD_W * aspect)) : Math.round(BOARD_W * 1.414);

  const goTo = useCallback(
    async (p: number) => {
      const target = Math.max(0, Math.min(numPages - 1, p));
      if (isController && following) {
        const res = await call("doc:page", { page: target });
        if (!res.ok) toast(res.error);
      } else {
        setFollowing(false);
        setLocalPage(target);
      }
    },
    [numPages, isController, following, call, toast],
  );

  // Ok tuşlarıyla sayfa çevir
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") void goTo(viewPage + 1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") void goTo(viewPage - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, viewPage]);

  const docAction = async (event: string, okText?: string) => {
    const res = await call(event);
    if (!res.ok) toast(res.error);
    else if (okText) toast(okText, "ok");
  };

  const header = (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line-soft bg-panel/60 px-3 py-2 sm:px-4">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-danger/15">
        <FileText className="size-4 text-danger" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-semibold">{doc.filename}</p>
        <p className="flex items-center gap-1.5 text-[12px] text-muted">
          <span className="size-1.5 animate-pulse rounded-full bg-break" />
          {doc.presenterId === me.id ? "Sen sunuyorsun" : `${presenter?.nickname ?? "Biri"} sunuyor`}
          {numPages > 0 && <span className="text-faint">· {numPages} sayfa</span>}
        </p>
      </div>
      {following ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-break/30 bg-break/10 px-2.5 py-1 text-[12px] font-medium text-break">
          <Presentation className="size-3.5" />
          {isController ? "Herkes seninle aynı sayfada" : "Sunumu takip ediyorsun"}
        </span>
      ) : (
        <button
          onClick={() => setFollowing(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-warn/40 bg-warn/10 px-2.5 py-1 text-[12px] font-medium text-warn transition hover:bg-warn/20"
        >
          <Undo2 className="size-3.5" /> Sunuma dön · {doc.page + 1}. sayfa
        </button>
      )}
    </div>
  );

  if (error)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {header}
        <div className="grid flex-1 place-items-center p-6 text-center">
          <div>
            <XCircle className="mx-auto size-10 text-danger" />
            <p className="mt-3 font-semibold">{error}</p>
            {isController && (
              <Button variant="secondary" className="mt-4" onClick={() => void docAction("doc:close")}>
                Belgeyi sahneden kaldır
              </Button>
            )}
          </div>
        </div>
      </div>
    );

  return (
    <DrawCanvas
      board={board}
      me={me}
      members={members}
      header={header}
      surface={{
        doc: doc.attachmentId,
        page: viewPage,
        W: BOARD_W,
        H,
        fit,
        exportName: `${doc.filename.replace(/\.pdf$/i, "")}-sayfa-${viewPage + 1}`,
        ready: !!pdf && aspect !== null,
        under: pdf ? <PdfPage pdf={pdf} page={viewPage} canvasRef={canvasRef} /> : null,
        exportUnder: () => canvasRef.current,
      }}
      controls={
        <>
          <NavGroup>
            <NavBtn icon={Shrink} label="Sayfaya sığdır" active={fit === "page"} onClick={() => changeFit("page")} />
            <NavBtn icon={ArrowLeftRight} label="Genişliğe sığdır" active={fit === "width"} onClick={() => changeFit("width")} />
          </NavGroup>
          <NavGroup>
            <NavBtn icon={ChevronLeft} label="Önceki sayfa" onClick={() => void goTo(viewPage - 1)} disabled={viewPage === 0} />
            <span className="min-w-16 text-center font-mono text-[12.5px] tabular-nums text-fg-2">
              {numPages ? `${viewPage + 1} / ${numPages}` : "…"}
            </span>
            <NavBtn
              icon={ChevronRight}
              label="Sonraki sayfa"
              onClick={() => void goTo(viewPage + 1)}
              disabled={!numPages || viewPage >= numPages - 1}
            />
          </NavGroup>
        </>
      }
      menu={({ close, exportPng }) => (
        <>
          <MenuBtn icon={Download} onClick={exportPng}>
            Bu sayfayı çizimlerle PNG indir
          </MenuBtn>
          <a
            href={`${doc.url}?download=1`}
            onClick={close}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-fg-2 transition hover:bg-panel-3 hover:text-fg"
          >
            <FileDown className="size-4 shrink-0" /> Orijinal PDF’i indir
          </a>
          {canModerate(me.role) && doc.presenterId !== me.id && (
            <MenuBtn icon={Crown} onClick={() => (close(), void docAction("doc:takeover", "Sunum artık sende."))}>
              Sunumu devral
            </MenuBtn>
          )}
          {canModerate(me.role) && (
            <>
              <MenuBtn icon={board.locked ? LockOpen : Lock} onClick={() => (close(), void board.setLock(!board.locked))}>
                {board.locked ? "Çizimi herkese aç" : "Çizimi kilitle (yalnızca modlar)"}
              </MenuBtn>
              <MenuBtn icon={Trash2} danger onClick={() => (close(), onClearRequest(viewPage, doc.attachmentId))}>
                Bu sayfadaki çizimleri temizle
              </MenuBtn>
            </>
          )}
          {isController && (
            <MenuBtn icon={XCircle} danger onClick={() => (close(), void docAction("doc:close"))}>
              Belgeyi sahneden kaldır
            </MenuBtn>
          )}
        </>
      )}
    />
  );
}

// ---------- Boş sahne ----------

function EmptyStage({ pdfs, onPresent, onGoChat }: { pdfs: Attachment[]; onPresent: (a: Attachment) => void; onGoChat: () => void }) {
  const unique = useMemo(() => [...new Map(pdfs.map((p) => [p.id, p])).values()].reverse(), [pdfs]);
  return (
    <div className="scroll-thin flex min-h-0 flex-1 flex-col items-center overflow-y-auto p-6">
      <div className="my-auto w-full max-w-lg animate-fade-up text-center">
        <span className="relative mx-auto grid size-16 place-items-center rounded-2xl border border-focus/25 bg-focus/10">
          <Presentation className="size-7 text-focus" />
        </span>
        <h3 className="mt-5 text-2xl font-bold tracking-tight">Ortak belge</h3>
        <p className="mx-auto mt-2 max-w-md text-pretty text-[14.5px] leading-relaxed text-fg-2">
          Bir PDF’i sahneye al: herkes aynı sayfayı görür, sunan kişi sayfa çevirdikçe herkeste değişir. Sayfanın üstüne birlikte
          çizip işaretleyebilirsiniz.
        </p>

        {unique.length > 0 ? (
          <div className="mt-7 text-left">
            <p className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">Odada paylaşılan PDF’ler</p>
            <ul className="space-y-2">
              {unique.map((a) => (
                <li key={a.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 p-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-danger/15">
                    <FileText className="size-5 text-danger" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{a.filename}</span>
                    <span className="text-[12px] text-muted">PDF · {formatBytes(a.size)}</span>
                  </span>
                  <Button variant="primary" size="sm" onClick={() => onPresent(a)}>
                    <Presentation className="size-4" /> Sahnede aç
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mt-7 rounded-2xl border border-line-soft bg-panel/60 p-5 text-left">
            <ol className="space-y-3 text-[13.5px] text-fg-2">
              {[
                "Bir metin kanalına PDF yükle (en fazla 50 MB).",
                "Mesajdaki PDF kartında “Sahnede aç”a bas.",
                "Sayfayı çevir, üstüne çiz; herkes seni takip eder.",
              ].map((t, i) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line bg-panel-3 font-mono text-[12px]">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{t}</span>
                </li>
              ))}
            </ol>
            <Button variant="secondary" className="mt-5 w-full" onClick={onGoChat}>
              <Hash className="size-4" /> Metin kanalına git
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

