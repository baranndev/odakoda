"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  ClipboardCheck,
  Clock,
  EyeOff,
  ImagePlus,
  Loader2,
  Minus,
  Plus,
  Presentation,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { Button, Checkbox, cn } from "../ui";
import { Avatar } from "./bits";
import { Markdown } from "../Markdown";
import { formatClock } from "@/lib/client/session";
import type { ExamController } from "@/lib/client/useExam";
import {
  EXAM_LETTERS,
  EXAM_LIMITS,
  canModerate,
  type Attachment,
  type ExamAnswer,
  type ExamInfo,
  type ExamQuestion,
  type ExamResult,
  type ExamView,
  type Member,
} from "@/lib/shared/types";

type Confirm = (opts: { title: string; text: string; label: string; run: () => void }) => void;

interface Props {
  roomId: string;
  token: string;
  exam: ExamController;
  me: Member;
  now: number;
  docOpen: boolean;
  /** Odanın kapanacağı an (deneme bundan uzun olamaz) */
  roomEndsAt: number;
  onOpenDoc: () => void;
  confirm: Confirm;
  toast: (text: string, tone?: "error" | "ok") => void;
}

/** Fotoğrafı küçültüp yükler (en uzun kenar 1600 px): hem hızlı hem asistan için ucuz. */
async function uploadPhoto(roomId: string, token: string, file: File): Promise<Attachment> {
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
    const blob: Blob = await new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error("Görsel işlenemedi"))), "image/jpeg", 0.85));
    const fd = new FormData();
    fd.append("file", blob, "cevap.jpg");
    const res = await fetch(`/api/rooms/${roomId}/upload`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd }).then((r) => r.json());
    if (!res.ok) throw new Error(res.error ?? "Yüklenemedi");
    return res.data as Attachment;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ExamStage(props: Props) {
  const { exam, me } = props;
  const v = exam.view;
  const isMod = canModerate(me.role);

  if (!v)
    return (
      <div className="grid flex-1 place-items-center">
        <div className="size-6 animate-spin rounded-full border-2 border-line border-t-focus" />
      </div>
    );

  if (!v.exam) return isMod ? <Builder {...props} /> : <NoExam />;
  if (v.exam.status === "published") return <Results {...props} view={v} info={v.exam} />;
  if (v.exam.status === "ended") return isMod ? <Grading {...props} view={v} info={v.exam} /> : <Waiting view={v} info={v.exam} />;
  return <Running {...props} view={v} info={v.exam} />;
}

function Shell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
      <div className={cn("mx-auto w-full max-w-3xl px-3 py-5 sm:px-6 sm:py-8", className)}>{children}</div>
    </div>
  );
}

function NoExam() {
  return (
    <Shell className="grid min-h-full place-items-center">
      <div className="animate-fade-up text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-2xl border border-focus/25 bg-focus/10">
          <ClipboardCheck className="size-7 text-focus" />
        </span>
        <h3 className="mt-5 text-2xl font-bold tracking-tight">Henüz deneme yok</h3>
        <p className="mx-auto mt-2 max-w-sm text-pretty text-[14.5px] leading-relaxed text-fg-2">
          Oda sahibi veya bir moderatör deneme başlatınca optik formun burada açılacak. Süre herkes için aynı anda işler.
        </p>
      </div>
    </Shell>
  );
}

// ---------- Deneme kurma (moderatör) ----------

type Draft = { type: "mc" | "open"; prompt: string; maxPoints: number; rubric: string; key: string | null };

