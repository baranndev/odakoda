import type { MetadataRoute } from "next";

/** Telefona "uygulama" olarak kurulabilmesi için uygulama tanımı (/manifest.webmanifest). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Odakoda — Birlikte odaklan",
    short_name: "Odakoda",
    description: "30 dakikalık çalışma odaları: ortak Pomodoro, sesli kanallar, beyaz tahta ve ders asistanı. Üyelik yok.",
    lang: "tr",
    dir: "ltr",
    start_url: "/?kaynak=uygulama",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0a0c11",
    theme_color: "#0a0c11",
    categories: ["education", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Simgeye uzun basınca çıkan kısayollar
    shortcuts: [
      {
        name: "Oda oluştur",
        short_name: "Oluştur",
        description: "Yeni bir çalışma odası kur",
        url: "/olustur",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Odaya katıl",
        short_name: "Katıl",
        description: "Davet linki ya da kodla bir odaya katıl",
        url: "/katil",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
