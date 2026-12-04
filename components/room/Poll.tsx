"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { BarChart3, Check, ChevronDown, ChevronUp, Crown, Eye, EyeOff, Lock, Plus, Square, Trash2, X } from "lucide-react";
import { Button, ErrorNote, Input, Label, Modal, cn } from "../ui";
import { POLL_LIMITS, type PollView, type PollVoters } from "@/lib/shared/types";

// ---------- Küçük yardımcılar ----------

/** Sayı değişince yumuşakça sayar (ör. 3 → 4) */
function useTween(value: number, ms = 600) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    if (a === value) return;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const v = a + (value - a) * e;
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

function Pct({ value }: { value: number }) {
  const v = useTween(value);
  return <>%{Math.round(v)}</>;
}

/** Kalan süre halkası */
function CountdownRing({ createdAt, endsAt, now }: { createdAt: number; endsAt: number; now: number }) {
  const total = Math.max(1, endsAt - createdAt);
  const left = Math.max(0, endsAt - now);
  const frac = left / total;
  const R = 9;
  const C = 2 * Math.PI * R;
  const urgent = left < 10_000;
  return (
    <span className="relative grid size-8 shrink-0 place-items-center" title="Kalan süre">
      <svg viewBox="0 0 24 24" className="absolute inset-0 -rotate-90">
        <circle cx="12" cy="12" r={R} fill="none" stroke="var(--color-line)" strokeWidth="2.5" />
        <circle
          cx="12"
          cy="12"
          r={R}
          fill="none"
          stroke={urgent ? "var(--color-danger)" : "var(--color-focus)"}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - frac)}
          style={{ transition: "stroke-dashoffset 0.5s linear, stroke 0.3s" }}
        />
      </svg>
      <span className={cn("relative font-mono text-[10px] font-semibold", urgent ? "text-danger" : "text-fg-2")}>
        {Math.ceil(left / 1000)}
      </span>
    </span>
  );
}

const BURST_COLORS = ["#ff6b4a", "#ff9a5c", "#ffd27a", "#3ad8a0", "#7c9cff", "#e58cff"];

