import {
  ArrowRight,
  Check,
  ChevronDown,
  FileText,
  Film,
  Hash,
  ImageIcon,
  Link2,
  Lock,
  MonitorUp,
  QrCode,
  Scale,
  ShieldCheck,
  Timer,
  Type,
  UserPlus,
  Users,
  Volume2,
  Zap,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { PublicRoomsSection } from "@/components/rooms/PublicRooms";
import { HomeActions } from "@/components/EntryDialogs";
import { InstallButton } from "@/components/InstallButton";
import { SiteFooter } from "@/components/SiteFooter";
import { ProductStage } from "@/components/landing/ProductStage";
import { PomodoroMock } from "@/components/landing/LiveBits";

const AUDIENCE = [
  "YKS hazırlığı",
  "LGS kampı",
  "KPSS çalışma grubu",
  "Vize – final haftası",
  "Kodlama kampı",
  "Yabancı dil pratiği",
  "Tez ve ödev",
  "Proje ekibi",
  "ALES – YDS",
  "Sınav öncesi tekrar",
];

const STEPS = [
  { icon: Hash, title: "Odanı kur", text: "Oda adını ve takma adını yaz. Hesap, e-posta, şifre yok." },
  { icon: UserPlus, title: "Arkadaşlarını çağır", text: "Linki gönder ya da QR kodu göster. Herkes tek tıkla içeride." },
  { icon: Timer, title: "Sayacı başlat", text: "25 dakika birlikte odaklanın, 5 dakika mola. Süre dolunca oda kendini siler." },
];

const FAQ = [
  ["Üye olmam gerekiyor mu?", "Hayır. Bir takma ad yazman yeterli. E-posta, telefon ya da şifre istemiyoruz."],
  ["Bir odada kaç kişi olabilir?", "En fazla 10 kişi. Oda sahibi isterse odayı kilitleyip yeni katılımı kapatabilir."],
  ["Sesli görüşmeler kaydediliyor mu?", "Hayır. Ses, kamera ve ekran paylaşımı yalnızca canlı aktarılır, hiçbir yerde kaydedilmez."],
  [
    "Oda neden 30 dakika sonra siliniyor?",
    "Odakoda bir sohbet uygulaması değil, bir çalışma seansı aracı. Her seans temiz bir sayfayla başlar, dikkat dağıtan eski mesajlar birikmez. Yeni bir oda kurmak 10 saniye sürer.",
  ],
  [
    "Ekran sesini ayrı duyabilir miyim?",
    "Evet. Paylaşılan ekranın sesi konuşma sesinden ayrı gelir. Her izleyici ekran sesini ve her kişinin sesini kendisi %0–200 arası ayarlar.",
  ],
  [
    "Ücretli mi?",
    "Hayır, Odakoda'yı kullanmak ücretsiz: oda kurmak, sesli görüşme, ekran paylaşımı ve tüm araçlar bedava. Yalnızca 30 dakika yetmezse isteğe bağlı Oda Pass alabilirsin. Bir Pass odayı herkes için 2 saat uzatır; paketler ve fiyatlar Oda Pass sayfasında.",
  ],
] as const;

/** Sabit desenli, dekoratif QR görünümü. */
function QrArt() {
  const n = 21;
  const finder = (x: number, y: number) =>
    [[0, 0], [n - 7, 0], [0, n - 7]].some(([fx, fy]) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7);
  const cells: [number, number][] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) if (!finder(x, y) && ((x * 7 + y * 13 + x * y) % 5 < 2)) cells.push([x, y]);
  return (
    <svg viewBox={`-1 -1 ${n + 2} ${n + 2}`} className="size-full" aria-hidden>
      <rect x="-1" y="-1" width={n + 2} height={n + 2} rx="2" fill="#eceef4" />
      {[[0, 0], [n - 7, 0], [0, n - 7]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y} width="7" height="7" rx="1.6" fill="#0a0c11" />
          <rect x={x + 1} y={y + 1} width="5" height="5" rx="1" fill="#eceef4" />
          <rect x={x + 2} y={y + 2} width="3" height="3" rx="0.7" fill="#ff6b4a" />
        </g>
      ))}
      {cells.map(([x, y]) => (
        <rect key={`${x}.${y}`} x={x + 0.08} y={y + 0.08} width="0.84" height="0.84" rx="0.25" fill="#0a0c11" />
      ))}
    </svg>
  );
}

