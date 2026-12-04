import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Plus } from "lucide-react";
import { Logo } from "@/components/Logo";
import { SiteFooter } from "@/components/SiteFooter";
import { PublicRoomsBrowser } from "@/components/rooms/PublicRooms";
import { CreatePublicHeaderLink } from "@/components/rooms/PublicClosed";

export const metadata: Metadata = {
  title: "Açık odalar",
  description: "Şu an çalışan herkese açık odalar: YKS, LGS, KPSS ve daha fazlası. Üyelik olmadan katıl, birlikte çalış.",
};

export default function Page() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="bg-grid absolute inset-x-0 top-0 h-[600px]" />
        <div className="aurora-a absolute -left-48 -top-48 size-[620px] rounded-full bg-focus/[0.12] blur-[120px]" />
      </div>

      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Logo />
        <Link href="/" className="ml-auto inline-flex items-center gap-1.5 text-[13.5px] text-fg-2 transition hover:text-fg">
          <ArrowLeft className="size-4" /> <span className="hidden sm:inline">Ana sayfa</span>
        </Link>
        <CreatePublicHeaderLink className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel/70 px-3 py-1.5 text-[13px] text-fg-2 backdrop-blur transition hover:text-fg">
          <Plus className="size-4" /> Açık oda kur
        </CreatePublicHeaderLink>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <h1 className="text-[36px] font-bold leading-[1.05] tracking-[-0.03em] sm:text-[48px]">
          Açık <span className="font-display text-[1.1em] font-normal italic text-gradient">odalar</span>
        </h1>
        <p className="mt-3 max-w-xl text-pretty text-[16px] leading-relaxed text-fg-2">
          Şu an çalışan herkese açık odalar. Birine katıl, takma adını yaz, hemen başla. Takma adlar listede görünmez.
        </p>
        <div className="mt-8">
          <PublicRoomsBrowser />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
