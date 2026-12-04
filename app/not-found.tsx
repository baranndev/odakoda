import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6">
        <Logo />
      </header>
      <main className="grid flex-1 place-items-center px-4 pb-24 text-center">
        <div>
          <p className="font-display text-7xl italic text-focus">404</p>
          <h1 className="mt-4 text-2xl font-bold">Burada bir şey yok</h1>
          <p className="mt-2 text-fg-2">Aradığın sayfa taşınmış ya da hiç var olmamış olabilir.</p>
          <Link href="/" className="mt-8 inline-block rounded-xl bg-focus px-5 py-2.5 text-sm font-semibold text-[#1a0c07]">
            Ana sayfaya dön
          </Link>
        </div>
      </main>
    </div>
  );
}
