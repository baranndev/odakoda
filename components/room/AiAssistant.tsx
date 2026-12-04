"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import {
  AlertTriangle,
  ArrowDown,
  Check,
  Copy,
  Dumbbell,
  Eye,
  EyeOff,
  Hash,
  ImagePlus,
  Lightbulb,
  ListChecks,
  MessageSquareShare,
  Power,
  SendHorizontal,
  ShieldAlert,
  Smile,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { Button, Checkbox, cn } from "../ui";
import { Avatar } from "./bits";
import { Markdown } from "../Markdown";
import { api } from "@/lib/client/session";
import {
  AI_ANSWER_MARK,
  AI_QUESTION_MAX,
  LIMITS,
  canModerate,
  type AiAction,
  type AiItem,
  type AiMode,
  type AiState,
  type Channel,
  type Member,
} from "@/lib/shared/types";

const CONSENT_KEY = "odakoda:ai-consent";
const EXAMPLES = [
  "x² − 5x + 6 = 0 denklemini çöz",
  "Türev nedir, basit bir örnekle anlatır mısın?",
  "Python'da liste ile tuple arasındaki fark ne?",
  "Present perfect tense ne zaman kullanılır?",
];

const ACTION_LABEL: Record<AiAction, string> = {
  ask: "",
  full: "Tam çözüm istedi",
  similar: "Benzer soru istedi",
  simpler: "Daha basit anlatım istedi",
};

const clock = (t: number) => new Date(t).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

/** Görseli tarayıcıda küçültür (en uzun kenar 1600 px, JPEG): hem hızlı gider hem maliyeti düşürür. */
async function shrinkImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Sohbete paylaşırken mesaj sınırına sığdır. */
function shareText(item: AiItem, root?: AiItem) {
  const q = (root?.question || item.question || "(fotoğraftaki soru)").replace(/\s+/g, " ").slice(0, 160);
  const answer = item.answer.replace(AI_ANSWER_MARK, "\n\n**Cevap:**\n");
  const head = `**✨ Odakoda Asistan** · _${q}_\n\n`;
  const max = LIMITS.message;
  const body = head.length + answer.length > max ? answer.slice(0, max - head.length - 40) + "\n\n…(devamı Asistan'da)" : answer;
  return head + body;
}

