import type { Metadata } from "next";
import { Logo } from "@/components/Logo";
import { SiteFooter } from "@/components/SiteFooter";
import { SharedPdfView } from "@/components/notes/SharedPdfView";

export const metadata: Metadata = {
  title: "Paylaşılan çalışma notları",
  description: "Odakoda çalışma odasında birlikte hazırlanan notlar. Link 7 gün sonra kendiliğinden silinir.",
  // Kişisel notlar arama motorlarında listelenmesin
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="bg-grid absolute inset-x-0 top-0 h-[600px]" />
        <div className="aurora-a absolute -left-48 -top-48 size-[620px] rounded-full bg-focus/[0.12] blur-[120px]" />
      </div>
      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Logo />
      </header>
      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-4 sm:px-6 sm:pt-8">
        <SharedPdfView id={id} />
      </main>
      <SiteFooter />
    </div>
  );
}
