// Kod çalıştırıcının Cloudflare Worker'ı için dosyaları hazırlar (cloudflare/runner/public):
//   runner.html                  sandbox çerçevesi (components/room/code/frame.ts ile aynı)
//   pyodide/<sürüm>/...          Python ve numpy / pandas / matplotlib dosyaları
//   _headers                     CORS, önbellek ve güvenlik başlıkları
//
//   npm run runner:build     yalnızca hazırlar
//   npm run runner:deploy    hazırlar ve Cloudflare'e yükler
//
// Pyodide sürümü ya da frame.ts değişince yeniden yüklenmeli (sitenin yeni sürümüyle birlikte).

import fs from "node:fs/promises";
import path from "node:path";
import { FRAME_CSP, FRAME_SRC } from "../components/room/code/frame";

const root = process.cwd();
const pkgDir = path.join(root, "node_modules", "pyodide");
const version: string = JSON.parse(await fs.readFile(path.join(pkgDir, "package.json"), "utf8")).version;
const vendorDir = path.join(root, "vendor", "pyodide", version);
const out = path.join(root, "cloudflare", "runner", "public");
const pyOut = path.join(out, "pyodide", version);

const PY_FILES = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
// Cloudflare'in tek dosya sınırı 25 MiB
const MAX = 25 * 1024 * 1024;

await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(pyOut, { recursive: true });

let wheels: string[] = [];
try {
  wheels = (await fs.readdir(vendorDir)).filter((f) => f.endsWith(".whl"));
} catch {
  console.warn(`! ${path.relative(root, vendorDir)} yok: önce "npm run pyodide:paketler" çalıştır (numpy/pandas/matplotlib olmadan devam ediliyor).`);
}

let total = 0;
for (const [dir, name] of [...PY_FILES.map((f) => [pkgDir, f]), ...wheels.map((f) => [vendorDir, f])]) {
  const src = path.join(dir, name);
  const size = (await fs.stat(src)).size;
  if (size > MAX) throw new Error(`${name} ${(size / 1048576).toFixed(1)} MB: Cloudflare sınırını (25 MiB) aşıyor.`);
  await fs.copyFile(src, path.join(pyOut, name));
  total += size;
}

await fs.writeFile(path.join(out, "runner.html"), FRAME_SRC);

// Çerçeve kimliksiz (sandbox) açıldığı için dosyalar her kökene açık olmalı
const headers = `/*
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: cross-origin
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer

/pyodide/*
  Cache-Control: public, max-age=31536000, immutable

/runner.html
  Content-Security-Policy: ${FRAME_CSP}
  Cache-Control: no-cache
`;
await fs.writeFile(path.join(out, "_headers"), headers);

console.log(`✓ Çalıştırıcı hazır: ${path.relative(root, out)} (Pyodide ${version}, ${PY_FILES.length + wheels.length} dosya, ${(total / 1048576).toFixed(1)} MB)`);