/** Anket bitince kazanan şıktan saçılan küçük konfeti */
function Burst() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => {
        const ang = (Math.PI * 2 * i) / 26 + Math.random() * 0.4;
        const dist = 50 + Math.random() * 70;
        return {
          dx: Math.cos(ang) * dist,
          dy: Math.sin(ang) * dist - 20,
          rot: Math.random() * 360,
          delay: Math.random() * 0.12,
          color: BURST_COLORS[i % BURST_COLORS.length],
          w: 4 + Math.random() * 4,
          round: Math.random() > 0.6,
        };
      }),
    [],
  );
  return (
    <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 z-10">
      {pieces.map((p, i) => (
        <span
          key={i}
          className="poll-burst absolute block"
          style={
            {
              width: p.w,
              height: p.round ? p.w : p.w * 1.6,
              background: p.color,
              borderRadius: p.round ? 999 : 2,
              animationDelay: `${p.delay}s`,
              "--dx": `${p.dx}px`,
              "--dy": `${p.dy}px`,
              "--rot": `${p.rot}deg`,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
}

// ---------- Anket kartı ----------

export function PollCard({
  poll,
  myVote,
  voters,
  isMod,
  now,
  onVote,
  onEnd,
  onClear,
}: {
  poll: PollView;
  myVote: number | null;
  voters: PollVoters | null;
  isMod: boolean;
  now: number;
  onVote: (option: number) => void;
  onEnd: () => void;
  onClear: () => void;
}) {
  const [min, setMin] = useState(false);
  const [showVoters, setShowVoters] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [burst, setBurst] = useState(false);

  // Yeni anket gelince kart açılsın
  useEffect(() => {
    setMin(false);
    setShowVoters(false);
  }, [poll.id]);

  // Anket bitince kazanan için konfeti (anket açıkken izleyenlerde; sonradan girenlerde değil)
  const wasOpen = useRef(!poll.ended);
  useEffect(() => {
    if (poll.ended && wasOpen.current && poll.total > 0) {
      setBurst(true);
      setMin(false);
      const t = setTimeout(() => setBurst(false), 1600);
      wasOpen.current = false;
      return () => clearTimeout(t);
    }
    wasOpen.current = !poll.ended;
  }, [poll.ended, poll.total]);

  if (dismissed === poll.id) return null;

  const max = Math.max(...poll.counts);
  const winners = poll.ended && poll.total > 0 ? new Set(poll.counts.flatMap((c, i) => (c === max ? [i] : []))) : new Set<number>();
  const visibleVoters = isMod && voters?.pollId === poll.id ? voters : null;

  if (min)
    return (
      <button
        onClick={() => setMin(false)}
        className="poll-drop ml-auto flex max-w-full items-center gap-2 rounded-full border border-focus/40 bg-panel-2/95 py-1.5 pl-2.5 pr-3 text-[12.5px] shadow-xl backdrop-blur"
      >
        <span className="relative grid size-5 place-items-center">
          {!poll.ended && <span className="absolute inset-0 animate-ping rounded-full bg-focus/40" />}
          <BarChart3 className="relative size-3.5 text-focus" />
        </span>
        <span className="truncate font-medium">{poll.question}</span>
        <span className="shrink-0 font-mono text-muted">{poll.total} oy</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted" />
      </button>
    );

  return (
    <section
      key={poll.id}
      aria-label="Anket"
      className={cn(
        "poll-drop relative ml-auto w-full overflow-hidden rounded-2xl border bg-panel/95 p-4 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)] backdrop-blur",
        poll.ended ? "border-break/40" : "border-focus/40",
      )}
    >
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute -right-16 -top-16 size-40 rounded-full blur-3xl",
          poll.ended ? "bg-break/15" : "bg-focus/15",
        )}
      />

      <div className="relative flex items-start gap-2.5">
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-xl",
            poll.ended ? "bg-break/15 text-break" : "bg-focus/15 text-focus",
          )}
        >
          <BarChart3 className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
            {poll.ended ? "Anket bitti" : "Anket"} · {poll.createdBy}
          </p>
          <h3 className="mt-0.5 break-words text-[15px] font-semibold leading-snug">{poll.question}</h3>
        </div>
        {!poll.ended && poll.endsAt && <CountdownRing createdAt={poll.createdAt} endsAt={poll.endsAt} now={now} />}
        <button
          onClick={() => setMin(true)}
          aria-label="Anketi küçült"
          className="grid size-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-panel-3 hover:text-fg"
        >
          <ChevronUp className="size-4" />
        </button>
        {poll.ended && !isMod && (
          <button
            onClick={() => setDismissed(poll.id)}
            aria-label="Anketi kapat"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-panel-3 hover:text-fg"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      <ul className="relative mt-3.5 space-y-2">
        {poll.options.map((o, i) => {
          const pct = poll.total ? (poll.counts[i] / poll.total) * 100 : 0;
          const mine = myVote === i;
          const win = winners.has(i);
          const names = visibleVoters?.byOption[i] ?? [];
          return (
            <li key={i} className="poll-row relative" style={{ animationDelay: `${80 + i * 60}ms` }}>
              <button
                onClick={() => onVote(i)}
                disabled={poll.ended}
                aria-pressed={mine}
                className={cn(
                  "group relative w-full overflow-hidden rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-default",
                  win
                    ? "poll-win border-break/60 bg-break/5"
                    : mine
                      ? "border-focus/70 bg-focus/5"
                      : "border-line bg-panel-2/60 enabled:hover:border-faint enabled:active:scale-[0.99]",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "absolute inset-y-0 left-0 rounded-r-lg transition-[width] duration-700 ease-[cubic-bezier(.2,.8,.2,1)]",
                    win ? "poll-shine bg-break/25" : mine ? "bg-focus/25" : "bg-fg/[0.07]",
                  )}
                  style={{ width: `${pct}%` }}
                />
                <span className="relative flex items-center gap-2.5">
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full border transition",
                      win ? "border-break bg-break text-ink" : mine ? "border-focus bg-focus text-ink" : "border-faint",
                    )}
                  >
                    {win ? <Crown key="c" className="poll-crown size-3" /> : mine && <Check key="m" className="poll-check size-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-[13.5px] font-medium">{o}</span>
                  <span className="shrink-0 text-right">
                    <span key={poll.counts[i]} className="poll-bump inline-block font-mono text-[12px] text-fg-2">
                      {poll.counts[i]}
                    </span>
                    <span className="ml-1.5 inline-block w-9 font-mono text-[12px] text-muted">
                      <Pct value={pct} />
                    </span>
                  </span>
                </span>
                {showVoters && visibleVoters && (
                  <span className="relative mt-1.5 block animate-[fade-up_.25s_ease-out_both] pl-7 text-[11.5px] leading-snug text-muted">
                    {names.length ? names.join(", ") : "Kimse seçmedi"}
                  </span>
                )}
              </button>
              {win && burst && <Burst />}
            </li>
          );
        })}
      </ul>

      <div className="relative mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-mono text-[12px] text-muted">{poll.total} oy</span>
        {!poll.ended && myVote === null && <span className="text-[12px] text-focus">Bir şık seç</span>}
        {!poll.ended && myVote !== null && <span className="text-[12px] text-muted">Değiştirmek için başka şıkka bas</span>}
        <div className="ml-auto flex items-center gap-1.5">
          {visibleVoters && (
            <button
              onClick={() => setShowVoters((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-fg-2 transition hover:bg-panel-3 hover:text-fg"
            >
              {showVoters ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} Kim ne dedi
            </button>
          )}
          {isMod && !poll.ended && (
            <button
              onClick={onEnd}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[12.5px] text-fg-2 transition hover:bg-panel-3 hover:text-fg"
            >
              <Square className="size-3" /> Bitir
            </button>
          )}
          {isMod && poll.ended && (
            <button
              onClick={onClear}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[12.5px] text-fg-2 transition hover:bg-panel-3 hover:text-fg"
              title="Anketi herkesin ekranından kaldır"
            >
              <Trash2 className="size-3.5" /> Kaldır
            </button>
          )}
        </div>
      </div>
      <p className="relative mt-2 flex items-center gap-1.5 text-[11px] text-faint">
        <Lock className="size-3 shrink-0" />
        Oylar herkese isimsiz görünür; kimin ne dediğini yalnızca oda sahibi ve moderatörler görür.
      </p>
    </section>
  );
}

// ---------- Anket oluşturma ----------

const TEMPLATES: { label: string; question: string; options: string[] }[] = [
  { label: "Evet / Hayır", question: "", options: ["Evet", "Hayır"] },
  { label: "Anladım / Takıldım", question: "Anlaşıldı mı?", options: ["👍 Anladım", "✋ Takıldım"] },
  { label: "Mola süresi", question: "Mola kaç dakika olsun?", options: ["5 dakika", "10 dakika", "15 dakika"] },
  { label: "1–5 puan", question: "", options: ["1", "2", "3", "4", "5"] },
];

const DURATION_LABEL: Record<number, string> = { 0: "Süresiz", 30: "30 sn", 60: "1 dk", 120: "2 dk", 300: "5 dk" };

export function PollCreateModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (body: { question: string; options: string[]; durationSec: number }) => Promise<boolean>;
}) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [duration, setDuration] = useState(60);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuestion("");
    setOptions(["", ""]);
    setDuration(60);
    setError("");
  }, [open]);

  const applyTemplate = (t: (typeof TEMPLATES)[number]) => {
    if (t.question || !question.trim()) setQuestion(t.question || question);
    setOptions([...t.options]);
    setError("");
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = question.trim();
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (q.length < POLL_LIMITS.question.min) return setError("Soruyu yaz.");
    if (opts.length < POLL_LIMITS.options.min) return setError("En az iki şık yaz.");
    if (new Set(opts.map((o) => o.toLocaleLowerCase("tr"))).size !== opts.length) return setError("Aynı şıkkı iki kez yazdın.");
    setBusy(true);
    const ok = await onCreate({ question: q, options: opts, durationSec: duration });
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title="Hızlı anket" description="Odadaki herkesin ekranında belirir; oylar canlı sayılır.">
      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATES.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => applyTemplate(t)}
              className="rounded-full border border-line bg-panel-2 px-3 py-1 text-[12.5px] text-fg-2 transition hover:border-faint hover:text-fg"
            >
              {t.label}
            </button>
          ))}
        </div>

        <div>
          <Label htmlFor="poll-q">Soru</Label>
          <Input
            id="poll-q"
            data-autofocus
            value={question}
            maxLength={POLL_LIMITS.question.max}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Örn. Bu konuyu tekrar anlatayım mı?"
          />
        </div>

        <div>
          <Label>Şıklar</Label>
          <div className="space-y-2">
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line font-mono text-[11px] text-muted">
                  {i + 1}
                </span>
                <Input
                  value={o}
                  maxLength={POLL_LIMITS.option.max}
                  onChange={(e) => setOptions((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder={`${i + 1}. şık`}
                />
                {options.length > POLL_LIMITS.options.min && (
                  <button
                    type="button"
                    onClick={() => setOptions((list) => list.filter((_, j) => j !== i))}
                    aria-label={`${i + 1}. şıkkı kaldır`}
                    className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-panel-3 hover:text-danger"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
          {options.length < POLL_LIMITS.options.max && (
            <button
              type="button"
              onClick={() => setOptions((list) => [...list, ""])}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] text-focus transition hover:bg-focus/10"
            >
              <Plus className="size-4" /> Şık ekle
            </button>
          )}
        </div>

        <div>
          <Label>Süre</Label>
          <div className="flex flex-wrap gap-1.5">
            {POLL_LIMITS.durations.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDuration(d)}
                aria-pressed={duration === d}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-[13px] transition",
                  duration === d ? "border-focus bg-focus/10 text-fg" : "border-line text-fg-2 hover:border-faint",
                )}
              >
                {DURATION_LABEL[d]}
              </button>
            ))}
          </div>
        </div>

        <ErrorNote>{error}</ErrorNote>
        <p className="flex items-center gap-1.5 text-[12px] text-muted">
          <Lock className="size-3.5 shrink-0" /> Oylar herkese isimsiz görünür; sen ve moderatörler kimin ne dediğini görebilirsiniz.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            <BarChart3 className="size-4" /> Anketi başlat
          </Button>
        </div>
      </form>
    </Modal>
  );
}
