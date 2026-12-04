import { AlertTriangle } from "lucide-react";
import { Logo } from "@/components/Logo";
import { SiteFooter } from "@/components/SiteFooter";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <header className="mx-auto flex max-w-3xl items-center px-4 py-5 sm:px-6">
        <Logo />
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-6 sm:px-6">
        <div className="mb-10 flex gap-3 rounded-xl border border-warn/30 bg-warn/10 p-4 text-[13.5px] leading-relaxed text-[#ffd590]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>
            <strong>Boş şablon.</strong> Bu metni siteyi yayınlayan kişi kendisi yazmalıdır
            (<code>app/(legal)/</code> klasörü). Yayına almadan önce bir hukukçuya göstermen önerilir.
          </p>
        </div>
        <article className="prose-legal">{children}</article>
      </main>
      <SiteFooter />
    </div>
  );
}