function SectionHead({ kicker, title, text }: { kicker: string; title: React.ReactNode; text?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="inline-flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.16em] text-focus">
        <span className="h-px w-6 bg-focus/50" />
        {kicker}
        <span className="h-px w-6 bg-focus/50" />
      </p>
      <h2 className="mt-4 text-balance text-[32px] font-bold leading-[1.1] tracking-[-0.02em] sm:text-[44px]">{title}</h2>
      {text && <p className="mt-4 text-pretty text-[16.5px] leading-relaxed text-fg-2">{text}</p>}
    </div>
  );
}

function Card({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={`edge-light noise relative flex flex-col overflow-hidden rounded-3xl bg-panel/80 p-6 transition-colors hover:bg-panel sm:p-7 ${className}`}>
      {children}
    </div>
  );
}

function CardTitle({ icon: Icon, title, text }: { icon: typeof Hash; title: string; text: string }) {
  return (
    <div className="relative">
      <span className="grid size-10 place-items-center rounded-xl border border-line bg-panel-3">
        <Icon className="size-5 text-focus" />
      </span>
      <h3 className="mt-5 text-[17px] font-semibold tracking-tight">{title}</h3>
      <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

export default function Home() {
  return (
    <div className="relative overflow-x-clip">
      {/* Arka plan: ızgara + yavaş hareket eden ışıklar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[1100px] overflow-hidden">
        <div className="bg-grid absolute inset-0" />
        <div className="aurora-a absolute -left-40 -top-40 size-[640px] rounded-full bg-focus/[0.13] blur-[120px]" />
        <div className="aurora-b absolute -right-40 top-10 size-[560px] rounded-full bg-info/[0.10] blur-[120px]" />
      </div>

      {/* Üst menü */}
      <header className="sticky top-0 z-40 border-b border-transparent backdrop-blur-xl [background:linear-gradient(to_bottom,rgba(10,12,17,0.85),rgba(10,12,17,0.55))]">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-4 sm:px-6">
          <Logo />
          <nav className="hidden items-center gap-7 text-[14px] text-fg-2 md:flex">
            <a href="/odalar" className="transition hover:text-fg">Açık odalar</a>
            <a href="#nasil" className="transition hover:text-fg">Nasıl çalışır?</a>
            <a href="#ozellikler" className="transition hover:text-fg">Özellikler</a>
            <a href="#gizlilik" className="transition hover:text-fg">Gizlilik</a>
            <a href="#sss" className="transition hover:text-fg">SSS</a>
          </nav>
          <div className="ml-auto">
            <div className="flex items-center gap-2">
              <InstallButton />
              <HomeActions only="create" size="sm" className="h-9 px-3.5" />
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* HERO */}
        <section className="mx-auto max-w-6xl px-4 pb-20 pt-14 text-center sm:px-6 sm:pt-20">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-panel/70 py-1 pl-1 pr-3.5 text-[12.5px] text-fg-2 backdrop-blur">
              <span className="rounded-full bg-break/15 px-2 py-0.5 text-[11px] font-semibold text-break">Yeni</span>
              Sesli kanallar ve ekran paylaşımı açıldı
            </span>
            <h1 className="mx-auto mt-7 max-w-4xl text-[46px] font-bold leading-[0.98] tracking-[-0.035em] sm:text-[72px] lg:text-[84px]">
              Birlikte <span className="font-display text-[1.1em] font-normal italic text-gradient">odaklan.</span>
              <br />
              <span className="text-fg/90">Sonra mola ver.</span>
            </h1>
            <p className="mx-auto mt-7 max-w-xl text-pretty text-[17.5px] leading-relaxed text-fg-2">
              Arkadaşlarınla saniyeler içinde bir çalışma odası kur. Ortak Pomodoro ile aynı ritimde çalışın, takıldığınız
              soruyu ekranda gösterin. 30 dakika dolunca oda tüm içeriğiyle silinir.
            </p>
            <div className="mt-10 flex justify-center">
              <HomeActions />
            </div>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[13px] text-muted">
              {["Üyelik yok", "En fazla 10 kişi", "Ses kaydı yok", "Ücretsiz"].map((t) => (
                <span key={t} className="inline-flex items-center gap-1.5">
                  <Check className="size-3.5 text-break" /> {t}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-16 animate-fade-up [animation-delay:150ms] sm:mt-20">
            <ProductStage />
          </div>
        </section>

        {/* KİMLER İÇİN */}
        <section className="border-y border-line-soft bg-panel/30 py-7">
          <p className="mb-5 text-center text-[12px] font-medium uppercase tracking-[0.2em] text-faint">
            Tek başına zor, birlikte kolay
          </p>
          <div className="mask-fade-x overflow-hidden">
            <div className="marquee flex w-max gap-3">
              {[...AUDIENCE, ...AUDIENCE].map((a, i) => (
                <span
                  key={i}
                  className="whitespace-nowrap rounded-full border border-line-soft bg-panel/70 px-4 py-2 text-[14px] text-fg-2"
                >
                  {a}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* AÇIK ODALAR */}
        <PublicRoomsSection />

        {/* NASIL ÇALIŞIR */}
        <section id="nasil" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-28 sm:px-6">
          <SectionHead kicker="Nasıl çalışır" title="Üç adımda çalışma seansı." text="Kurulum yok, indirme yok. Tarayıcın yeterli." />
          <ol className="relative mt-16 grid gap-5 md:grid-cols-3">
            <div className="absolute left-[16%] right-[16%] top-[38px] hidden h-px bg-gradient-to-r from-transparent via-line to-transparent md:block" />
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="relative text-center">
                <span className="relative mx-auto grid size-[76px] place-items-center rounded-3xl border border-line bg-panel-2 shadow-[0_20px_50px_-20px_rgba(255,107,74,0.45)]">
                  <Icon className="size-7 text-focus" />
                  <span className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full border border-line bg-ink font-mono text-[12px] text-fg-2">
                    {i + 1}
                  </span>
                </span>
                <h3 className="mt-6 text-lg font-semibold">{title}</h3>
                <p className="mx-auto mt-2 max-w-xs text-[15px] leading-relaxed text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ÖZELLİKLER */}
        <section id="ozellikler" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-28 sm:px-6">
          <SectionHead
            kicker="Özellikler"
            title={
              <>
                <span className="block">Ders çalışmak için gereken her&nbsp;şey.</span>
                <span className="block text-muted">Fazlası değil.</span>
              </>
            }
          />

          <div className="mt-16 grid gap-4 lg:grid-cols-3">
            {/* Ekran paylaşımı: büyük kart */}
            <Card className="lg:col-span-2 lg:row-span-2">
              <CardTitle
                icon={MonitorUp}
                title="Akıcı ekran paylaşımı, ayrı ekran sesi"
                text="Soru çözerken netlik, ders videosu izlerken akıcılık. Ekran sesi konuşmadan ayrı gelir; herkes kendi duyduğunu ayarlar."
              />
              <div className="relative mt-7 grid flex-1 gap-4 sm:grid-cols-[1.35fr_1fr]">
                <div className="flex flex-col overflow-hidden rounded-2xl border border-line-soft bg-[#0d0f16] p-4">
                  <div className="flex items-center gap-1.5 text-[11px] text-muted">
                    <span className="size-1.5 rounded-full bg-break" /> Zeynep ekranını paylaşıyor
                  </div>
                  <p className="mt-3 font-display text-[26px] italic leading-tight text-fg-2">∫ x·eˣ dx = ?</p>
                  <div className="mt-3 space-y-1.5">
                    <div className="h-2 w-[85%] rounded-full bg-line" />
                    <div className="h-2 w-[65%] rounded-full bg-line" />
                    <div className="h-2 w-[72%] rounded-full bg-line-soft" />
                  </div>
                  <div className="mt-4 rounded-xl border border-line-soft bg-panel/60 p-3 font-mono text-[12px] leading-relaxed text-fg-2">
                    <p><span className="text-info">u</span> = x <span className="text-muted">·</span> <span className="text-focus">dv</span> = eˣ dx</p>
                    <p className="text-muted">∫u dv = uv − ∫v du</p>
                    <p>= x·eˣ − eˣ + C</p>
                  </div>
                  <div className="mt-auto flex flex-wrap gap-2 pt-4">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-break/40 bg-break/10 px-2.5 py-1 text-[11.5px] text-break">
                      <Type className="size-3.5" /> Netlik · 15 fps
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-[11.5px] text-muted">
                      <Zap className="size-3.5" /> Akıcılık · 30 fps
                    </span>
                  </div>
                </div>
                <div className="flex flex-col justify-between gap-3 rounded-2xl border border-line-soft bg-panel-2/80 p-4">
                  {[
                    ["Ekran sesi", 80, "#3ad8a0"],
                    ["Elif", 100, "#7c9cff"],
                    ["Mert", 60, "#3ad8a0"],
                    ["Zeynep", 125, "#ff9a5c"],
                  ].map(([label, v, c]) => (
                    <div key={label as string}>
                      <div className="flex justify-between text-[12px]">
                        <span className="inline-flex items-center gap-1.5 text-fg-2">
                          {label === "Ekran sesi" ? <MonitorUp className="size-3.5 text-break" /> : <Volume2 className="size-3.5" style={{ color: c as string }} />}
                          {label}
                        </span>
                        <span className="font-mono text-muted">%{v}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 rounded-full bg-line">
                        <div className="h-full rounded-full bg-break" style={{ width: `${(v as number) / 2}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="relative mt-auto grid grid-cols-3 gap-3 pt-7">
                {[
                  ["1080p", "keskin çözünürlük"],
                  ["2 ses", "konuşma ve ekran ayrı"],
                  ["%0–200", "kişi başı ses ayarı"],
                ].map(([v, l]) => (
                  <div key={v} className="rounded-2xl border border-line-soft bg-ink/40 px-4 py-3.5">
                    <p className="font-display text-[26px] italic leading-none text-fg sm:text-[30px]">{v}</p>
                    <p className="mt-1.5 text-[12px] leading-snug text-muted">{l}</p>
                  </div>
                ))}
              </div>
            </Card>

            {/* Pomodoro */}
            <Card>
              <CardTitle icon={Timer} title="Ortak Pomodoro" text="Herkes aynı sayacı görür. Mola herkese aynı anda gelir." />
              <div className="relative mt-auto flex justify-center pt-5">
                <PomodoroMock size={132} start={11 * 60 + 37} />
              </div>
            </Card>

            {/* Ses */}
            <Card>
              <CardTitle icon={Volume2} title="Sesli ve görüntülü" text="Takılınca sor, anlatınca dinle. Mikrofon ve kamera tek tıkla." />
              <div className="relative mt-auto flex h-20 items-end justify-center gap-1.5 pt-6">
                {Array.from({ length: 22 }).map((_, i) => (
                  <span
                    key={i}
                    className="eq-bar w-1.5 rounded-full bg-gradient-to-t from-focus to-focus-2"
                    style={{ height: `${30 + ((i * 37) % 70)}%`, animationDelay: `${(i % 7) * -0.15}s`, animationDuration: `${0.9 + (i % 4) * 0.2}s` }}
                  />
                ))}
              </div>
            </Card>

            {/* Metin kanalları */}
            <Card>
              <CardTitle icon={Hash} title="Metin kanalları" text="Not, resim, video ve PDF paylaş. Konulara göre istediğin kadar kanal aç." />
              <div className="relative mt-auto flex flex-wrap gap-2 pt-5">
                {[
                  [FileText, "ozet.pdf", "text-danger"],
                  [ImageIcon, "soru-12.png", "text-info"],
                  [Film, "anlatim.mp4", "text-break"],
                ].map(([I, n, c]) => {
                  const Icon = I as typeof Hash;
                  return (
                    <span key={n as string} className="inline-flex items-center gap-1.5 rounded-lg border border-line-soft bg-panel-2 px-2.5 py-1.5 text-[12.5px] text-fg-2">
                      <Icon className={`size-3.5 ${c}`} /> {n as string}
                    </span>
                  );
                })}
                <span className="inline-flex items-center rounded-lg px-1 py-1.5 text-[12px] text-muted">50 MB’a kadar</span>
              </div>
            </Card>

            {/* Davet */}
            <Card>
              <div className="relative flex items-start gap-5">
                <div className="flex-1">
                  <CardTitle icon={QrCode} title="Link ve QR ile davet" text="Tek link ya da QR kod. Telefon kamerası yeterli." />
                </div>
                <div className="mt-1 size-24 shrink-0 rotate-3 rounded-xl p-1.5 shadow-[0_20px_40px_-15px_rgba(0,0,0,0.8)] ring-1 ring-line">
                  <QrArt />
                </div>
              </div>
              <div className="h-5" />
              <div className="relative mt-auto flex items-center gap-2 rounded-xl border border-line-soft bg-ink/50 px-3 py-2 font-mono text-[12px] text-muted">
                <Link2 className="size-3.5 shrink-0" /> <span className="truncate">odakoda.com/oda/k7m2xq9a</span>
              </div>
            </Card>

            {/* Roller */}
            <Card>
              <CardTitle icon={Users} title="Roller ve kilit" text="Oda sahibi moderatör atar, odayı kilitler. Kilitliyken yeni kimse giremez." />
              <div className="relative mt-auto flex flex-wrap items-center gap-2 pt-5">
                <span className="rounded-md bg-focus/15 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-focus">Sahip</span>
                <span className="rounded-md bg-info/15 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-info">Mod</span>
                <span className="rounded-md bg-panel-3 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Üye</span>
                <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-warn/30 bg-warn/10 px-2.5 py-1 text-[11.5px] font-medium text-warn">
                  <Lock className="size-3" /> Kilitli
                </span>
              </div>
            </Card>
          </div>
        </section>

        {/* GİZLİLİK */}
        <section id="gizlilik" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-28 sm:px-6">
          <div className="edge-light noise relative overflow-hidden rounded-[32px] bg-panel p-7 sm:p-12">
            <div className="glow-break absolute -right-40 -top-40 size-[520px] opacity-60 blur-2xl" />
            <div className="relative">
              <ShieldCheck className="size-9 text-break" />
              <h2 className="mt-5 max-w-2xl text-[32px] font-bold leading-[1.1] tracking-[-0.02em] sm:text-[44px]">
                30 dakika sonra her şey silinir.
              </h2>
              <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-fg-2">
                Herkes ayrılırsa oda 5 dakika bekler; kimse dönmezse süresini beklemeden silinir. Sesli görüşmeler ve ekran
                paylaşımları hiçbir zaman kaydedilmez.
              </p>

              {/* Zaman çizelgesi */}
              <div className="mt-10">
                <div className="relative h-2 rounded-full bg-line-soft">
                  <div className="absolute inset-y-0 left-0 w-[83.3%] rounded-full bg-gradient-to-r from-focus to-focus-2" />
                  <div className="absolute inset-y-0 left-[83.3%] w-[16.7%] rounded-full bg-break/70" />
                  <div className="absolute inset-0 overflow-hidden rounded-full">
                    <div className="h-full w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent [animation:sweep_3.5s_ease-in-out_infinite]" />
                  </div>
                </div>
                <div className="relative mt-3 h-12 text-[12.5px]">
                  <div className="absolute left-0">
                    <p className="font-mono text-fg">00:00</p>
                    <p className="text-muted">Oda kuruldu</p>
                  </div>
                  <div className="absolute left-[83.3%] hidden -translate-x-1/2 text-center sm:block">
                    <p className="font-mono text-fg">25:00</p>
                    <p className="text-muted">Mola</p>
                  </div>
                  <div className="absolute right-0 text-right">
                    <p className="font-mono text-focus">30:00</p>
                    <p className="text-muted">Her şey silindi</p>
                  </div>
                </div>
              </div>

              <div className="mt-10 grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-line-soft bg-ink/40 p-5">
                  <p className="text-[13px] font-semibold text-fg">Oda ile birlikte silinir</p>
                  <ul className="mt-3 space-y-2 text-[14px] text-fg-2">
                    {["Mesajlar ve kanallar", "Resim, video ve PDF dosyaları", "Katılımcı listesi ve roller", "Ses, kamera, ekran: zaten hiç kaydedilmez"].map((t) => (
                      <li key={t} className="flex items-start gap-2">
                        <Check className="mt-0.5 size-4 shrink-0 text-break" /> {t}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-2xl border border-line-soft bg-ink/40 p-5">
                  <p className="inline-flex items-center gap-2 text-[13px] font-semibold text-fg">
                    <Scale className="size-4 text-info" /> Yasa gereği saklanır
                  </p>
                  <p className="mt-3 text-[14px] leading-relaxed text-fg-2">
                    5651 sayılı Kanun gereği bağlantı kayıtları (IP adresi, zaman, hangi odaya girildiği) yasal süre boyunca
                    tutulur. Mesaj içerikleri bu kayıtlarda <strong className="text-fg">yer almaz</strong>, dosyaların
                    yalnızca parmak izi tutulur. “Bildir” ile şikâyet edilen içerik inceleme için saklanır.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SSS */}
        <section id="sss" className="mx-auto max-w-3xl scroll-mt-20 px-4 pb-28 sm:px-6">
          <SectionHead kicker="SSS" title="Aklına takılanlar." />
          <div className="mt-12 divide-y divide-line-soft overflow-hidden rounded-3xl border border-line-soft bg-panel/60">
            {FAQ.map(([q, a]) => (
              <details key={q} className="faq group px-6 transition-colors open:bg-panel-2/60">
                <summary className="flex items-center justify-between gap-4 py-5 text-[15.5px] font-medium">
                  {q}
                  <ChevronDown className="faq-chevron size-4 shrink-0 text-muted transition-transform" />
                </summary>
                <p className="-mt-1 pb-5 text-[14.5px] leading-relaxed text-muted">{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* SON ÇAĞRI */}
        <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
          <div className="edge-light noise relative overflow-hidden rounded-[32px] bg-panel px-6 py-16 text-center sm:py-20">
            <div className="glow-focus absolute left-1/2 top-0 size-[600px] -translate-x-1/2 -translate-y-1/2 opacity-80 blur-2xl" />
            <div className="bg-grid absolute inset-0 opacity-60" />
            <div className="relative">
              <h2 className="font-display text-[48px] italic leading-none sm:text-[72px]">Hazırsan başlayalım.</h2>
              <p className="mx-auto mt-5 max-w-md text-[16.5px] text-fg-2">Bir oda kurman 10 saniye sürer. Linki at, sayacı başlat.</p>
              <div className="mt-9 flex justify-center">
                <HomeActions />
              </div>
              <a href="#nasil" className="mt-6 inline-flex items-center gap-1.5 text-[13.5px] text-muted transition hover:text-fg-2">
                Önce nasıl çalıştığına bak <ArrowRight className="size-3.5" />
              </a>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
