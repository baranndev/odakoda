"use client";

import { useEffect } from "react";

/**
 * iPhone Safari klavye açılınca sayfa yüksekliğini küçültmez; yazma alanı klavyenin arkasında kalır.
 * Görünen alanın (visualViewport) yüksekliğini ve kaymasını CSS değişkenlerine yazar:
 *   --app-h   : görünen yükseklik (klavye açıkken klavyenin üstü kadar)
 *   --app-top : sayfanın yukarı kayma miktarı
 * Oda ekranı bu değişkenlerle sabitlenir; böylece yazma alanı hep klavyenin hemen üstünde kalır.
 */
export function useVisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        root.style.setProperty("--app-h", `${Math.round(vv.height)}px`);
        root.style.setProperty("--app-top", `${Math.round(vv.offsetTop)}px`);
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      root.style.removeProperty("--app-h");
      root.style.removeProperty("--app-top");
    };
  }, []);
}
