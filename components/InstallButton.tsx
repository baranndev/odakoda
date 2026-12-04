"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { isStandalone, usePwaInstall } from "./PwaRegister";

const isIos = () =>
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

/**
 * "Uygulamayı yükle": Chrome/Edge/Android'de tarayıcının kendi yükleme penceresini açar.
 * iPhone/iPad'de bu pencere olmadığı için "Paylaş → Ana Ekrana Ekle" adımlarını gösterir.
 * Uygulama zaten kuruluysa ya da uygulamanın içinden açıldıysa görünmez.
 */
export function InstallButton({ className }: { className?: string }) {
  const { state, install } = usePwaInstall();
  const [ios, setIos] = useState(false);
  const [standalone, setStandalone] = useState(true);
  const [help, setHelp] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIos(isIos());
    setStandalone(isStandalone());
  }, []);

  useEffect(() => {
    if (!help) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setHelp(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [help]);

  if (standalone || state === "installed") return null;
  if (state !== "ready" && !ios) return null;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => (state === "ready" ? void install() : setHelp((v) => !v))}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-panel/70 px-3 text-[13px] font-medium text-fg-2 backdrop-blur transition hover:border-faint hover:text-fg",
          className,
        )}
        title="Odakoda'yı telefonuna veya bilgisayarına uygulama olarak yükle"
      >
        <Download className="size-4" />
        <span className="hidden sm:inline">Uygulamayı yükle</span>
        <span className="sm:hidden">Yükle</span>
      </button>

      {help && (
        <div className="absolute right-0 top-full z-50 mt-2 w-72 animate-pop rounded-2xl border border-line bg-panel-2 p-4 text-left shadow-2xl">
          <div className="flex items-center justify-between">
            <p className="text-[14px] font-semibold">Ana ekrana ekle</p>
            <button onClick={() => setHelp(false)} aria-label="Kapat" className="grid size-7 place-items-center rounded-md text-muted hover:text-fg">
              <X className="size-4" />
            </button>
          </div>
          <ol className="mt-3 space-y-3 text-[13.5px] text-fg-2">
            <li className="flex items-start gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-info/15 text-info">
                <Share className="size-4" />
              </span>
              <span className="pt-1">Safari’nin alt çubuğundaki <strong className="text-fg">Paylaş</strong> düğmesine dokun.</span>
            </li>
            <li className="flex items-start gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-info/15 text-info">
                <SquarePlus className="size-4" />
              </span>
              <span className="pt-1">
                Listeden <strong className="text-fg">Ana Ekrana Ekle</strong>’yi seç, sonra <strong className="text-fg">Ekle</strong>’ye bas.
              </span>
            </li>
          </ol>
          <p className="mt-3 text-[12px] text-faint">Odakoda artık ana ekranında, tam ekran açılır.</p>
        </div>
      )}
    </div>
  );
}
