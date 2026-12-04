import Link from "next/link";
import { FeedbackButton } from "./Feedback";
import { Logo } from "./Logo";

export function SiteFooter() {
  return (
    <footer className="border-t border-line-soft">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <Logo />
          <p className="text-sm text-muted">Birlikte odaklan, birlikte başar.</p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-fg-2">
          <Link href="/pass" className="font-medium text-pass hover:brightness-110">Oda Pass</Link>
          <Link href="/kosullar" className="hover:text-fg">Kullanım Koşulları</Link>
          <Link href="/aydinlatma" className="hover:text-fg">KVKK Aydınlatma Metni</Link>
          <Link href="/gizlilik" className="hover:text-fg">Gizlilik ve Çerezler</Link>
          <Link href="/iade" className="hover:text-fg">İade Politikası</Link>
          <FeedbackButton className="hover:text-fg">Geri bildirim</FeedbackButton>
        </nav>
      </div>
      <div className="mx-auto max-w-6xl px-4 pb-8 text-xs text-faint sm:px-6">© {new Date().getFullYear()} Odakoda</div>
    </footer>
  );
}
