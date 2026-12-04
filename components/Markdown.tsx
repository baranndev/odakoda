"use client";

import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { cn } from "@/lib/cn";

/** Sohbette başlık, yatay çizgi ve dışarıdan resim yüklemeye izin verme (resim, IP adresini üçüncü kişilere sızdırır). */
const CHAT_DISALLOWED = ["h1", "h2", "h3", "h4", "h5", "h6", "hr", "img"];

/**
 * Güvenli Markdown + LaTeX gösterimi.
 * Ham HTML işlenmez (react-markdown varsayılanı); bağlantılar yeni sekmede ve referrer'sız açılır.
 *  - "answer": asistan cevapları
 *  - "chat": sohbet mesajları (satır sonları korunur, başlık/resim yok)
 */
/** Tek satırda yazılmış "$$...$$" formülünü ortalanmış blok formüle çevirir (kod blokları hariç). */
function displayMath(text: string) {
  if (!text.includes("$$")) return text;
  let fence = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*```/.test(line)) fence = !fence;
      if (fence) return line;
      const m = /^(\s*)\$\$([^$]+)\$\$\s*$/.exec(line);
      return m ? `${m[1]}$$\n${m[1]}${m[2].trim()}\n${m[1]}$$` : line;
    })
    .join("\n");
}

export const Markdown = memo(function Markdown({
  children,
  variant = "answer",
  className,
}: {
  children: string;
  variant?: "answer" | "chat";
  className?: string;
}) {
  const chat = variant === "chat";
  return (
    <div className={cn("md", chat && "md-chat", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }], ...(chat ? [remarkBreaks] : [])]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
        disallowedElements={chat ? CHAT_DISALLOWED : ["img"]}
        unwrapDisallowed
        components={{
          a: ({ href, children: c }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {c}
            </a>
          ),
        }}
      >
        {displayMath(children)}
      </ReactMarkdown>
    </div>
  );
});
