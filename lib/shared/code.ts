import pyodidePkg from "pyodide/package.json";

/**
 * Ortak kod editörü: odadaki herkes aynı dosyaları birlikte düzenler (Yjs), kod herkesin
 * kendi tarayıcısında çalışır (sunucuya yük yok).
 *
 * Belge yapısı:
 *   meta  (Y.Map)  dosya kimliği → { name, order }
 *   f:<id> (Y.Text) dosyanın içeriği
 */

export const PYODIDE_VERSION: string = pyodidePkg.version;

export const CODE_LIMITS = {
  files: 12,
  /** Tek dosya (karakter) */
  fileChars: 100_000,
  /** Tüm dosyalar toplamı (karakter) */
  totalChars: 300_000,
  /** Tek seferde gönderilebilecek değişiklik (bayt); soket sınırı 64 KB */
  updateBytes: 48 * 1024,
  nameLen: 40,
  /** Çıktı satırı / karakter sınırı (tarayıcıyı kilitlememek için) */
  outputChars: 200_000,
  /** Bir çalıştırma en fazla bu kadar sürebilir */
  runMs: 60_000,
} as const;

export type CodeLang = "python" | "javascript" | "typescript" | "html" | "css" | "text";

export interface CodeFileMeta {
  name: string;
  order: number;
}

export interface CodeFile extends CodeFileMeta {
  id: string;
}

export interface CodeSyncReply {
  /** Sunucudaki durumdan istemcide olmayan kısım */
  update: Uint8Array;
  /** Sunucunun durum vektörü: istemci kendinde olup sunucuda olmayanı gönderir */
  vector: Uint8Array;
  locked: boolean;
}

export function langOf(name: string): CodeLang {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "py") return "python";
  if (ext === "js" || ext === "mjs" || ext === "cjs") return "javascript";
  if (ext === "ts" || ext === "mts") return "typescript";
  if (ext === "html" || ext === "htm") return "html";
  if (ext === "css") return "css";
  return "text";
}

export const LANG_LABEL: Record<CodeLang, string> = {
  python: "Python",
  javascript: "JavaScript",
  typescript: "TypeScript",
  html: "HTML",
  css: "CSS",
  text: "Metin",
};

/** Çalıştırılabilir mi (HTML önizlemedir) */
export const runnable = (lang: CodeLang) => lang === "python" || lang === "javascript" || lang === "typescript" || lang === "html";

/** Dosya adı: harf, rakam, nokta, tire, alt çizgi; uzantı zorunlu */
export function cleanFileName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, "_").slice(0, CODE_LIMITS.nameLen);
  if (!/^[\p{L}\p{N}_-][\p{L}\p{N}._-]*\.[a-z0-9]{1,5}$/iu.test(name)) return null;
  return name;
}

export const TEMPLATES: { key: string; label: string; files: { name: string; text: string }[] }[] = [
  {
    key: "python",
    label: "Python",
    files: [
      {
        name: "main.py",
        text: `# Çalıştır'a bas (Ctrl+Enter). input() için girdileri alttaki "Girdi" kutusuna yaz.
isim = input("Adın ne? ")
print(f"Merhaba {isim}!")

kareler = [n * n for n in range(1, 6)]
print("Kareler:", kareler)
`,
      },
    ],
  },
  {
    key: "javascript",
    label: "JavaScript",
    files: [
      {
        name: "main.js",
        text: `// Çalıştır'a bas (Ctrl+Enter). console.log çıktısı aşağıda görünür.
const sayilar = [3, 1, 4, 1, 5, 9, 2, 6];
const sirali = [...sayilar].sort((a, b) => a - b);
console.log("Sıralı:", sirali);
console.log("Toplam:", sayilar.reduce((a, b) => a + b, 0));
`,
      },
    ],
  },
  {
    key: "typescript",
    label: "TypeScript",
    files: [
      {
        name: "main.ts",
        text: `// TypeScript tarayıcıda JavaScript'e çevrilip çalıştırılır (tip denetimi yapılmaz).
interface Ogrenci {
  ad: string;
  not: number;
}

const sinif: Ogrenci[] = [
  { ad: "Ayşe", not: 92 },
  { ad: "Mert", not: 78 },
  { ad: "Deniz", not: 85 },
];

const ortalama = sinif.reduce((t, o) => t + o.not, 0) / sinif.length;
console.log("Ortalama:", ortalama.toFixed(1));
`,
      },
    ],
  },
  {
    key: "web",
    label: "Web (HTML/CSS/JS)",
    files: [
      {
        name: "index.html",
        text: `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <h1>Merhaba!</h1>
    <button id="sayac">0 kez tıklandı</button>
    <script src="script.js"></script>
  </body>
</html>
`,
      },
      {
        name: "style.css",
        text: `body {
  font-family: system-ui, sans-serif;
  display: grid;
  place-items: center;
  min-height: 90vh;
  background: #f6f4ef;
}

button {
  padding: 10px 18px;
  border-radius: 10px;
  border: 0;
  background: #ff7a45;
  color: white;
  font-size: 16px;
  cursor: pointer;
}
`,
      },
      {
        name: "script.js",
        text: `let n = 0;
const btn = document.getElementById("sayac");
btn.addEventListener("click", () => {
  n++;
  btn.textContent = n + " kez tıklandı";
  console.log("tık", n);
});
`,
      },
    ],
  },
];

/**
 * Python'da kullanılabilen dış paketler (bağımlılıklarıyla). Dosyaları scripts/pyodide-packages.mjs
 * indirir; listeyi değiştirirsen orayı da güncelle.
 */
export const PY_PACKAGES = ["numpy", "pandas", "matplotlib"] as const;
