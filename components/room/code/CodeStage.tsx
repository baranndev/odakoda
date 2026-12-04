"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Braces,
  Check,
  Eye,
  FilePlus2,
  Loader2,
  Lock,
  LockOpen,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  TerminalSquare,
  Trash2,
  X,
} from "lucide-react";
import { Button, cn } from "../../ui";
import { CodeEditor } from "./CodeEditor";
import { CodeRunner, buildPreview, type OutStream, type RunnerEvent } from "./runner";
import { REMOTE, memberColor, totalChars, useCodeDoc } from "@/lib/client/useCodeDoc";
import {
  AI_QUESTION_MAX,
  canModerate,
  type Member,
} from "@/lib/shared/types";
import { CODE_LIMITS, LANG_LABEL, TEMPLATES, cleanFileName, langOf, runnable, type CodeFile, type CodeLang } from "@/lib/shared/code";

type Call = <T = unknown>(event: string, payload?: unknown) => Promise<{ ok: true; data?: T } | { ok: false; error: string }>;
type Confirm = (opts: { title: string; text: string; label: string; run: () => void }) => void;

interface Props {
  me: Member;
  members: Member[];
  call: Call;
  emit: (event: string, payload: unknown) => void;
  subscribe: (event: string, fn: (...args: any[]) => void) => () => void;
  toast: (text: string, tone?: "error" | "ok") => void;
  confirm: Confirm;
  /** Asistan kullanılabiliyorsa: soruyu asistana taslak olarak gönderir */
  onAskAi?: (question: string) => void;
}

interface Chunk {
  stream: OutStream | "preview-error" | "preview-log" | "image";
  text: string;
}

const LANG_DOT: Record<CodeLang, string> = {
  python: "bg-[#5b8cff]",
  javascript: "bg-[#ffc145]",
  typescript: "bg-[#2f80ed]",
  html: "bg-[#ff7a45]",
  css: "bg-[#c77dff]",
  text: "bg-faint",
};

const FENCE: Record<CodeLang, string> = {
  python: "python",
  javascript: "js",
  typescript: "ts",
  html: "html",
  css: "css",
  text: "",
};

