import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Sayfa etiketlerini (manifest, iPhone simgesi, tema rengi) her tarayıcıda <head> içine koy.
  // Next.js varsayılanı bunları gerçek tarayıcılarda sayfanın sonuna akıtıyor; o zaman
  // tarayıcılar uygulamayı "kurulabilir" bulmuyor. Metadata'mız sabit olduğu için hız farkı yok.
  htmlLimitedBots: /.*/,
  // Geliştirme sırasında telefondan denemek için Cloudflare geçici tüneline izin ver
  allowedDevOrigins: ["*.trycloudflare.com"],
};

export default nextConfig;