function Builder({ exam, toast, roomEndsAt, now }: Props) {
  // Deneme odanın kalan süresinden uzun olamaz (oda kapanınca her şey silinir)
  const maxMin = Math.max(EXAM_LIMITS.minMinutes, Math.min(EXAM_LIMITS.maxMinutes, Math.floor((roomEndsAt - now) / 60_000) - 1));
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState(() => Math.min(20, maxMin));
  useEffect(() => {
    if (duration > maxMin) setDuration(maxMin);
  }, [maxMin, duration]);
  const [options, setOptions] = useState<4 | 5>(5);
  const [penalty, setPenalty] = useState<0 | 3 | 4>(4);
  const [mcCount, setMcCount] = useState(20);
  const [keys, setKeys] = useState<(string | null)[]>([]);
  const [showKeys, setShowKeys] = useState(false);
  const [open, setOpen] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);

  const letters = EXAM_LETTERS.slice(0, options);
  const total = mcCount + open.length;

  const start = async () => {
    const questions: Draft[] = [
      ...Array.from({ length: mcCount }, (_, i) => ({ type: "mc" as const, prompt: "", maxPoints: 1, rubric: "", key: keys[i] ?? null })),
      ...open,
    ];
    if (!questions.length) return toast("En az bir soru ekle.");
    setBusy(true);
    await exam.run("exam:create", { title, durationMin: duration, options, penalty, questions }, "Deneme başladı. Süre işliyor!");
    setBusy(false);
  };

  return (
    <Shell>
      <div className="animate-fade-up">
        <p className="inline-flex items-center gap-2 rounded-full border border-line bg-panel/70 px-3 py-1 text-[12.5px] text-fg-2">
          <ClipboardCheck className="size-3.5 text-focus" /> Deneme sınavı
        </p>
        <h2 className="mt-4 text-[28px] font-bold leading-tight tracking-tight sm:text-[34px]">Denemeyi hazırla</h2>
        <p className="mt-2 max-w-xl text-[14.5px] leading-relaxed text-fg-2">
          Sorular sahnedeki PDF’te durabilir. Test soruları optik formdan işaretlenir; klasik sorular yazıyla ya da fotoğrafla cevaplanır.
          Deneme süresince asistan herkes için kapalıdır.
        </p>

        <div className="edge-light noise relative mt-7 space-y-6 overflow-hidden rounded-3xl bg-panel/85 p-5 sm:p-7">
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-fg-2">Deneme adı</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, EXAM_LIMITS.title))}
                placeholder="Örn. TYT Matematik Denemesi 3"
                className="h-11 w-full rounded-xl border border-line bg-ink/60 px-3.5 text-[15px] outline-hidden focus:border-focus/60 focus:ring-4 focus:ring-focus/10"
              />
            </label>
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-fg-2">Süre</span>
              <Stepper value={duration} min={EXAM_LIMITS.minMinutes} max={maxMin} step={5} suffix="dk" onChange={setDuration} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[10, 15, 20, 25].filter((m) => m <= maxMin).map((m) => (
              <button
                key={m}
                onClick={() => setDuration(m)}
                className={cn("rounded-full border px-2.5 py-1 text-[12px] transition", duration === m ? "border-focus/50 bg-focus/10 text-focus" : "border-line-soft text-muted hover:text-fg-2")}
              >
                {m} dk
              </button>
            ))}
            <span className="text-[12px] text-faint">Oda {maxMin + 1} dk sonra kapanacağı için deneme en fazla {maxMin} dk olabilir.</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Segmented
              label="Şık sayısı"
              value={options}
              onChange={(v) => setOptions(v as 4 | 5)}
              items={[
                [4, "A–D (LGS)"],
                [5, "A–E (YKS)"],
              ]}
            />
            <Segmented
              label="Yanlışlar doğruyu götürsün mü?"
              value={penalty}
              onChange={(v) => setPenalty(v as 0 | 3 | 4)}
              items={[
                [0, "Hayır"],
                [3, "3 yanlış"],
                [4, "4 yanlış"],
              ]}
            />
          </div>

          {/* Test soruları */}
          <div className="rounded-2xl border border-line-soft bg-ink/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[14.5px] font-semibold">Test soruları</p>
                <p className="text-[12.5px] text-muted">Optik formda {letters.join(", ")} şıklarıyla</p>
              </div>
              <Stepper value={mcCount} min={0} max={EXAM_LIMITS.questions} step={1} suffix="soru" onChange={setMcCount} />
            </div>
            {mcCount > 0 && (
              <button onClick={() => setShowKeys((v) => !v)} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-info">
                <ChevronDown className={cn("size-4 transition", showKeys && "rotate-180")} />
                Cevap anahtarını şimdi gir <span className="font-normal text-muted">(istersen sınav bitince de girebilirsin)</span>
              </button>
            )}
            {showKeys && mcCount > 0 && (
              <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {Array.from({ length: mcCount }, (_, i) => (
                  <Bubbles key={i} n={i + 1} letters={letters} value={keys[i] ?? null} onPick={(l) => setKeys((k) => Object.assign([...k], { [i]: k[i] === l ? null : l }))} tone="key" />
                ))}
              </div>
            )}
          </div>

          {/* Klasik sorular */}
          <div className="space-y-3">
            {open.map((q, i) => (
              <div key={i} className="rounded-2xl border border-line-soft bg-ink/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-semibold">
                    {mcCount + i + 1}. soru <span className="font-normal text-muted">· klasik</span>
                  </p>
                  <div className="flex items-center gap-2">
                    <Stepper value={q.maxPoints} min={1} max={100} step={1} suffix="puan" onChange={(p) => setOpen((o) => o.map((x, j) => (j === i ? { ...x, maxPoints: p } : x)))} small />
                    <button onClick={() => setOpen((o) => o.filter((_, j) => j !== i))} aria-label="Soruyu sil" className="grid size-8 place-items-center rounded-lg text-muted hover:bg-danger/10 hover:text-danger">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
                <textarea
                  value={q.prompt}
                  onChange={(e) => setOpen((o) => o.map((x, j) => (j === i ? { ...x, prompt: e.target.value.slice(0, EXAM_LIMITS.prompt) } : x)))}
                  placeholder="Soru metni (ör. 2x + 6 = 14 denklemini adım adım çöz.) Asistan puanlarken buna bakar."
                  rows={2}
                  className="mt-3 w-full resize-y rounded-xl border border-line bg-ink/60 px-3 py-2 text-[14.5px] outline-hidden focus:border-focus/60"
                />
                <textarea
                  value={q.rubric}
                  onChange={(e) => setOpen((o) => o.map((x, j) => (j === i ? { ...x, rubric: e.target.value.slice(0, EXAM_LIMITS.rubric) } : x)))}
                  placeholder="Puanlama ölçütü (isteğe bağlı): ör. doğru işlem adımları 6 puan, doğru sonuç 4 puan."
                  rows={2}
                  className="mt-2 w-full resize-y rounded-xl border border-line-soft bg-ink/40 px-3 py-2 text-[13.5px] text-fg-2 outline-hidden focus:border-focus/60"
                />
              </div>
            ))}
            <button
              onClick={() => setOpen((o) => [...o, { type: "open", prompt: "", maxPoints: 10, rubric: "", key: null }])}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line py-3 text-[14px] font-medium text-fg-2 transition hover:border-faint hover:text-fg"
            >
              <Plus className="size-4" /> Klasik soru ekle
            </button>
          </div>

          <div className="flex flex-col gap-3 border-t border-line-soft pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] text-muted">
              Toplam <strong className="text-fg">{total}</strong> soru · <strong className="text-fg">{duration}</strong> dakika
            </p>
            <Button variant="primary" size="lg" loading={busy} disabled={total === 0} onClick={start}>
              <Clock className="size-[18px]" /> Denemeyi başlat
            </Button>
          </div>
        </div>
      </div>
    </Shell>
  );
}

function Stepper({ value, min, max, step, suffix, onChange, small }: { value: number; min: number; max: number; step: number; suffix: string; onChange: (v: number) => void; small?: boolean }) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  return (
    <div className={cn("inline-flex items-center rounded-xl border border-line bg-ink/60", small ? "h-8" : "h-11")}>
      <button onClick={() => onChange(clamp(value - step))} aria-label="Azalt" className={cn("grid place-items-center text-fg-2 hover:text-fg", small ? "size-8" : "size-11")}>
        <Minus className="size-4" />
      </button>
      <input
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, "")) || 0))}
        className={cn("bg-transparent text-center font-mono tabular-nums outline-hidden", small ? "w-9 text-[13px]" : "w-12 text-[15px]")}
        aria-label={suffix}
      />
      <span className={cn("pr-1 text-muted", small ? "text-[11.5px]" : "text-[12.5px]")}>{suffix}</span>
      <button onClick={() => onChange(clamp(value + step))} aria-label="Artır" className={cn("grid place-items-center text-fg-2 hover:text-fg", small ? "size-8" : "size-11")}>
        <Plus className="size-4" />
      </button>
    </div>
  );
}