export function CodeStage({ me, members, call, emit, subscribe, toast, confirm, onAskAi }: Props) {
  const code = useCodeDoc({ call, subscribe, emit, me, members, toast });
  const isMod = canModerate(me.role);
  const readOnly = code.locked && !isMod;

  const [activeId, setActiveId] = useState<string | null>(null);
  const active = code.files.find((f) => f.id === activeId) ?? code.files[0] ?? null;
  const lang = active ? langOf(active.name) : "text";

  // Çıktı
  const [out, setOut] = useState<Chunk[]>([]);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; ms?: number; file: string } | null>(null);
  const [stdin, setStdin] = useState("");
  const [panel, setPanel] = useState<"output" | "preview">("output");
  const [preview, setPreview] = useState<{ html: string; file: string; key: number } | null>(null);
  const [live, setLive] = useState(true);
  const [selection, setSelection] = useState("");

  const runner = useRef<CodeRunner | null>(null);
  const runFile = useRef<string>("");
  const outBox = useRef<HTMLDivElement>(null);
  const previewFrame = useRef<HTMLIFrameElement>(null);

  const push = useCallback((stream: Chunk["stream"], text: string) => {
    if (!text) return;
    setOut((o) => {
      const last = o[o.length - 1];
      if (last && last.stream === stream && stream !== "image") return [...o.slice(0, -1), { stream, text: last.text + text }];
      return [...o, { stream, text }];
    });
  }, []);

  useEffect(() => {
    const r = new CodeRunner((e: RunnerEvent) => {
      if (e.type === "out") push(e.stream, e.text);
      else if (e.type === "image") push("image", e.data);
      else if (e.type === "status") setStatus(e.text);
      else if (e.type === "started") setStatus(null);
      else if (e.type === "done") {
        setRunning(false);
        setStatus(null);
        setResult({ ok: e.ok, ms: e.ms, file: runFile.current });
      }
    });
    runner.current = r;
    return () => r.dispose();
  }, [push]);

  // Çıktı eklendikçe en alta kaydır
  useEffect(() => {
    const el = outBox.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [out, result, status]);

  // Önizleme konsolu
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (!previewFrame.current || e.source !== previewFrame.current.contentWindow) return;
      const m = e.data as { __odakoda?: string; level?: string; text?: string };
      if (m?.__odakoda !== "console" || typeof m.text !== "string") return;
      push(m.level === "error" || m.level === "warn" ? "preview-error" : "preview-log", m.text.slice(0, 2000) + "\n");
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [push]);

  const fileTexts = useCallback(
    () => code.files.map((f) => ({ name: f.name, text: code.text(f.id)?.toString() ?? "" })),
    [code],
  );

  /** Bu dosyayı (script src / link href ile) içe alan HTML dosyası */
  const hostHtml = useCallback(
    (f: CodeFile) => {
      const name = f.name.toLowerCase();
      const refs = (html: string) =>
        [...html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)].some((m) => m[1].replace(/^\.\//, "").toLowerCase() === name);
      return code.files.find((x) => langOf(x.name) === "html" && refs(code.text(x.id)?.toString() ?? "")) ?? null;
    },
    [code],
  );

  /** Çalıştırılacak HTML dosyası: etkin dosya HTML ise o; onu içe alan bir HTML varsa o; değilse index.html */
  const htmlEntry = useCallback(
    (f: CodeFile | null) => {
      if (f && langOf(f.name) === "html") return f;
      const host = f && hostHtml(f);
      if (host) return host;
      return code.files.find((x) => x.name.toLowerCase() === "index.html") ?? code.files.find((x) => langOf(x.name) === "html") ?? null;
    },
    [code, hostHtml],
  );

  /** Bu dosya bir web sayfasının parçası mı (HTML, CSS ya da bir HTML'nin içe aldığı JS) */
  const isWebPart = useCallback(
    (f: CodeFile | null) => {
      if (!f) return false;
      const l = langOf(f.name);
      return l === "html" || l === "css" || (l === "javascript" && !!hostHtml(f));
    },
    [hostHtml],
  );

  const refreshPreview = useCallback(
    (f: CodeFile | null, show: boolean) => {
      const entry = htmlEntry(f);
      if (!entry) return false;
      // Önceki önizlemenin konsol satırları gitsin
      setOut((o) => o.filter((c) => c.stream !== "preview-error" && c.stream !== "preview-log"));
      setPreview((p) => ({ html: buildPreview(code.text(entry.id)?.toString() ?? "", fileTexts()), file: entry.name, key: (p?.key ?? 0) + 1 }));
      if (show) setPanel("preview");
      return true;
    },
    [code, fileTexts, htmlEntry],
  );

  const run = useCallback(async () => {
    if (!active) return;
    const l = langOf(active.name);
    if (isWebPart(active)) {
      setOut((o) => o.filter((c) => c.stream !== "preview-error" && c.stream !== "preview-log"));
      if (!refreshPreview(active, true)) toast("Önizleme için bir HTML dosyası (ör. index.html) ekle.");
      return;
    }
    if (!runnable(l)) return toast("Bu dosya çalıştırılamaz. .py, .js, .ts veya .html dosyası seç.");
    let src = code.text(active.id)?.toString() ?? "";
    if (l === "typescript") {
      try {
        const { transform } = await import("sucrase");
        src = transform(src, { transforms: ["typescript"], disableESTransforms: true }).code;
      } catch (e) {
        setOut([{ stream: "stderr", text: `TypeScript çevrilemedi: ${(e as Error).message}\n` }]);
        setResult({ ok: false, file: active.name });
        setPanel("output");
        return;
      }
    }
    setOut([]);
    setResult(null);
    setPanel("output");
    setRunning(true);
    runFile.current = active.name;
    const modules = l === "python" ? fileTexts().filter((f) => langOf(f.name) === "python") : undefined;
    await runner.current?.run({ lang: l === "python" ? "python" : "javascript", entry: active.name, code: src, modules, stdin });
  }, [active, code, fileTexts, refreshPreview, stdin, toast, isWebPart]);

  const stop = useCallback(() => {
    runner.current?.kill("Durduruldu.");
    setStatus(null);
  }, []);

  // Canlı önizleme: kendi düzenlemelerinle HTML/CSS/JS değiştikçe kısa bir gecikmeyle yenile.
  // Başkalarının değişiklikleri önizlemeyi kendiliğinden çalıştırmaz (sekmeyi donduran kod olabilir):
  // onları görmek için yenile'ye ya da Çalıştır'a basılır.
  const liveRefresh = useRef<() => void>(() => {});
  liveRefresh.current = () => {
    const entry = preview && code.files.find((f) => f.name === preview.file);
    if (entry) refreshPreview(entry, false);
  };
  const previewFile = preview?.file ?? null;
  useEffect(() => {
    if (!live || !previewFile || !code.doc) return;
    const doc = code.doc;
    let t: ReturnType<typeof setTimeout> | null = null;
    const on = (_u: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => liveRefresh.current(), 700);
    };
    doc.on("update", on);
    return () => {
      doc.off("update", on);
      if (t) clearTimeout(t);
    };
  }, [live, previewFile, code.doc]);

  /** Önizleme konsolu: her satır ayrı (aynı akıştaki satırlar tek parçada birikir) */
  const previewLogs = useMemo(
    () =>
      out
        .filter((c) => c.stream === "preview-log" || c.stream === "preview-error")
        .flatMap((c) => c.text.split(/\n(?=.)/).map((text) => ({ stream: c.stream, text }))),
    [out],
  );

  // ---------- Asistana sor ----------
  const lastError = useMemo(() => {
    const errs = out.filter((c) => c.stream === "stderr" || c.stream === "preview-error").map((c) => c.text);
    return errs.join("").trim();
  }, [out]);

  const askAi = useCallback(() => {
    if (!onAskAi || !active) return;
    const l = langOf(active.name);
    const full = code.text(active.id)?.toString() ?? "";
    const snippet = selection.trim() ? selection : full;
    const err = result && !result.ok && lastError ? lastError.split("\n").slice(-12).join("\n").slice(-600) : "";
    const head = err
      ? `${LANG_LABEL[l]} kodumu (${active.name}) çalıştırınca hata alıyorum. Nedenini açıkla ve nasıl düzelteceğimi göster.`
      : selection.trim()
        ? `${LANG_LABEL[l]} kodumdaki (${active.name}) bu kısmı açıklar mısın? Hata veya iyileştirilebilecek bir yer varsa söyle.`
        : `${LANG_LABEL[l]} kodumu (${active.name}) inceler misin? Ne yaptığını kısaca açıkla, hata veya iyileştirilebilecek yer varsa söyle.`;
    const errPart = err ? `\n\nHata:\n\`\`\`\n${err}\n\`\`\`` : "";
    const room = AI_QUESTION_MAX - head.length - errPart.length - 30;
    let body = snippet;
    if (body.length > room) body = body.slice(0, Math.max(0, room - 20)) + "\n# …(kısaltıldı)";
    onAskAi(`${head}\n\n\`\`\`${FENCE[l]}\n${body}\n\`\`\`${errPart}`);
  }, [onAskAi, active, code, selection, result, lastError]);

  // ---------- Dosya işlemleri ----------
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);

  const createFile = (raw: string) => {
    const name = cleanFileName(raw);
    if (!name) return toast("Dosya adı uzantıyla bitmeli (ör. main.py, app.js, index.html).");
    const id = code.addFile(name);
    if (id) {
      setActiveId(id);
      setAdding(false);
    }
  };

  const applyTemplate = (key: string) => {
    const t = TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    let first: string | null = null;
    for (const f of t.files) {
      if (code.files.some((x) => x.name.toLowerCase() === f.name.toLowerCase())) continue;
      const id = code.addFile(f.name, f.text);
      if (!id) break;
      first ??= id;
    }
    if (first) setActiveId(first);
    else toast("Bu şablonun dosyaları zaten var.");
    setAdding(false);
  };

  // Kim burada (editörü açık olanlar)
  const [here, setHere] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    const aw = code.awareness;
    if (!aw) return;
    const read = () => {
      const seen = new Map<string, string>();
      aw.getStates().forEach((s, client) => {
        const u = (s as { user?: { memberId?: string; name?: string } }).user;
        if (client === aw.clientID || !u?.memberId || u.memberId === me.id) return;
        seen.set(u.memberId, members.find((m) => m.id === u.memberId)?.nickname ?? u.name ?? "Üye");
      });
      setHere([...seen].map(([id, name]) => ({ id, name })));
    };
    read();
    aw.on("change", read);
    return () => aw.off("change", read);
  }, [code.awareness, members, me.id]);

  const doc = code.doc;
  const ytext = active && doc ? code.text(active.id) : null;
  const web = isWebPart(active);
  const canRun = !!active && (runnable(lang) || (lang === "css" && !!htmlEntry(null)));

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-ink">
      {/* Üst çubuk: dosyalar ve işlemler */}
      <div className="flex shrink-0 items-center gap-2 border-b border-line-soft bg-panel px-2 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {code.files.map((f) => {
            const on = f.id === active?.id;
            const l = langOf(f.name);
            if (renaming === f.id)
              return (
                <NameInput
                  key={f.id}
                  initial={f.name}
                  onCancel={() => setRenaming(null)}
                  onSubmit={(raw) => {
                    const name = cleanFileName(raw);
                    if (!name) return toast("Dosya adı uzantıyla bitmeli (ör. main.py).");
                    if (code.renameFile(f.id, name)) setRenaming(null);
                  }}
                />
              );
            return (
              <div
                key={f.id}
                className={cn(
                  "group/tab flex h-8 shrink-0 items-center gap-1.5 rounded-lg pl-2.5 pr-1 text-[13px] transition",
                  on ? "bg-panel-3 text-fg" : "text-muted hover:bg-panel-3/50 hover:text-fg-2",
                )}
              >
                <button
                  className="flex items-center gap-1.5"
                  onClick={() => setActiveId(f.id)}
                  onDoubleClick={() => !readOnly && setRenaming(f.id)}
                  title={readOnly ? f.name : `${f.name} · yeniden adlandırmak için çift tıkla`}
                >
                  <span className={cn("size-2 rounded-full", LANG_DOT[l])} />
                  <span className="max-w-[140px] truncate font-mono text-[12.5px]">{f.name}</span>
                </button>
                {!readOnly && (
                  <button
                    aria-label={`${f.name} dosyasını sil`}
                    onClick={() =>
                      confirm({
                        title: `${f.name} silinsin mi?`,
                        text: "Dosya odadaki herkes için silinir.",
                        label: "Sil",
                        run: () => code.deleteFile(f.id),
                      })
                    }
                    className={cn(
                      "grid size-5 place-items-center rounded text-faint hover:bg-danger/15 hover:text-danger",
                      on ? "opacity-100" : "opacity-0 group-hover/tab:opacity-100",
                    )}
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            );
          })}
          {!readOnly && code.ready && (
            adding ? (
              <>
                <NameInput initial="" placeholder="ad.py" onCancel={() => setAdding(false)} onSubmit={createFile} />
                <span className="shrink-0 pl-1 text-[11.5px] text-faint">ya da şablon:</span>
                {TEMPLATES.map((t) => (
                  <button
                    key={t.key}
                    // Odak giriş kutusunda kalsın (blur ekleme modunu kapatmasın)
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyTemplate(t.key)}
                    className="h-7 shrink-0 rounded-md border border-line px-2 text-[12px] text-fg-2 hover:border-focus/50 hover:text-fg"
                  >
                    {t.key === "web" ? "Web" : t.label}
                  </button>
                ))}
              </>
            ) : (
              <button
                onClick={() => setAdding(true)}
                className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-panel-3 hover:text-fg"
                aria-label="Yeni dosya"
                title="Yeni dosya"
              >
                <FilePlus2 className="size-4" />
              </button>
            )
          )}
        </div>

        {here.length > 0 && (
          <div className="hidden shrink-0 items-center -space-x-1.5 md:flex" title={`Kod editöründe: ${here.map((h) => h.name).join(", ")}`}>
            {here.slice(0, 4).map((h) => (
              <span
                key={h.id}
                className="grid size-6 place-items-center rounded-full border-2 border-panel text-[10px] font-bold text-ink"
                style={{ background: memberColor(h.id) }}
              >
                {h.name.slice(0, 1).toLocaleUpperCase("tr-TR")}
              </span>
            ))}
          </div>
        )}

        {isMod ? (
          <button
            onClick={() => void code.setLock(!code.locked)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[12.5px] transition",
              code.locked ? "bg-warn/10 text-warn hover:bg-warn/15" : "text-muted hover:bg-panel-3 hover:text-fg",
            )}
            title={code.locked ? "Herkes yazabilsin" : "Yalnızca sen ve moderatörler yazabilsin"}
          >
            {code.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
            <span className="hidden sm:inline">{code.locked ? "Kilitli" : "Kilitle"}</span>
          </button>
        ) : (
          code.locked && (
            <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-warn/10 px-2 text-[12.5px] text-warn" title="Yalnızca oda sahibi ve moderatörler yazabilir">
              <Lock className="size-3.5" /> <span className="hidden sm:inline">Salt okunur</span>
            </span>
          )
        )}

        {onAskAi && active && (
          <Button size="sm" variant="ghost" onClick={askAi} className="shrink-0 px-2 text-info hover:text-info" title="Kodu (ya da seçili kısmı) ve hatayı asistana sor">
            <Sparkles className="size-4" />
            <span className="hidden sm:inline">{result && !result.ok && lastError ? "Hatayı sor" : "Asistana sor"}</span>
          </Button>
        )}

        {running ? (
          <Button size="sm" variant="danger" onClick={stop} className="shrink-0">
            <Square className="size-3.5 fill-current" /> Durdur
          </Button>
        ) : (
          <Button size="sm" variant="primary" onClick={() => void run()} disabled={!canRun} className="shrink-0" title="Çalıştır (Ctrl+Enter)">
            {web ? <Eye className="size-4" /> : <Play className="size-3.5 fill-current" />}
            {web ? "Önizle" : "Çalıştır"}
          </Button>
        )}
      </div>

      {!code.ready ? (
        <div className="grid flex-1 place-items-center text-muted">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : code.files.length === 0 ? (
        <EmptyCode readOnly={readOnly} onTemplate={applyTemplate} onNew={() => setAdding(true)} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Editör */}
          <div className="relative min-h-0 min-w-0 flex-[1.3] border-line-soft lg:flex-[1.4] lg:border-r">
            {ytext && code.awareness && active && (
              <CodeEditor
                key={`${code.gen}:${active.id}`}
                ytext={ytext}
                awareness={code.awareness}
                lang={lang}
                readOnly={readOnly}
                onRun={() => void run()}
                onSelection={setSelection}
                onTooBig={(m) => toast(m)}
                room={() => (doc ? CODE_LIMITS.totalChars - totalChars(doc) : 0)}
              />
            )}
            <span className="pointer-events-none absolute bottom-2 right-3 rounded-md bg-panel/80 px-1.5 py-0.5 text-[11px] text-faint backdrop-blur">
              {LANG_LABEL[lang]}
            </span>
          </div>

          {/* Çıktı / önizleme */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col border-t border-line-soft bg-panel lg:border-t-0">
            <div className="flex shrink-0 items-center gap-1 border-b border-line-soft px-2 py-1">
              <PanelTab on={panel === "output"} onClick={() => setPanel("output")} icon={<TerminalSquare className="size-3.5" />}>
                Çıktı
              </PanelTab>
              {(preview || htmlEntry(null)) && (
                <PanelTab
                  on={panel === "preview"}
                  onClick={() => {
                    if (!preview) refreshPreview(active, true);
                    else setPanel("preview");
                  }}
                  icon={<Eye className="size-3.5" />}
                >
                  Önizleme
                </PanelTab>
              )}
              <span className="flex-1" />
              {panel === "preview" && preview && (
                <>
                  <label className="mr-1 inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-muted">
                    <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} className="accent-[var(--color-focus)]" />
                    Canlı
                  </label>
                  <button
                    onClick={() => refreshPreview(code.files.find((f) => f.name === preview.file) ?? null, true)}
                    className="grid size-7 place-items-center rounded-md text-muted hover:bg-panel-3 hover:text-fg"
                    aria-label="Önizlemeyi yenile"
                  >
                    <RefreshCw className="size-3.5" />
                  </button>
                </>
              )}
              {panel === "output" && out.length > 0 && !running && (
                <button
                  onClick={() => {
                    setOut([]);
                    setResult(null);
                  }}
                  className="grid size-7 place-items-center rounded-md text-muted hover:bg-panel-3 hover:text-fg"
                  aria-label="Çıktıyı temizle"
                  title="Temizle"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>

            {panel === "preview" && preview ? (
              <iframe
                ref={previewFrame}
                key={preview.key}
                title={`${preview.file} önizlemesi`}
                sandbox="allow-scripts allow-modals"
                srcDoc={preview.html}
                className="min-h-0 flex-1 bg-white"
              />
            ) : null}
            {panel === "preview" && preview && previewLogs.length > 0 && (
              <div className="max-h-28 shrink-0 overflow-auto border-t border-line-soft px-3 py-1.5 font-mono text-[12px] leading-relaxed">
                {previewLogs.slice(-40).map((c, i) => (
                  <pre key={i} className={cn("whitespace-pre-wrap break-words", c.stream === "preview-error" ? "text-danger" : "text-fg-2")}>
                    {c.text.replace(/\n$/, "")}
                  </pre>
                ))}
              </div>
            )}
            {panel === "preview" && preview ? null : (
              <div ref={outBox} className="min-h-0 flex-1 overflow-auto px-3 py-2.5 font-mono text-[12.5px] leading-relaxed">
                {out.length === 0 && !status && !running && !result && (
                  <p className="font-sans text-[12.5px] text-faint">
                    {lang === "python"
                      ? "Çalıştır'a bas: Python tarayıcında çalışır, sunucuya gönderilmez."
                      : lang === "javascript" || lang === "typescript"
                        ? "Çalıştır'a bas: console.log çıktısı burada görünür."
                        : "Kod herkesin kendi tarayıcısında çalışır. Çalıştır: Ctrl+Enter"}
                  </p>
                )}
                {out.map((c, i) =>
                  c.stream === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={i}
                      src={`data:image/png;base64,${c.text}`}
                      alt="Grafik"
                      className="my-2 max-w-full rounded-lg bg-white"
                    />
                  ) : (
                  <pre
                    key={i}
                    className={cn(
                      "whitespace-pre-wrap break-words",
                      c.stream === "stderr" || c.stream === "preview-error"
                        ? "text-danger"
                        : c.stream === "stdin"
                          ? "text-info"
                          : c.stream === "info"
                            ? "font-sans text-warn"
                            : "text-fg",
                    )}
                  >
                    {c.text}
                  </pre>
                  ),
                )}
                {status && (
                  <p className="mt-1 flex items-center gap-2 font-sans text-[12.5px] text-muted">
                    <Loader2 className="size-3.5 animate-spin" /> {status}
                  </p>
                )}
                {running && !status && <span className="inline-block h-3.5 w-1.5 animate-pulse bg-fg-2 align-middle" />}
                {result && (
                  <p className={cn("mt-2 flex items-center gap-1.5 font-sans text-[12px]", result.ok ? "text-break" : "text-danger")}>
                    {result.ok ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                    {result.ok ? "Bitti" : "Hatayla bitti"}
                    {result.ms !== undefined && <span className="text-faint">· {(result.ms / 1000).toFixed(2)} sn</span>}
                    <span className="text-faint">· {result.file}</span>
                  </p>
                )}
              </div>
            )}

            {lang === "python" && panel === "output" && (
              <div className="shrink-0 border-t border-line-soft px-2 py-2">
                <label className="mb-1 block px-1 text-[11.5px] font-medium text-muted">
                  Girdi <span className="font-normal text-faint">· her satır bir input() — yalnızca sende</span>
                </label>
                <textarea
                  value={stdin}
                  onChange={(e) => setStdin(e.target.value)}
                  rows={2}
                  spellCheck={false}
                  placeholder={"Ali\n42"}
                  className="w-full resize-y rounded-lg border border-line bg-ink px-2.5 py-1.5 font-mono text-[12.5px] text-fg outline-none placeholder:text-faint focus:border-focus/60"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PanelTab({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] transition",
        on ? "bg-panel-3 text-fg" : "text-muted hover:text-fg-2",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function NameInput({
  initial,
  placeholder,
  onSubmit,
  onCancel,
}: {
  initial: string;
  placeholder?: string;
  onSubmit: (v: string) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    // Uzantıdan önceki kısmı seç
    const dot = initial.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);
  return (
    <form
      className="shrink-0"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(v);
      }}
    >
      <input
        ref={ref}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => (v.trim() && v !== initial ? onSubmit(v) : onCancel())}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        placeholder={placeholder}
        maxLength={CODE_LIMITS.nameLen}
        spellCheck={false}
        className="h-8 w-36 rounded-lg border border-focus/50 bg-ink px-2 font-mono text-[12.5px] text-fg outline-none"
      />
    </form>
  );
}

function EmptyCode({ readOnly, onTemplate, onNew }: { readOnly: boolean; onTemplate: (key: string) => void; onNew: () => void }) {
  const icons: Record<string, string> = { python: "py", javascript: "js", typescript: "ts", web: "</>" };
  return (
    <div className="grid flex-1 place-items-center overflow-auto p-6">
      <div className="w-full max-w-lg text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-focus/10 text-focus">
          <Braces className="size-6" />
        </span>
        <h3 className="mt-3 text-lg font-semibold">Birlikte kod yazın</h3>
        <p className="mx-auto mt-1 max-w-sm text-[13.5px] leading-relaxed text-muted">
          Odadaki herkes aynı dosyayı aynı anda düzenler, birbirinin imlecini görür. Kod her kişinin kendi tarayıcısında çalışır.
        </p>
        {readOnly ? (
          <p className="mt-5 text-[13px] text-warn">Editör kilitli: dosyaları oda sahibi veya bir moderatör ekleyebilir.</p>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  onClick={() => onTemplate(t.key)}
                  className="group flex flex-col items-center gap-2 rounded-xl border border-line bg-panel px-3 py-3.5 transition hover:-translate-y-0.5 hover:border-focus/50 hover:bg-panel-2"
                >
                  <span className="font-mono text-[15px] font-bold text-focus">{icons[t.key]}</span>
                  <span className="text-[12.5px] text-fg-2">{t.label}</span>
                </button>
              ))}
            </div>
            <button onClick={onNew} className="mt-3 text-[13px] text-muted underline-offset-4 hover:text-fg hover:underline">
              ya da boş bir dosya oluştur
            </button>
          </>
        )}
      </div>
    </div>
  );
}