export function AiAssistant({
  roomId,
  token,
  ai,
  draft,
  onDraftUsed,
  me,
  members,
  textChannels,
  examRunning,
  onToggle,
  onShare,
  toast,
}: {
  roomId: string;
  token: string;
  ai: AiState;
  /** Başka bir araçtan (kod editörü) gelen hazır soru: yazı kutusuna konur, gönderme kullanıcıda */
  draft?: { text: string; seq: number } | null;
  onDraftUsed?: () => void;
  me: Member;
  members: Member[];
  textChannels: Channel[];
  examRunning?: boolean;
  onToggle: (off: boolean) => void;
  onShare: (channelId: string, content: string) => Promise<boolean>;
  toast: (text: string, tone?: "error" | "ok") => void;
}) {
  const [consent, setConsent] = useState<boolean | null>(null);
  const [mode, setMode] = useState<AiMode>("hint");
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const lastTop = useRef(0);

  const draftSeq = useRef(0);
  useEffect(() => {
    if (!draft || draft.seq === draftSeq.current) return;
    draftSeq.current = draft.seq;
    onDraftUsed?.();
    setText(draft.text);
    setMode("full");
    setImage(null);
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(0, 0);
      ta.scrollTop = 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  useEffect(() => {
    try {
      setConsent(localStorage.getItem(CONSENT_KEY) === "1");
    } catch {
      setConsent(false);
    }
  }, []);

  // Yeni parça gelince, kullanıcı yukarı kaydırmadıysa en alta in
  const last = ai.items[ai.items.length - 1];
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [ai.items.length, last?.answer, last?.status]);

  // Formüller ve görseller sonradan yüklenip yüksekliği büyütünce de en altta kal
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const list = listRef.current;
      if (list && stick.current) list.scrollTop = list.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toBottom = () => {
    const el = listRef.current;
    if (!el) return;
    stick.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const isMod = canModerate(me.role);
  const left = Math.max(0, ai.quota - ai.used);
  const blockedReason = examRunning
    ? "Deneme sürüyor: asistan sınav bitene kadar herkes için kapalı."
    : !ai.available
    ? "Asistan bu sunucuda henüz etkin değil."
    : !ai.enabled
      ? "Oda sahibi veya bir moderatör asistanı bu odada kapattı."
      : left === 0
        ? `Bu odanın soru hakkı doldu (${ai.quota}/${ai.quota}).`
        : null;
  const canAct = !blockedReason && !ai.busy && consent === true && !sending;

  async function send(follow?: { of: string; action: Exclude<AiAction, "ask"> }) {
    if (sending || ai.busy || blockedReason) return;
    const q = text.trim();
    if (!follow && !q && !image) return;
    setSending(true);
    const res = await api<{ id: string }>(`/api/rooms/${roomId}/ai`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      json: follow ? { followUpOf: follow.of, action: follow.action, adult: true } : { question: q, mode, image, adult: true },
    });
    setSending(false);
    if (!res.ok) return toast(res.error);
    if (!follow) {
      setText("");
      setImage(null);
    }
    toBottom();
  }

  async function attach(file: File | Blob | null | undefined) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return toast("Yalnızca fotoğraf (JPG, PNG, WEBP) eklenebilir.");
    if (file.size > 15 * 1024 * 1024) return toast("Fotoğraf çok büyük.");
    try {
      setImage(await shrinkImage(file));
    } catch {
      toast("Fotoğraf okunamadı.");
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
    if (f) {
      e.preventDefault();
      void attach(f);
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  const byId = new Map(members.map((m) => [m.id, m]));
  const itemById = new Map(ai.items.map((i) => [i.id, i]));
  const rootOf = (it: AiItem) => {
    let cur: AiItem | undefined = it;
    for (let i = 0; cur?.followUpOf && i < 10; i++) cur = itemById.get(cur.followUpOf) ?? cur;
    return cur;
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Üst şerit */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft bg-panel/60 px-3 py-2.5 sm:px-4">
        <span className="hidden sm:contents">
          <AssistantMark size={32} />
        </span>
        <div className="hidden min-w-0 flex-1 sm:block">
          <p className="truncate text-[13.5px] font-semibold">Odakoda Asistan</p>
          <p className="truncate text-[12px] text-muted">Yalnızca ders, sınav, kodlama ve öğrenme soruları</p>
        </div>
        {ai.available && (
          <div className="min-w-0 flex-1 sm:w-40 sm:flex-none" title="Bu odada kalan soru hakkı. Selamlaşmalar ve kapsam dışı sorular hak düşmez.">
            <div className="flex items-baseline justify-between gap-2 text-[11.5px] text-muted">
              <span>
                <span className="font-mono font-semibold tabular-nums text-fg-2">{left}</span> soru hakkı kaldı
              </span>
              <span className="font-mono tabular-nums">/ {ai.quota}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
              <div
                className={cn("h-full rounded-full transition-all", left <= 3 ? "bg-warn" : "bg-info")}
                style={{ width: `${(left / ai.quota) * 100}%` }}
              />
            </div>
          </div>
        )}
        {isMod && ai.available && (
          <button
            onClick={() => onToggle(ai.enabled)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] transition",
              ai.enabled ? "border-line bg-panel-3 text-fg-2 hover:text-fg" : "border-break/40 bg-break/10 text-break",
            )}
            title={ai.enabled ? "Örneğin deneme sınavı sırasında asistanı herkes için kapat" : "Asistanı herkes için yeniden aç"}
          >
            <Power className="size-3.5" />
            <span className="hidden sm:inline">Asistanı</span> {ai.enabled ? "kapat" : "aç"}
          </button>
        )}
      </div>

      {/* Konuşma */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={listRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            // Takibi yalnızca kullanıcı yukarı kaydırınca bırak: içerik büyürken gelen
            // olaylar (formül/yazı tipi yüklenmesi) takibi bozmasın
            if (near) stick.current = true;
            else if (el.scrollTop < lastTop.current - 2) stick.current = false;
            lastTop.current = el.scrollTop;
            setAtBottom(near || stick.current);
            if (stick.current && !near) el.scrollTop = el.scrollHeight;
          }}
          className="scroll-thin absolute inset-0 overflow-y-auto px-3 py-5 [overflow-anchor:none] sm:px-6"
        >
          <div ref={contentRef} className="mx-auto max-w-3xl space-y-5">
            {ai.items.length === 0 ? (
              <div className="animate-fade-up py-2 text-center sm:py-6">
                <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-info/25 bg-gradient-to-br from-info/15 to-focus/10 sm:size-16">
                  <Sparkles className="size-6 text-info sm:size-7" />
                </span>
                <h3 className="mt-4 text-xl font-bold tracking-tight sm:mt-5 sm:text-2xl">Takıldığın soruyu sor</h3>
                <p className="mx-auto mt-2 max-w-md text-pretty text-[14px] leading-relaxed text-fg-2 sm:text-[14.5px]">
                  Yaz ya da sorunun fotoğrafını ekle. <strong className="text-fg">İpucu</strong> modunda asistan cevabı vermez, yol gösterir.
                  <span className="hidden sm:inline">
                    {" "}Her cevabın altından tam çözümü açabilir, daha basit anlatım ya da benzer bir alıştırma sorusu isteyebilirsin.
                  </span>
                </p>
                {!blockedReason && (
                  <div className="mx-auto mt-5 grid max-w-xl gap-2 sm:mt-6 sm:grid-cols-2">
                    {EXAMPLES.map((ex) => (
                      <button
                        key={ex}
                        onClick={() => {
                          setText(ex);
                          taRef.current?.focus();
                        }}
                        className="rounded-xl border border-line-soft bg-panel-2/70 px-3.5 py-2 text-left text-[13px] text-fg-2 transition hover:border-line hover:text-fg sm:py-2.5"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              ai.items.map((it) =>
                it.status === "refused" || it.status === "note" ? (
                  <CompactRow key={it.id} item={it} asker={byId.get(it.memberId)} />
                ) : (
                  <Exchange
                    key={it.id}
                    item={it}
                    asker={byId.get(it.memberId)}
                    root={rootOf(it)}
                    canAct={canAct}
                    usedActions={new Set(ai.items.filter((x) => x.followUpOf === it.id).map((x) => x.action))}
                    textChannels={textChannels}
                    onAction={(action) => void send({ of: it.id, action })}
                    onShare={onShare}
                    toast={toast}
                  />
                ),
              )
            )}
          </div>
        </div>
        {!atBottom && ai.items.length > 0 && (
          <button
            onClick={toBottom}
            className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 animate-pop items-center gap-1.5 rounded-full border border-line bg-panel-2/95 px-3.5 py-1.5 text-[12.5px] font-medium text-fg-2 shadow-xl backdrop-blur transition hover:text-fg"
          >
            <ArrowDown className="size-3.5" /> {ai.busy ? "Asistan yazıyor, en yeniye in" : "En yeniye in"}
          </button>
        )}
      </div>

      {/* Yazma alanı */}
      <div className="shrink-0 border-t border-line-soft bg-panel/70 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:px-6">
        <div className="mx-auto max-w-3xl">
          {blockedReason ? (
            <p className="flex items-center justify-center gap-2 rounded-xl border border-warn/25 bg-warn/[0.07] px-4 py-3 text-center text-[13.5px] text-warn">
              <AlertTriangle className="size-4 shrink-0" /> {blockedReason}
            </p>
          ) : consent === false ? (
            <ConsentCard
              onAccept={() => {
                try {
                  localStorage.setItem(CONSENT_KEY, "1");
                } catch {}
                setConsent(true);
              }}
            />
          ) : consent === null ? null : (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-line bg-panel p-0.5" role="radiogroup" aria-label="Cevap türü">
                  {(
                    [
                      ["hint", "İpucu", Lightbulb],
                      ["full", "Tam çözüm", ListChecks],
                    ] as const
                  ).map(([v, l, Icon]) => (
                    <button
                      key={v}
                      role="radio"
                      aria-checked={mode === v}
                      onClick={() => setMode(v)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition",
                        mode === v ? (v === "hint" ? "bg-warn/15 text-warn" : "bg-info/15 text-info") : "text-muted hover:text-fg-2",
                      )}
                    >
                      <Icon className="size-3.5" /> {l}
                    </button>
                  ))}
                </div>
                <span className="text-[12px] text-faint">
                  {mode === "hint" ? "Cevabı söylemeden yol gösterir" : "Adım adım çözer ve sonucu verir"}
                </span>
              </div>

              {image && (
                <div className="mb-2 inline-flex items-start gap-2 rounded-xl border border-line bg-panel-2 p-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image} alt="Eklenen soru fotoğrafı" className="h-16 max-w-40 rounded-lg object-cover" />
                  <button onClick={() => setImage(null)} aria-label="Fotoğrafı kaldır" className="grid size-6 place-items-center rounded-md text-muted hover:text-fg">
                    <X className="size-4" />
                  </button>
                </div>
              )}

              <div className="flex items-end gap-2 rounded-2xl border border-line bg-ink/60 p-1.5 transition focus-within:border-info/50 focus-within:ring-4 focus-within:ring-info/10">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void attach(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  onClick={() => fileRef.current?.click()}
                  title="Sorunun fotoğrafını ekle (yapıştırabilirsin de)"
                  aria-label="Fotoğraf ekle"
                  className="grid size-10 shrink-0 place-items-center rounded-xl text-fg-2 transition hover:bg-panel-3 hover:text-fg"
                >
                  <ImagePlus className="size-5" />
                </button>
                <textarea
                  ref={taRef}
                  value={text}
                  onChange={(e) => setText(e.target.value.slice(0, AI_QUESTION_MAX))}
                  onKeyDown={onKey}
                  onPaste={onPaste}
                  rows={Math.min(6, Math.max(1, text.split("\n").length))}
                  placeholder={image ? "İstersen not ekle (ör. 3. soru)…" : "Sorunu yaz veya fotoğraf ekle…"}
                  className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-1 py-2 text-[15px] text-fg outline-hidden placeholder:text-faint"
                />
                <Button
                  variant="primary"
                  className="size-10 shrink-0 !px-0"
                  loading={sending}
                  disabled={(!text.trim() && !image) || ai.busy}
                  onClick={() => void send()}
                  aria-label="Gönder"
                >
                  {!sending && <SendHorizontal className="size-[18px]" />}
                </Button>
              </div>
              <p className="mt-2 flex items-center justify-between gap-3 text-[11.5px] leading-snug text-faint">
                <span>{ai.busy ? "Asistan yanıtlıyor…" : "Yapay zekâ hata yapabilir. Önemli sonuçları kontrol et."}</span>
                {text.length > AI_QUESTION_MAX - 200 && (
                  <span className="font-mono">
                    {text.length}/{AI_QUESTION_MAX}
                  </span>
                )}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function AssistantMark({ size = 28 }: { size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-info/30 to-focus/25 ring-1 ring-info/30"
      style={{ width: size, height: size }}
    >
      <Sparkles className="text-info" style={{ width: size * 0.5, height: size * 0.5 }} />
    </span>
  );
}

/** Selamlaşma karşılığı ve kapsam dışı ret: yer kaplamayan tek satırlık not. */
function CompactRow({ item, asker }: { item: AiItem; asker?: Member }) {
  const refused = item.status === "refused";
  return (
    <div className="flex animate-fade-up items-start gap-3 text-[13px]">
      <Avatar id={item.memberId} name={asker?.nickname ?? item.nickname} size={24} />
      <div className="min-w-0 flex-1">
        <p className="text-fg-2">
          <span className="font-semibold text-fg">{asker?.nickname ?? item.nickname}</span>
          <span className="text-faint"> · {clock(item.createdAt)}</span>
          <span className="ml-2 break-words text-muted">“{item.question.slice(0, 140)}”</span>
        </p>
        <p className={cn("mt-1 inline-flex items-start gap-1.5 rounded-lg px-2.5 py-1.5", refused ? "bg-warn/[0.08] text-warn/90" : "bg-info/[0.08] text-fg-2")}>
          {refused ? <ShieldAlert className="mt-0.5 size-3.5 shrink-0" /> : <Smile className="mt-0.5 size-3.5 shrink-0 text-info" />}
          <span>{item.answer}</span>
        </p>
      </div>
    </div>
  );
}

function Exchange({
  item,
  asker,
  root,
  canAct,
  usedActions,
  textChannels,
  onAction,
  onShare,
  toast,
}: {
  item: AiItem;
  asker?: Member;
  root?: AiItem;
  canAct: boolean;
  usedActions: Set<AiAction>;
  textChannels: Channel[];
  onAction: (a: Exclude<AiAction, "ask">) => void;
  onShare: (channelId: string, content: string) => Promise<boolean>;
  toast: (text: string, tone?: "error" | "ok") => void;
}) {
  const [zoom, setZoom] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shared, setShared] = useState(false);
  const shareRef = useRef<HTMLDivElement>(null);
  const streaming = item.status === "streaming";
  const bad = item.status === "blocked" || item.status === "error";
  const done = item.status === "done";

  useEffect(() => {
    if (!shareOpen) return;
    const close = (e: MouseEvent) => !shareRef.current?.contains(e.target as Node) && setShareOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [shareOpen]);

  // Alıştırma sorusunda cevap, işaretin arkasında saklı durur
  const markAt = item.action === "similar" ? item.answer.indexOf(AI_ANSWER_MARK) : -1;
  const questionPart = markAt >= 0 ? item.answer.slice(0, markAt) : item.answer;
  const answerPart = markAt >= 0 ? item.answer.slice(markAt + AI_ANSWER_MARK.length) : "";

  const share = async (channelId: string) => {
    setShareOpen(false);
    if (await onShare(channelId, shareText(item, root))) {
      setShared(true);
      toast("Cevap sohbete gönderildi.", "ok");
    }
  };

  const badge =
    item.action !== "ask"
      ? { text: ACTION_LABEL[item.action], cls: "bg-break/15 text-break" }
      : item.mode === "hint"
        ? { text: "İpucu", cls: "bg-warn/15 text-warn" }
        : { text: "Tam çözüm", cls: "bg-info/15 text-info" };

  return (
    <div className="animate-fade-up space-y-2.5">
      {/* Soru */}
      <div className="flex items-start gap-3">
        <Avatar id={item.memberId} name={asker?.nickname ?? item.nickname} size={32} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
            <span className="font-semibold">{asker?.nickname ?? item.nickname}</span>
            <span className={cn("rounded-md px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wider", badge.cls)}>{badge.text}</span>
            <span className="text-[11.5px] text-faint">{clock(item.createdAt)}</span>
          </p>
          {item.question && item.action === "ask" && (
            <p className="mt-1 whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-fg">{item.question}</p>
          )}
          {item.image && (
            <button onClick={() => setZoom((z) => !z)} className="mt-2 block" aria-label={zoom ? "Fotoğrafı küçült" : "Fotoğrafı büyüt"}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.image}
                alt="Soru fotoğrafı"
                className={cn("rounded-xl border border-line-soft object-contain transition-all", zoom ? "max-h-[70vh] max-w-full" : "max-h-48 max-w-72")}
              />
            </button>
          )}
        </div>
      </div>

      {/* Cevap */}
      <div className="flex items-start gap-3">
        <AssistantMark size={32} />
        <div
          className={cn(
            "min-w-0 flex-1 rounded-2xl rounded-tl-md border p-4",
            bad ? "border-danger/25 bg-danger/[0.06]" : "border-line-soft bg-panel-2/70",
          )}
        >
          <p className="mb-1.5 flex items-center gap-2 text-[12px] font-semibold">
            {bad ? (
              <>
                <AlertTriangle className="size-4 text-danger" /> <span className="text-danger">Yanıtlanamadı</span>
              </>
            ) : (
              <span className="text-info">Asistan{streaming && <span className="ml-1.5 font-normal text-muted">yazıyor…</span>}</span>
            )}
          </p>

          {item.answer ? (
            done || streaming ? (
              <div className={cn(streaming && "ai-caret")}>
                <Markdown>{questionPart}</Markdown>
                {markAt >= 0 && done && (
                  <div className="mt-3 rounded-xl border border-break/25 bg-break/[0.05] p-3">
                    <button
                      onClick={() => setReveal((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-break"
                    >
                      {reveal ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      {reveal ? "Cevabı gizle" : "Önce kendin çöz, sonra cevabı göster"}
                    </button>
                    {reveal && (
                      <div className="mt-2 animate-pop">
                        <Markdown>{answerPart}</Markdown>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[14px] leading-relaxed text-fg-2">{item.answer}</p>
            )
          ) : (
            <div className="flex items-center gap-1.5 py-1" aria-label="Asistan düşünüyor">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-2 animate-bounce rounded-full bg-info/70" style={{ animationDelay: `${i * 0.15}s` }} />
              ))}
              <span className="ml-2 text-[13px] text-muted">Düşünüyor…</span>
            </div>
          )}

          {done && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-3">
              {item.mode === "hint" && item.action === "ask" && !usedActions.has("full") && (
                <ActionBtn icon={ListChecks} disabled={!canAct} onClick={() => onAction("full")} primary>
                  Takıldım, tam çözümü göster
                </ActionBtn>
              )}
              {item.action !== "similar" && !usedActions.has("simpler") && (
                <ActionBtn icon={Wand2} disabled={!canAct} onClick={() => onAction("simpler")}>
                  Daha basit anlat
                </ActionBtn>
              )}
              <ActionBtn icon={Dumbbell} disabled={!canAct} onClick={() => onAction("similar")}>
                {item.action === "similar" ? "Bir tane daha" : "Benzer soru üret"}
              </ActionBtn>

              <span className="ml-auto flex items-center gap-1">
                <div ref={shareRef} className="relative">
                  <IconBtn
                    label={shared ? "Sohbete gönderildi" : "Sohbete paylaş"}
                    onClick={() => (textChannels.length === 1 ? void share(textChannels[0].id) : setShareOpen((v) => !v))}
                    disabled={textChannels.length === 0}
                  >
                    {shared ? <Check className="size-3.5 text-break" /> : <MessageSquareShare className="size-3.5" />}
                  </IconBtn>
                  {shareOpen && (
                    <div className="absolute bottom-full right-0 z-20 mb-1.5 w-52 animate-pop rounded-xl border border-line bg-panel-2 p-1 shadow-2xl">
                      <p className="px-2.5 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-faint">Hangi kanala?</p>
                      {textChannels.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => void share(c.id)}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-fg-2 hover:bg-panel-3 hover:text-fg"
                        >
                          <Hash className="size-3.5 text-muted" /> <span className="truncate">{c.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <IconBtn
                  label={copied ? "Kopyalandı" : "Kopyala"}
                  onClick={() =>
                    void navigator.clipboard?.writeText(item.answer.replace(AI_ANSWER_MARK, "\n\nCevap:\n")).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    })
                  }
                >
                  {copied ? <Check className="size-3.5 text-break" /> : <Copy className="size-3.5" />}
                </IconBtn>
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ActionBtn({
  icon: Icon,
  children,
  onClick,
  disabled,
  primary,
}: {
  icon: typeof Copy;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium transition disabled:pointer-events-none disabled:opacity-40",
        primary ? "border-info/40 bg-info/10 text-info hover:bg-info/15" : "border-line bg-panel-3/60 text-fg-2 hover:bg-panel-3 hover:text-fg",
      )}
    >
      <Icon className="size-3.5" /> {children}
    </button>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="grid size-8 place-items-center rounded-lg text-muted transition hover:bg-panel-3 hover:text-fg disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function ConsentCard({ onAccept }: { onAccept: () => void }) {
  const [adult, setAdult] = useState(false);
  const [transfer, setTransfer] = useState(false);
  return (
    <div className="rounded-2xl border border-info/25 bg-info/[0.06] p-4">
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        <Sparkles className="size-4 text-info" /> Asistanı kullanmadan önce
      </p>
      <div className="mt-3 space-y-2.5">
        <Checkbox id="ai-adult" checked={adult} onChange={setAdult}>
          18 yaşından büyüğüm.
        </Checkbox>
        <Checkbox id="ai-transfer" checked={transfer} onChange={setTransfer}>
          Sorularımın ve eklediğim fotoğrafların, cevap üretilmesi için Google’ın yapay zekâ hizmetine (yurt dışına) gönderileceğini
          biliyor ve kabul ediyorum. Cevapların hatalı olabileceğini biliyorum.
        </Checkbox>
      </div>
      <Button variant="primary" className="mt-4 w-full" disabled={!adult || !transfer} onClick={onAccept}>
        Asistanı kullanmaya başla
      </Button>
    </div>
  );
}