function Segmented<T extends number>({ label, value, onChange, items }: { label: string; value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div>
      <span className="mb-1.5 block text-[13px] font-medium text-fg-2">{label}</span>
      <div className="flex rounded-xl border border-line bg-ink/60 p-1">
        {items.map(([v, l]) => (
          <button
            key={v}
            onClick={() => onChange(v)}
            className={cn("flex-1 rounded-lg px-2 py-2 text-[13px] font-medium transition", value === v ? "bg-focus/15 text-focus" : "text-muted hover:text-fg-2")}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Optik form satırı: soru numarası + şık baloncukları. Aynı şıkka tekrar dokunmak işareti kaldırır. */
function Bubbles({
  n,
  letters,
  value,
  onPick,
  tone = "answer",
  correct,
  disabled,
}: {
  n: number;
  letters: readonly string[];
  value: string | null;
  onPick?: (l: string) => void;
  tone?: "answer" | "key";
  correct?: string | null;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 rounded-xl px-1.5 py-1">
      <span className="w-7 shrink-0 text-right font-mono text-[13px] tabular-nums text-muted">{n}</span>
      <div className="flex gap-1.5">
        {letters.map((l) => {
          const on = value === l;
          const isKey = correct === l;
          const wrongPick = correct !== undefined && on && !isKey;
          return (
            <button
              key={l}
              disabled={disabled || !onPick}
              onClick={() => onPick?.(l)}
              aria-label={`${n}. soru ${l} şıkkı`}
              aria-pressed={on}
              className={cn(
                "grid size-9 place-items-center rounded-full border text-[13px] font-semibold transition sm:size-8",
                correct !== undefined
                  ? isKey
                    ? "border-break bg-break text-ink"
                    : wrongPick
                      ? "border-danger bg-danger/80 text-white"
                      : "border-line text-faint"
                  : on
                    ? tone === "key"
                      ? "border-break bg-break text-ink"
                      : "border-focus bg-focus text-[#1a0c07] shadow-[0_0_0_3px_rgba(255,107,74,0.2)]"
                    : "border-line text-fg-2 hover:border-faint hover:text-fg disabled:hover:border-line",
              )}
            >
              {l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Süre işlerken ----------

function Countdown({ info, now }: { info: ExamInfo; now: number }) {
  const left = info.endsAt - now;
  const warn = left < 5 * 60_000;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[18px] font-semibold tabular-nums",
        warn ? "border-danger/40 bg-danger/10 text-danger" : "border-line bg-panel-2 text-fg",
      )}
    >
      <Clock className="size-4" /> {formatClock(Math.max(0, left))}
    </span>
  );
}

function Running(props: Props & { view: ExamView; info: ExamInfo }) {
  const { view, info, me, now, docOpen, onOpenDoc } = props;
  const isMod = canModerate(me.role);
  const [tab, setTab] = useState<"manage" | "form">(isMod ? "manage" : "form");
  const answered = view.mine.filter((a) => a.choice || a.text || a.image).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft bg-panel/60 px-3 py-2.5 sm:px-5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">{info.title}</p>
          <p className="text-[12px] text-muted">
            {info.questions.length} soru · {answered} cevaplandı{view.submitted && " · teslim edildi"}
          </p>
        </div>
        {docOpen && (
          <Button variant="secondary" size="sm" onClick={onOpenDoc}>
            <Presentation className="size-4" /> Sorular
          </Button>
        )}
        <Countdown info={info} now={now} />
      </div>
      {isMod && (
        <div className="flex shrink-0 gap-1 border-b border-line-soft px-3 py-2 sm:px-5">
          {(
            [
              ["manage", "Yönetim", Users],
              ["form", "Benim formum", ClipboardCheck],
            ] as const
          ).map(([v, l, Icon]) => (
            <button
              key={v}
              onClick={() => setTab(v)}
              className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium", tab === v ? "bg-panel-3 text-fg" : "text-muted hover:text-fg-2")}
            >
              <Icon className="size-4" /> {l}
            </button>
          ))}
        </div>
      )}
      {isMod && tab === "manage" ? <ModRunning {...props} /> : <AnswerForm {...props} />}
    </div>
  );
}

function AnswerForm({ view, info, exam, roomId, token, confirm, toast }: Props & { view: ExamView; info: ExamInfo }) {
  const letters = EXAM_LETTERS.slice(0, info.options);
  const mine = new Map(view.mine.map((a) => [a.q, a]));
  const locked = view.submitted;
  const mcIdx = info.questions.map((q, i) => (q.type === "mc" ? i : -1)).filter((i) => i >= 0);
  const openIdx = info.questions.map((q, i) => (q.type === "open" ? i : -1)).filter((i) => i >= 0);
  const answered = view.mine.filter((a) => a.choice || a.text || a.image).length;

  return (
    <Shell>
      {locked && (
        <p className="mb-4 flex items-center gap-2 rounded-xl border border-break/30 bg-break/10 px-4 py-3 text-[13.5px] text-break">
          <CheckCircle2 className="size-4" /> Teslim ettin. Süre bitince moderatör puanlayacak.
        </p>
      )}
      {mcIdx.length > 0 && (
        <section className="rounded-2xl border border-line-soft bg-panel/70 p-3 sm:p-4">
          <p className="px-1.5 pb-2 text-[12px] font-semibold uppercase tracking-wider text-faint">Optik form</p>
          <div className="grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
            {mcIdx.map((i) => (
              <Bubbles
                key={i}
                n={i + 1}
                letters={letters}
                value={mine.get(i)?.choice ?? null}
                disabled={locked}
                onPick={(l) => void exam.answer(i, { choice: mine.get(i)?.choice === l ? null : l })}
              />
            ))}
          </div>
        </section>
      )}
      {openIdx.length > 0 && <AiConsentCard consent={view.aiConsent} exam={exam} />}
      {openIdx.map((i) => (
        <OpenAnswerCard key={i} n={i + 1} q={info.questions[i]} a={mine.get(i)} locked={locked} onText={(t) => exam.answer(i, { text: t })} onPhoto={async (f) => {
          try {
            const att = await uploadPhoto(roomId, token, f);
            await exam.answer(i, { attachmentId: att.id, image: att });
          } catch (e) {
            toast(e instanceof Error ? e.message : "Fotoğraf yüklenemedi.");
          }
        }} onRemovePhoto={() => void exam.answer(i, { attachmentId: null, image: null })} />
      ))}
      {!locked && (
        <div className="mt-6 flex flex-col items-center gap-2">
          <Button
            variant="primary"
            size="lg"
            onClick={() =>
              confirm({
                title: "Sınavı teslim et",
                text: `${answered}/${info.questions.length} soruyu cevapladın. Teslim ettikten sonra cevaplarını değiştiremezsin.`,
                label: "Teslim et",
                run: () => void exam.run("exam:submit", {}, "Teslim edildi. Başarılar!"),
              })
            }
          >
            <Send className="size-4" /> Teslim et
          </Button>
          <p className="text-[12px] text-muted">Cevapların her işaretlemede kaydediliyor; süre bitince kendiliğinden teslim edilir.</p>
        </div>
      )}
    </Shell>
  );
}

function OpenAnswerCard({
  n,
  q,
  a,
  locked,
  onText,
  onPhoto,
  onRemovePhoto,
}: {
  n: number;
  q: { prompt: string; maxPoints: number };
  a?: ExamAnswer;
  locked: boolean;
  onText: (t: string) => Promise<boolean> | void;
  onPhoto: (f: File) => Promise<void>;
  onRemovePhoto: () => void;
}) {
  const [text, setText] = useState(a?.text ?? "");
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const [uploading, setUploading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Yazarken her tuşta değil, durunca kaydet
  const change = (t: string) => {
    setText(t);
    setSaving("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      await onText(t);
      setSaving("saved");
    }, 700);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  return (
    <section className="mt-4 rounded-2xl border border-line-soft bg-panel/70 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[14px] font-semibold">
          {n}. soru <span className="font-normal text-muted">· klasik · {q.maxPoints} puan</span>
        </p>
        <span className="text-[11.5px] text-faint">{saving === "saving" ? "Kaydediliyor…" : saving === "saved" ? "Kaydedildi" : ""}</span>
      </div>
      {q.prompt && <p className="mt-1.5 whitespace-pre-wrap text-[14.5px] leading-relaxed text-fg-2">{q.prompt}</p>}
      <textarea
        value={text}
        disabled={locked}
        onChange={(e) => change(e.target.value.slice(0, EXAM_LIMITS.answer))}
        placeholder="Cevabını yaz (formül için $x^2$ gibi) ya da çözümünü kâğıda yazıp fotoğrafını ekle."
        rows={4}
        className="mt-3 w-full resize-y rounded-xl border border-line bg-ink/60 px-3 py-2.5 text-[15px] outline-hidden focus:border-focus/60 disabled:opacity-60"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setUploading(true);
            await onPhoto(f);
            setUploading(false);
          }}
        />
        {!locked && (
          <Button variant="secondary" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
            {!uploading && <ImagePlus className="size-4" />} {a?.image ? "Fotoğrafı değiştir" : "Çözümün fotoğrafını ekle"}
          </Button>
        )}
        {a?.image && (
          <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel-2 p-1 pr-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={a.image.url} alt="Çözüm fotoğrafı" className="h-12 w-16 rounded-md object-cover" />
            {!locked && (
              <button onClick={onRemovePhoto} aria-label="Fotoğrafı kaldır" className="grid size-6 place-items-center rounded text-muted hover:text-danger">
                <X className="size-4" />
              </button>
            )}
          </span>
        )}
      </div>
    </section>
  );
}

function ModRunning({ view, info, exam, confirm }: Props & { view: ExamView; info: ExamInfo }) {
  const mod = view.mod!;
  const [keys, setKeys] = useState<(string | null)[]>(() => mod.questions.map((q) => q.key));
  const [showKey, setShowKey] = useState(false);
  const letters = EXAM_LETTERS.slice(0, info.options);
  const done = mod.progress.filter((p) => p.submitted).length;

  return (
    <Shell>
      <section className="rounded-2xl border border-line-soft bg-panel/70 p-4">
        <div className="flex items-center justify-between">
          <p className="text-[14.5px] font-semibold">Katılımcılar</p>
          <span className="text-[12.5px] text-muted">
            {done}/{mod.progress.length} teslim etti
          </span>
        </div>
        <ul className="mt-3 space-y-2">
          {mod.progress.map((p) => (
            <li key={p.memberId} className="flex items-center gap-3">
              <Avatar id={p.memberId} name={p.nickname} size={28} />
              <span className="min-w-0 flex-1 truncate text-[14px]">{p.nickname}</span>
              <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-line sm:block">
                <div className="h-full rounded-full bg-info" style={{ width: `${(p.answered / info.questions.length) * 100}%` }} />
              </div>
              <span className="w-14 text-right font-mono text-[12.5px] tabular-nums text-muted">
                {p.answered}/{info.questions.length}
              </span>
              {p.submitted ? <CheckCircle2 className="size-4 text-break" aria-label="Teslim etti" /> : <CircleDashed className="size-4 text-faint" aria-label="Devam ediyor" />}
            </li>
          ))}
          {mod.progress.length === 0 && <li className="text-[13px] text-muted">Henüz kimse cevaplamadı.</li>}
        </ul>
        <p className="mt-3 text-[12px] text-faint">Cevapları kopya olmasın diye süre bitene kadar sen de göremezsin.</p>
      </section>

      {mod.questions.some((q) => q.type === "mc") && (
        <section className="mt-4 rounded-2xl border border-line-soft bg-panel/70 p-4">
          <button onClick={() => setShowKey((v) => !v)} className="flex w-full items-center justify-between text-left">
            <span className="text-[14.5px] font-semibold">Cevap anahtarı</span>
            <span className="inline-flex items-center gap-1 text-[12.5px] text-muted">
              {mod.questions.filter((q) => q.type === "mc" && q.key).length}/{mod.questions.filter((q) => q.type === "mc").length} girildi
              <ChevronDown className={cn("size-4 transition", showKey && "rotate-180")} />
            </span>
          </button>
          {showKey && (
            <>
              <div className="mt-3 grid gap-1 sm:grid-cols-2">
                {mod.questions.map((q, i) =>
                  q.type === "mc" ? (
                    <Bubbles key={i} n={i + 1} letters={letters} value={keys[i]} tone="key" onPick={(l) => setKeys((k) => Object.assign([...k], { [i]: k[i] === l ? null : l }))} />
                  ) : null,
                )}
              </div>
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => void exam.run("exam:key", { key: keys }, "Cevap anahtarı kaydedildi.")}>
                <Check className="size-4" /> Anahtarı kaydet
              </Button>
            </>
          )}
        </section>
      )}

      <div className="mt-6 flex justify-center">
        <Button
          variant="danger"
          onClick={() =>
            confirm({
              title: "Deneme şimdi bitirilsin mi?",
              text: "Süre beklenmeden herkesin formu kilitlenir ve puanlamaya geçilir.",
              label: "Denemeyi bitir",
              run: () => void exam.run("exam:end", {}, "Deneme bitti. Puanlamaya geçebilirsin."),
            })
          }
        >
          Denemeyi şimdi bitir
        </Button>
      </div>
    </Shell>
  );
}

// ---------- Süre bitince (öğrenci) ----------

function Waiting({ view, info }: { view: ExamView; info: ExamInfo }) {
  const answered = view.mine.filter((a) => a.choice || a.text || a.image).length;
  return (
    <Shell className="grid min-h-full place-items-center">
      <div className="animate-fade-up text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-2xl border border-info/25 bg-info/10">
          <Loader2 className="size-7 animate-spin text-info" />
        </span>
        <h3 className="mt-5 text-2xl font-bold tracking-tight">Süre doldu</h3>
        <p className="mx-auto mt-2 max-w-sm text-pretty text-[14.5px] leading-relaxed text-fg-2">
          {info.title}: {answered}/{info.questions.length} soruyu cevapladın. Moderatör puanlamayı bitirip sonuçları yayımlayınca karnen burada görünecek.
        </p>
      </div>
    </Shell>
  );
}

/**
 * Klasik cevapların yapay zekâya (Gemini, ABD) gönderilmesi için öğrencinin açık rızası (KVKK m.9).
 * Onay yoksa cevap asistana hiç gitmez, denemeyi hazırlayan kişi elle puanlar. Sonuçlar yayımlanana kadar geri alınabilir.
 */
function AiConsentCard({ consent, exam }: { consent: boolean; exam: ExamController }) {
  const [adult, setAdult] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = async (on: boolean) => {
    setBusy(true);
    await exam.run("exam:aiConsent", { on, adult: on ? adult : undefined }, on ? "Onayın kaydedildi." : "Onayın geri alındı.");
    setBusy(false);
  };

  if (consent)
    return (
      <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-info/25 bg-info/[0.06] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-fg-2">
        <Sparkles className="size-3.5 shrink-0 text-info" />
        <span className="min-w-0 flex-1">
          Klasik cevaplarının yapay zekâ ile puan önerisi almasına onay verdin. Adın gönderilmez; cevabına kimlik bilgisi yazma.
        </span>
        <button disabled={busy} onClick={() => void set(false)} className="text-muted underline underline-offset-2 hover:text-fg">
          Onayı geri al
        </button>
      </p>
    );

  return (
    <div className="mt-4 rounded-2xl border border-info/25 bg-info/[0.06] p-4">
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        <Sparkles className="size-4 text-info" /> Yapay zekâ ile puanlama (isteğe bağlı)
      </p>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-fg-2">
        Denemeyi hazırlayan kişi, klasik cevaplarına puan önerisi almak için Google&apos;ın yapay zekâ hizmetini (Gemini, ABD)
        kullanabilir. Onay vermek zorunlu değil: vermezsen cevapların oraya gönderilmez, denemeyi hazırlayan kişi elle puanlar.{" "}
        <a href="/aydinlatma" target="_blank" className="underline hover:text-fg">
          Ayrıntı
        </a>
      </p>
      <div className="mt-3 space-y-2.5">
        <Checkbox id="exam-ai-adult" checked={adult} onChange={setAdult}>
          18 yaşından büyüğüm.
        </Checkbox>
        <Checkbox id="exam-ai-transfer" checked={transfer} onChange={setTransfer}>
          Klasik cevaplarımın ve cevap fotoğraflarımın, puan önerisi için yurt dışına (ABD, Google) gönderilmesine açık rıza
          veriyorum. ABD&apos;de kişisel verilerin Türkiye&apos;deki kadar korunmayabileceğini ve Google&apos;ın bu verilere
          erişebileceğini biliyorum.
        </Checkbox>
      </div>
      <Button variant="secondary" size="sm" className="mt-3" disabled={!adult || !transfer} loading={busy} onClick={() => void set(true)}>
        <Check className="size-4" /> Onay veriyorum
      </Button>
    </div>
  );
}

// ---------- Puanlama ve onay (moderatör) ----------

function Grading({ view, info, exam, confirm }: Props & { view: ExamView; info: ExamInfo }) {
  const mod = view.mod!;
  const letters = EXAM_LETTERS.slice(0, info.options);
  const [keys, setKeys] = useState<(string | null)[]>(() => mod.questions.map((q) => q.key));
  const [hideNames, setHideNames] = useState(false);
  const [grading, setGrading] = useState(false);

  const mcQs = mod.questions.map((q, i) => ({ q, i })).filter((x) => x.q.type === "mc");
  const openQs = mod.questions.map((q, i) => ({ q, i })).filter((x) => x.q.type === "open");
  const missingKeys = mcQs.filter(({ i }) => !keys[i]).length;
  const savedKeysMissing = mcQs.filter(({ q }) => !q.key).length;

  const allOpen = openQs.flatMap(({ i }) =>
    mod.answers.map((m) => ({ m, a: m.answers.find((a) => a.q === i) })).filter(({ a }) => a && (a.text || a.image)),
  );
  const pendingAi = allOpen.filter(({ a }) => a!.aiStatus === "pending").length;
  const notScored = allOpen.filter(({ a }) => a!.score === null).length;
  const unsent = allOpen.filter(({ a }) => a!.score === null && a!.aiStatus !== "pending" && a!.aiStatus !== "done");
  // Onay vermeyenlerin cevapları asistana gönderilmez (KVKK m.9)
  const suggestable = unsent.filter(({ m }) => m.aiConsent).length;
  const noConsent = unsent.length - suggestable;

  const keyChanged = keys.some((k, i) => k !== mod.questions[i].key);
  const blocker = savedKeysMissing > 0 || keyChanged ? "Önce cevap anahtarını tamamlayıp kaydet." : notScored > 0 ? `${notScored} klasik cevap onay bekliyor.` : null;

  return (
    <Shell>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12.5px] font-semibold uppercase tracking-wider text-focus">Puanlama</p>
          <h2 className="mt-1 text-[24px] font-bold tracking-tight">{info.title}</h2>
          <p className="text-[13px] text-muted">{mod.answers.length} katılımcı · süre doldu</p>
        </div>
      </div>

      {/* 1. Cevap anahtarı */}
      {mcQs.length > 0 && (
        <section className="mt-6 rounded-2xl border border-line-soft bg-panel/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[15px] font-semibold">1. Cevap anahtarı</p>
            <span className={cn("text-[12.5px]", missingKeys ? "text-warn" : "text-break")}>{missingKeys ? `${missingKeys} soru eksik` : "Tamam"}</span>
          </div>
          <div className="mt-3 grid gap-1 sm:grid-cols-2">
            {mcQs.map(({ i }) => (
              <Bubbles key={i} n={i + 1} letters={letters} value={keys[i]} tone="key" onPick={(l) => setKeys((k) => Object.assign([...k], { [i]: k[i] === l ? null : l }))} />
            ))}
          </div>
          {keyChanged && (
            <Button variant="primary" size="sm" className="mt-3" onClick={() => void exam.run("exam:key", { key: keys }, "Cevap anahtarı kaydedildi.")}>
              <Check className="size-4" /> Anahtarı kaydet
            </Button>
          )}
        </section>
      )}

      {/* 2. Klasik sorular */}
      {openQs.length > 0 && (
        <section className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-info/25 bg-info/[0.06] p-4">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold">{mcQs.length ? "2. " : "1. "}Klasik sorular</p>
              <p className="mt-0.5 text-[13px] text-fg-2">
                Asistan her cevaba puan ve gerekçe <strong className="text-fg">önerir</strong>; öğrenciler yalnızca senin onayladığın puanı görür.
              </p>
              {noConsent > 0 && (
                <p className="mt-1 text-[12.5px] text-muted">
                  {noConsent} cevabın sahibi yapay zekâ puanlamasına onay vermedi; bunları elle puanla.
                </p>
              )}
            </div>
            <Button
              variant="primary"
              size="sm"
              loading={grading || pendingAi > 0}
              disabled={suggestable === 0}
              onClick={async () => {
                setGrading(true);
                await exam.run<number>("exam:aiGrade");
                setGrading(false);
              }}
            >
              <Sparkles className="size-4" />
              {pendingAi > 0 ? `Asistan puanlıyor (${pendingAi})` : suggestable ? `Asistanla puanla (${suggestable})` : "Öneriler hazır"}
            </Button>
          </div>

          {openQs.map(({ q, i }) => (
            <OpenGrading key={i} q={q} i={i} mod={mod} exam={exam} />
          ))}
        </section>
      )}

      {/* 3. Yayımla */}
      <section className="mt-6 rounded-2xl border border-line-soft bg-panel/70 p-4">
        <p className="text-[15px] font-semibold">{(mcQs.length ? 1 : 0) + (openQs.length ? 1 : 0) + 1}. Sonuçları yayımla</p>
        <label className="mt-3 flex cursor-pointer items-center gap-3 text-[14px] text-fg-2">
          <input type="checkbox" checked={hideNames} onChange={(e) => setHideNames(e.target.checked)} className="size-4 accent-[#ff6b4a]" />
          Sıralamada isimleri gizle (herkes yalnızca kendi adını görür)
        </label>
        {blocker && (
          <p className="mt-3 flex items-center gap-2 text-[13px] text-warn">
            <AlertTriangle className="size-4" /> {blocker}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" disabled={!!blocker} onClick={() => void exam.run("exam:publish", { hideNames }, "Sonuçlar yayımlandı!")}>
            <Trophy className="size-4" /> Sonuçları yayımla
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              confirm({
                title: "Deneme silinsin mi?",
                text: "Tüm cevaplar ve puanlar herkes için silinir. Bu işlem geri alınamaz.",
                label: "Denemeyi sil",
                run: () => void exam.run("exam:discard", {}, "Deneme silindi."),
              })
            }
          >
            <Trash2 className="size-4" /> Denemeyi sil
          </Button>
        </div>
      </section>
    </Shell>
  );
}

function OpenGrading({ q, i, mod, exam }: { q: ExamQuestion; i: number; mod: NonNullable<ExamView["mod"]>; exam: ExamController }) {
  const rows = mod.answers.map((m) => ({ m, a: m.answers.find((a) => a.q === i) }));
  const answered = rows.filter(({ a }) => a && (a.text || a.image));
  const blanks = rows.length - answered.length;
  const waiting = answered.filter(({ a }) => a!.score === null && a!.aiScore !== null).length;

  return (
    <div className="rounded-2xl border border-line-soft bg-panel/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold">
            {i + 1}. soru <span className="font-normal text-muted">· {q.maxPoints} puan</span>
          </p>
          <p className="mt-1 whitespace-pre-wrap text-[13.5px] text-fg-2">{q.prompt}</p>
          {q.rubric && <p className="mt-1 text-[12.5px] text-muted">Ölçüt: {q.rubric}</p>}
        </div>
        {waiting > 0 && (
          <Button variant="secondary" size="sm" onClick={() => void exam.run<number>("exam:approve", { q: i }, `${waiting} öneri onaylandı.`)}>
            <Check className="size-4" /> Önerilerin hepsini onayla ({waiting})
          </Button>
        )}
      </div>
      <div className="mt-3 space-y-3">
        {answered.map(({ m, a }) => (
          <GradeRow key={m.memberId} memberId={m.memberId} nickname={m.nickname} aiConsent={m.aiConsent} a={a!} max={q.maxPoints} onScore={(s) => void exam.run("exam:score", { memberId: m.memberId, q: i, score: s })} />
        ))}
        {blanks > 0 && <p className="text-[12.5px] text-faint">{blanks} kişi bu soruyu boş bıraktı (yayımlanınca 0 puan sayılır).</p>}
      </div>
    </div>
  );
}

function GradeRow({
  memberId,
  nickname,
  aiConsent,
  a,
  max,
  onScore,
}: {
  memberId: string;
  nickname: string;
  aiConsent: boolean;
  a: ExamAnswer;
  max: number;
  onScore: (s: number | null) => void;
}) {
  const [edit, setEdit] = useState(false);
  const [zoom, setZoom] = useState(false);
  const steps = max <= 10 ? Array.from({ length: max + 1 }, (_, k) => k) : [0, Math.round(max / 4), Math.round(max / 2), Math.round((3 * max) / 4), max];
  const approved = a.score !== null;

  return (
    <div className={cn("rounded-xl border p-3", approved ? "border-break/25 bg-break/[0.04]" : "border-line bg-ink/40")}>
      <div className="flex items-center gap-2.5">
        <Avatar id={memberId} name={nickname} size={26} />
        <span className="flex-1 truncate text-[13.5px] font-semibold">{nickname}</span>
        {approved && !edit ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded-lg bg-break/15 px-2 py-0.5 font-mono text-[13px] font-semibold text-break">
              {a.score}/{max}
            </span>
            <button onClick={() => setEdit(true)} className="text-[12px] text-muted underline-offset-2 hover:text-fg hover:underline">
              Değiştir
            </button>
          </span>
        ) : null}
      </div>
      {a.text && <div className="mt-2 rounded-lg bg-panel-2/70 px-3 py-2"><Markdown variant="chat">{a.text}</Markdown></div>}
      {a.image && (
        <button onClick={() => setZoom((z) => !z)} className="mt-2 block" aria-label="Fotoğrafı büyüt">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={a.image.url} alt={`${nickname} çözüm fotoğrafı`} className={cn("rounded-lg border border-line-soft bg-white object-contain", zoom ? "max-h-[70vh] w-full" : "max-h-44")} />
        </button>
      )}

      {/* Asistan önerisi */}
      <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-info/20 bg-info/[0.06] px-3 py-2 text-[13px]">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-info" />
        {a.aiStatus === "pending" ? (
          <span className="inline-flex items-center gap-1.5 text-muted">
            <Loader2 className="size-3.5 animate-spin" /> Asistan değerlendiriyor…
          </span>
        ) : a.aiStatus === "done" ? (
          <span className="text-fg-2">
            <strong className="text-info">Öneri: {a.aiScore}/{max}</strong> · {a.aiFeedback}
          </span>
        ) : a.aiStatus === "error" && aiConsent ? (
          <span className="text-warn">Asistan bu cevabı değerlendiremedi; elle puanla.</span>
        ) : !aiConsent ? (
          <span className="text-muted">Öğrenci yapay zekâ puanlamasına onay vermedi; bu cevap asistana gönderilmez. Elle puanla.</span>
        ) : (
          <span className="text-muted">Henüz öneri yok. “Asistanla puanla”ya bas ya da elle puanla.</span>
        )}
      </div>

      {(!approved || edit) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {a.aiStatus === "done" && a.aiScore !== null && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                onScore(a.aiScore);
                setEdit(false);
              }}
            >
              <Check className="size-4" /> Öneriyi onayla ({a.aiScore})
            </Button>
          )}
          <span className="px-1 text-[12px] text-muted">ya da puan seç:</span>
          {steps.map((s) => (
            <button
              key={s}
              onClick={() => {
                onScore(s);
                setEdit(false);
              }}
              className={cn(
                "grid h-8 min-w-8 place-items-center rounded-lg border px-2 font-mono text-[12.5px] transition",
                a.score === s ? "border-break bg-break/15 text-break" : "border-line text-fg-2 hover:border-faint hover:text-fg",
              )}
            >
              {s}
            </button>
          ))}
          {edit && (
            <button onClick={() => setEdit(false)} className="ml-1 text-[12px] text-muted hover:text-fg">
              Vazgeç
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Sonuçlar ----------

function Results({ view, info, me, exam, confirm }: Props & { view: ExamView; info: ExamInfo }) {
  const isMod = canModerate(me.role);
  const results = view.results ?? [];
  const mineR = results.find((r) => r.memberId === me.id);
  const letters = EXAM_LETTERS.slice(0, info.options);
  const mine = new Map(view.mine.map((a) => [a.q, a]));
  const [showDetail, setShowDetail] = useState(true);
  const openIdx = info.questions.map((q, i) => (q.type === "open" ? i : -1)).filter((i) => i >= 0);
  const mcIdx = info.questions.map((q, i) => (q.type === "mc" ? i : -1)).filter((i) => i >= 0);

  return (
    <Shell>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12.5px] font-semibold uppercase tracking-wider text-break">Sonuçlar</p>
          <h2 className="mt-1 text-[24px] font-bold tracking-tight">{info.title}</h2>
        </div>
        {isMod && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              confirm({
                title: "Yeni deneme hazırlansın mı?",
                text: "Bu denemenin sonuçları herkes için silinir.",
                label: "Yeni deneme",
                run: () => void exam.run("exam:discard"),
              })
            }
          >
            <RotateCcw className="size-4" /> Yeni deneme
          </Button>
        )}
      </div>

      {mineR && <ScoreCard r={mineR} info={info} total={results.length} />}

      {mineR && (
        <section className="mt-4 rounded-2xl border border-line-soft bg-panel/70 p-4">
          <button onClick={() => setShowDetail((v) => !v)} className="flex w-full items-center justify-between text-left">
            <span className="text-[15px] font-semibold">Cevaplarım</span>
            <ChevronDown className={cn("size-4 text-muted transition", showDetail && "rotate-180")} />
          </button>
          {showDetail && (
            <>
              {mcIdx.length > 0 && (
                <div className="mt-3 grid gap-0.5 sm:grid-cols-2">
                  {mcIdx.map((i) => (
                    <Bubbles key={i} n={i + 1} letters={letters} value={mine.get(i)?.choice ?? null} correct={view.key?.[i] ?? null} />
                  ))}
                </div>
              )}
              {openIdx.map((i) => {
                const a = mine.get(i);
                return (
                  <div key={i} className="mt-3 rounded-xl border border-line-soft bg-ink/40 p-3">
                    <p className="flex items-center justify-between text-[13.5px] font-semibold">
                      <span>{i + 1}. soru · klasik</span>
                      <span className="rounded-lg bg-break/15 px-2 py-0.5 font-mono text-break">
                        {a?.score ?? 0}/{info.questions[i].maxPoints}
                      </span>
                    </p>
                    {a?.text && <div className="mt-2"><Markdown variant="chat">{a.text}</Markdown></div>}
                    {a?.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.image.url} alt="Çözüm fotoğrafım" className="mt-2 max-h-40 rounded-lg border border-line-soft bg-white" />
                    )}
                    {a?.aiFeedback && a.score === a.aiScore && <p className="mt-2 text-[13px] text-fg-2">💬 {a.aiFeedback}</p>}
                    {view.key?.[i] && <p className="mt-1.5 text-[12.5px] text-muted">Ölçüt: {view.key[i]}</p>}
                  </div>
                );
              })}
            </>
          )}
        </section>
      )}

      <section className="mt-4 rounded-2xl border border-line-soft bg-panel/70 p-4">
        <p className="flex items-center gap-2 text-[15px] font-semibold">
          <Trophy className="size-4 text-warn" /> Sıralama
          {info.hideNames && !isMod && <span className="inline-flex items-center gap-1 text-[12px] font-normal text-muted"><EyeOff className="size-3.5" /> isimler gizli</span>}
        </p>
        <ol className="mt-3 space-y-1.5">
          {results.map((r) => (
            <li key={r.memberId} className={cn("flex items-center gap-3 rounded-xl px-2.5 py-2", r.memberId === me.id ? "bg-focus/10 ring-1 ring-focus/30" : "bg-panel-2/60")}>
              <span className={cn("grid size-7 shrink-0 place-items-center rounded-full font-mono text-[12.5px] font-semibold", r.rank === 1 ? "bg-warn/20 text-warn" : r.rank <= 3 ? "bg-info/15 text-info" : "bg-panel-3 text-muted")}>
                {r.rank}
              </span>
              <span className="min-w-0 flex-1 truncate text-[14px]">
                {r.nickname}
                {r.memberId === me.id && <span className="text-muted"> (sen)</span>}
              </span>
              {mcIdx.length > 0 && <span className="hidden font-mono text-[12.5px] text-muted sm:inline">net {r.net.toLocaleString("tr-TR")}</span>}
              {openIdx.length > 0 && <span className="hidden font-mono text-[12.5px] text-muted sm:inline">klasik {r.openScore}/{r.openMax}</span>}
              <span className="w-14 text-right font-mono text-[14px] font-semibold tabular-nums">{r.score100.toLocaleString("tr-TR")}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[12px] text-faint">Puan: her soru eşit ağırlıkta, 100 üzerinden. Test kısmında net, klasik kısımda onaylanan puan esas alınır.</p>
      </section>
    </Shell>
  );
}

function ScoreCard({ r, info, total }: { r: ExamResult; info: ExamInfo; total: number }) {
  const mc = info.questions.filter((q) => q.type === "mc").length;
  return (
    <section className="edge-light noise relative mt-5 overflow-hidden rounded-3xl bg-panel p-5 sm:p-6">
      <div className="glow-break absolute -right-20 -top-20 size-64 opacity-60 blur-2xl" />
      <div className="relative flex flex-wrap items-center gap-6">
        <div>
          <p className="text-[12.5px] text-muted">Puanın</p>
          <p className="font-display text-[56px] italic leading-none text-fg">{r.score100.toLocaleString("tr-TR")}</p>
          <p className="mt-1 text-[13px] text-fg-2">
            {total} kişi içinde <strong className="text-fg">{r.rank}.</strong>
          </p>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4">
          {mc > 0 && (
            <>
              <Stat label="Doğru" value={r.correct} tone="text-break" />
              <Stat label="Yanlış" value={r.wrong} tone="text-danger" />
              <Stat label="Boş" value={r.blank} tone="text-muted" />
              <Stat label={info.penalty ? `Net (${info.penalty} yanlış 1 doğru)` : "Net"} value={r.net.toLocaleString("tr-TR")} tone="text-fg" />
            </>
          )}
          {r.openMax > 0 && <Stat label="Klasik" value={`${r.openScore}/${r.openMax}`} tone="text-info" />}
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone: string }) {
  return (
    <div className="rounded-xl border border-line-soft bg-ink/40 px-3 py-2">
      <p className={cn("font-mono text-[20px] font-semibold tabular-nums", tone)}>{value}</p>
      <p className="text-[11.5px] leading-tight text-muted">{label}</p>
    </div>
  );
}

export function ExamBadge({ info, now }: { info: ExamInfo | null | undefined; now: number }) {
  if (!info || info.status !== "running") return null;
  return <span className="font-mono text-[11px] text-danger">{formatClock(Math.max(0, info.endsAt - now))}</span>;
}

