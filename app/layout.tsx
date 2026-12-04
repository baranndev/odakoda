import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Instrument_Serif } from "next/font/google";
import { PwaRegister } from "@/components/PwaRegister";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-jakarta",
  display: "swap",
});

const serif = Instrument_Serif({
  subsets: ["latin", "latin-ext"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Odakoda — Birlikte odaklan", template: "%s · Odakoda" },
  description:
    "30 dakikalık çalışma odaları. Ortak Pomodoro sayacı, metin ve sesli kanallar, ekran paylaşımı. Üyelik yok, ücretsiz.",
  robots: { index: true, follow: true },
  applicationName: "Odakoda",
  // iPhone: "Ana Ekrana Ekle" ile tam ekran, koyu durum çubuğu
  appleWebApp: { capable: true, title: "Odakoda", statusBarStyle: "black" },
  formatDetection: { telephone: false },
  // Site zaten koyu: Dark Reader eklentisi sayfayı değiştirmesin (renkleri bozar, React'te hydration uyarısı verir)
  other: { "darkreader-lock": "true" },
};

export const viewport: Viewport = {
  themeColor: "#0a0c11",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={`${jakarta.variable} ${serif.variable}`}>
      <body className="min-h-dvh">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
