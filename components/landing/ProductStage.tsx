import {
  Clock,
  Coffee,
  FileText,
  Hash,
  Headphones,
  Lock,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Settings2,
  Video,
  Volume2,
} from "lucide-react";
import { PomodoroMock, RoomCountdown } from "./LiveBits";

const PEOPLE = [
  { name: "Elif", color: "#7c9cff", speaking: true },
  { name: "Mert", color: "#3ad8a0", muted: true },
  { name: "Zeynep", color: "#ff9a5c", screen: true },
];

function Dot({ name, color, size = 22 }: { name: string; color: string; size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full font-semibold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        color,
        background: `color-mix(in oklab, ${color} 22%, #151922)`,
        boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 35%, transparent)`,
      }}
    >
      {name[0]}
    </span>
  );
}

/** Ekran paylaşımında görünen örnek ders slaytı. */
function LessonSlide() {
  return (
    <div className="relative size-full overflow-hidden bg-[#0d0f16]">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(124,156,255,0.12),transparent_55%)]" />
      <div className="relative flex h-full flex-col px-[5%] pb-[5%] pt-10 sm:pt-14">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-info sm:text-[11px]">Türev · 4. ders</p>
        <p className="mt-1 text-[15px] font-bold tracking-tight sm:text-[22px]">Zincir kuralı</p>
        <p className="mt-2 font-display text-[16px] italic text-fg-2 sm:text-[24px]">
          (f∘g)′(x) = f′(g(x)) · g′(x)
        </p>
        <div className="mt-auto flex items-end gap-4">
          <svg viewBox="0 0 220 110" className="h-auto w-[58%] max-w-[260px]" aria-hidden>
            <path d="M10 100 H210 M20 105 V8" stroke="#2a3142" strokeWidth="1.5" />
            <path d="M20 96 C 70 94, 110 80, 140 52 S 190 12, 210 8" fill="none" stroke="#7c9cff" strokeWidth="2.5" />
            <path d="M92 104 L 196 22" stroke="#ff6b4a" strokeWidth="1.8" strokeDasharray="4 4" />
            <circle cx="140" cy="52" r="4.5" fill="#ff6b4a" />
          </svg>
          <div className="mb-1 hidden space-y-1.5 sm:block">
            {["u = 3x² + 1", "du/dx = 6x", "y′ = 5u⁴ · 6x"].map((t) => (
              <p key={t} className="rounded-md border border-line-soft bg-panel/70 px-2 py-1 font-mono text-[11px] text-fg-2">
                {t}
              </p>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProductStage() {
  return (
    <div className="relative mx-auto w-full max-w-6xl text-left">
      {/* Arkadaki ışık */}
      <div className="glow-focus absolute -inset-x-10 -top-20 bottom-10 -z-10 opacity-60 blur-3xl" />

      {/* Yüzen bilgi kartları */}
      <div className="float-y absolute -top-8 left-[14%] z-20 hidden items-center gap-2.5 rounded-2xl border border-line bg-panel-2/90 px-3.5 py-2.5 shadow-2xl backdrop-blur xl:flex">
        <span className="grid size-8 place-items-center rounded-xl bg-break/15">
          <Coffee className="size-4 text-break" />
        </span>
        <div>
          <p className="text-[12.5px] font-semibold">Mola herkese aynı anda</p>
          <p className="text-[11.5px] text-muted">Ortak sayaç · 25 + 5 dk</p>
        </div>
      </div>
      <div className="float-y absolute -bottom-8 right-[12%] z-20 hidden items-center gap-2.5 rounded-2xl border border-line bg-panel-2/90 px-3.5 py-2.5 shadow-2xl backdrop-blur [animation-delay:-3s] xl:flex">
        <span className="grid size-8 place-items-center rounded-xl bg-focus/15">
          <Clock className="size-4 text-focus" />
        </span>
        <div>
          <p className="text-[12.5px] font-semibold">30 dakika sonra silinir</p>
          <p className="text-[11.5px] text-muted">Mesajlar, dosyalar, kanallar</p>
        </div>
      </div>

      <div className="edge-light rounded-[26px] bg-white/[0.02] p-1.5 shadow-[0_50px_140px_-40px_rgba(0,0,0,0.95)] ring-1 ring-white/[0.04] backdrop-blur sm:p-2">
        <div className="noise relative overflow-hidden rounded-[20px] border border-line-soft bg-panel">
          {/* Pencere üst çubuğu */}
          <div className="flex items-center gap-3 border-b border-line-soft px-4 py-2.5">
            <div className="flex gap-1.5">
              <span className="size-2.5 rounded-full bg-[#2a3142]" />
              <span className="size-2.5 rounded-full bg-[#2a3142]" />
              <span className="size-2.5 rounded-full bg-[#2a3142]" />
            </div>
            <span className="mx-auto hidden items-center gap-1.5 rounded-lg border border-line-soft bg-ink/60 px-3 py-1 font-mono text-[11px] text-muted sm:inline-flex">
              <Lock className="size-3" /> odakoda.com/oda/k7m2xq9a
            </span>
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-0.5 text-[11px] text-fg-2 sm:ml-0">
              <Clock className="size-3" /> <RoomCountdown /> kaldı
            </span>
          </div>

          <div className="grid md:grid-cols-[190px_1fr] lg:grid-cols-[190px_1fr_230px]">
            {/* Kanallar */}
            <aside className="hidden border-r border-line-soft p-3 text-[13px] md:block">
              <p className="px-2 text-[13.5px] font-semibold">YKS Matematik Kampı</p>
              <p className="px-2 pb-3 font-mono text-[10px] tracking-wider text-faint">k7m2xq9a</p>
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-faint">Metin kanalları</p>
              <p className="flex items-center gap-1.5 px-2 py-1.5 text-muted"><Hash className="size-3.5" />genel</p>
              <p className="flex items-center gap-1.5 px-2 py-1.5 text-muted"><Hash className="size-3.5" />sorular</p>
              <p className="px-2 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-faint">Sesli kanallar</p>
              <p className="flex items-center gap-1.5 rounded-lg bg-panel-3 px-2 py-1.5 text-fg"><Volume2 className="size-3.5 text-focus" />Çalışma Salonu</p>
              <div className="ml-5 mt-1 space-y-1">
                {PEOPLE.map((p) => (
                  <p key={p.name} className="flex items-center gap-1.5 px-1 py-0.5 text-[12px] text-fg-2">
                    <Dot name={p.name} color={p.color} size={18} />
                    <span className="flex-1">{p.name}</span>
                    {p.screen && <MonitorUp className="size-3 text-break" />}
                    {p.muted && <MicOff className="size-3 text-danger/80" />}
                  </p>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-line-soft bg-ink/40 px-2.5 py-2">
                <span className="size-1.5 rounded-full bg-break shadow-[0_0_8px] shadow-break" />
                <span className="flex-1 text-[11.5px] font-semibold text-break">Sese bağlı</span>
                <Mic className="size-3.5 text-fg-2" />
                <Headphones className="size-3.5 text-fg-2" />
              </div>
            </aside>

            {/* Ekran paylaşımı */}
            <div className="flex min-w-0 flex-col gap-2.5 p-2.5 sm:p-3">
              <div className="relative aspect-video overflow-hidden rounded-xl border border-line-soft">
                <LessonSlide />
                <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[10.5px] font-medium backdrop-blur sm:text-[11.5px]">
                  <span className="size-1.5 rounded-full bg-break" /> Zeynep ekranını paylaşıyor
                </span>
                <div className="absolute bottom-2.5 left-2.5 hidden w-52 items-center gap-2 rounded-lg bg-black/60 px-2.5 py-1.5 backdrop-blur sm:flex">
                  <Volume2 className="size-3.5 text-fg-2" />
                  <div className="flex-1">
                    <div className="flex justify-between text-[10px] text-fg-2">
                      <span>Ekran sesi</span>
                      <span className="font-mono text-muted">%80</span>
                    </div>
                    <div className="mt-1 h-1 rounded-full bg-line">
                      <div className="h-full w-[40%] rounded-full bg-break" />
                    </div>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {PEOPLE.map((p) => (
                  <div
                    key={p.name}
                    className={`relative grid aspect-[16/10] place-items-center rounded-xl border bg-panel-2 ${p.speaking ? "speak-ring border-break" : "border-line-soft"}`}
                  >
                    <Dot name={p.name} color={p.color} size={30} />
                    <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px]">
                      {p.muted && <MicOff className="size-2.5 text-danger" />}
                      {p.name}
                      {p.screen && <MonitorUp className="size-2.5 text-break" />}
                    </span>
                    {p.speaking && (
                      <span className="absolute right-2 top-2 flex h-3 items-end gap-[2px]">
                        {[0, 1, 2].map((i) => (
                          <span key={i} className="eq-bar h-full w-[3px] rounded-full bg-break" style={{ animationDelay: `${i * 0.18}s` }} />
                        ))}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-center gap-1.5 pt-0.5">
                {[Mic, Headphones, Video, MonitorUp, Settings2].map((I, i) => (
                  <span
                    key={i}
                    className={`grid size-8 place-items-center rounded-lg border ${i === 3 ? "border-break/40 bg-break/15 text-break" : "border-line bg-panel-3 text-fg-2"}`}
                  >
                    <I className="size-3.5" />
                  </span>
                ))}
                <span className="ml-1 grid h-8 w-10 place-items-center rounded-lg bg-danger text-white">
                  <PhoneOff className="size-3.5" />
                </span>
              </div>
            </div>

            {/* Pomodoro + sohbet */}
            <aside className="hidden flex-col gap-3 border-l border-line-soft p-3 lg:flex">
              <div className="relative overflow-hidden rounded-xl border border-line-soft bg-panel-2 p-3">
                <div className="glow-focus absolute -right-10 -top-10 size-32 opacity-60 blur-xl" />
                <div className="relative flex items-center justify-between text-[11.5px]">
                  <span className="font-semibold text-fg-2">Pomodoro</span>
                  <span className="text-muted">3 seans</span>
                </div>
                <div className="relative mt-1 flex justify-center">
                  <PomodoroMock size={148} />
                </div>
              </div>
              <div className="flex-1 space-y-2.5 rounded-xl border border-line-soft bg-panel-2 p-3">
                <p className="flex items-center gap-1 text-[11px] font-semibold text-fg-2"><Hash className="size-3 text-muted" />sorular</p>
                <div className="flex gap-2">
                  <Dot name="Elif" color="#7c9cff" size={20} />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold">Elif</p>
                    <p className="text-[11.5px] leading-snug text-fg-2">12. soruyu ekranda açar mısın?</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Dot name="Mert" color="#3ad8a0" size={20} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold">Mert</p>
                    <div className="mt-1 flex items-center gap-2 rounded-lg border border-line-soft bg-ink/50 px-2 py-1.5">
                      <FileText className="size-4 shrink-0 text-danger" />
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-medium">turev-ozet.pdf</p>
                        <p className="text-[10px] text-muted">2,4 MB</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
