"use client";

import { CODE_LIMITS, PY_PACKAGES, PYODIDE_VERSION } from "@/lib/shared/code";
import { FRAME_SRC } from "./frame";

/**
 * Kod çalıştırıcı. Kod; kimliği olmayan (sandbox, opak köken) gizli bir çerçevedeki Web Worker'da çalışır:
 * sitenin çerezlerine, oturum bilgisine ve sayfaya erişemez. Durdur'a basınca ya da süre dolunca
 * çerçeve tamamen yok edilir (sonsuz döngüler de durur).
 */

export type OutStream = "stdout" | "stderr" | "stdin" | "info";
export type RunnerEvent =
  | { type: "out"; stream: OutStream; text: string }
  | { type: "status"; text: string }
  /** matplotlib grafiği (PNG, base64) */
  | { type: "image"; data: string }
  | { type: "started" }
  | { type: "done"; ok: boolean; ms?: number };

export interface RunRequest {
  lang: "python" | "javascript";
  /** Çalıştırılacak dosyanın adı ve içeriği */
  entry: string;
  code: string;
  /** Python: içe aktarılabilecek diğer .py dosyaları */
  modules?: { name: string; text: string }[];
  stdin: string;
}

/**
 * Çalıştırıcının ayrı adresi (Cloudflare Worker, cloudflare/runner). Ayarlıysa çerçeve ve Python dosyaları
 * oradan gelir: kod sitenin alan adından tamamen ayrı bir yerde çalışır, büyük dosyalar sunucumuzdan inmez.
 * Ayarlı değilse (ör. geliştirme) çerçeve sayfanın içinden kurulur, dosyalar /pyodide yolundan gelir.
 */
const RUNNER_URL = (process.env.NEXT_PUBLIC_RUNNER_URL ?? "").replace(/\/+$/, "");
const PY_BASE = `${RUNNER_URL}/pyodide/${PYODIDE_VERSION}/`;

const PY_FILES = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
let pyAssets: Promise<Record<string, ArrayBuffer>> | null = null;

/** Python dosyaları (~13 MB) ana sayfaya indirilir; tarayıcı önbelleğinde kalır */
function loadPyAssets() {
  if (!pyAssets) {
    pyAssets = Promise.all(
      PY_FILES.map(async (name) => {
        const r = await fetch(PY_BASE + name);
        if (!r.ok) throw new Error(`${name} indirilemedi (${r.status})`);
        return [name, await r.arrayBuffer()] as const;
      }),
    ).then((list) => Object.fromEntries(list));
    pyAssets.catch(() => (pyAssets = null));
  }
  return pyAssets;
}

interface LockPkg {
  file_name: string;
  depends?: string[];
  imports?: string[];
}
let lockIndex: { pkgs: Record<string, LockPkg>; byImport: Map<string, string> } | null = null;

function readLock(buf: ArrayBuffer) {
  if (!lockIndex) {
    const pkgs = (JSON.parse(new TextDecoder().decode(buf)) as { packages: Record<string, LockPkg> }).packages;
    const byImport = new Map<string, string>();
    for (const [key, p] of Object.entries(pkgs)) for (const imp of p.imports ?? []) byImport.set(imp, key);
    lockIndex = { pkgs, byImport };
  }
  return lockIndex;
}

/** Koddaki üst düzey import adları (yorum satırları ve dizeler dışındaki yaygın biçimler) */
function findImports(src: string) {
  const out = new Set<string>();
  for (const line of src.split("\n")) {
    const m = /^\s*(?:from\s+([A-Za-z_]\w*)[\w.]*\s+import\b|import\s+(.+))/.exec(line);
    if (!m) continue;
    if (m[1]) out.add(m[1]);
    else
      for (const part of m[2].split("#")[0].split(",")) {
        const name = /^\s*([A-Za-z_]\w*)/.exec(part)?.[1];
        if (name) out.add(name);
      }
  }
  return out;
}

/** İzin verilen paketler ve bağımlılıkları */
let allowed: Set<string> | null = null;

function resolvePackages(lockBuf: ArrayBuffer, sources: string[]) {
  const { pkgs, byImport } = readLock(lockBuf);
  if (!allowed) {
    allowed = new Set();
    const walk = (k: string) => {
      if (allowed!.has(k) || !pkgs[k]) return;
      allowed!.add(k);
      pkgs[k].depends?.forEach((d) => walk(d.toLowerCase()));
    };
    PY_PACKAGES.forEach((p) => walk(p));
  }
  const roots = new Set<string>();
  const missing = new Set<string>();
  for (const src of sources)
    for (const imp of findImports(src)) {
      const key = byImport.get(imp);
      if (!key) continue; // standart kütüphane ya da kendi .py dosyası
      if (allowed.has(key)) roots.add(key);
      else missing.add(imp);
    }
  const names: string[] = [];
  const files: Record<string, string> = {};
  const walk = (k: string) => {
    if (files[k] || !pkgs[k]) return;
    files[k] = pkgs[k].file_name;
    pkgs[k].depends?.forEach((d) => walk(d.toLowerCase()));
    names.push(k);
  };
  roots.forEach(walk);
  return { roots: [...roots], names, files, missing: [...missing] };
}

const pkgFiles = new Map<string, Promise<ArrayBuffer>>();
function loadPackageFile(file: string) {
  let p = pkgFiles.get(file);
  if (!p) {
    p = fetch(PY_BASE + file).then((r) => {
      if (!r.ok) throw new Error(r.status === 404 ? `${file} sunucuda yok` : `${file} (${r.status})`);
      return r.arrayBuffer();
    });
    p.catch(() => pkgFiles.delete(file));
    pkgFiles.set(file, p);
  }
  return p;
}

export class CodeRunner {
  private frame: HTMLIFrameElement | null = null;
  private ready: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chars = 0;
  private images = 0;
  private running = false;
  /** Bu çerçevedeki worker Python'u bir kez aldıysa tekrar gönderilmez */
  private pyLoaded = false;
  /** Bu çerçevenin worker'ına gönderilmiş paketler */
  private pyPkgs = new Set<string>();
  private started = false;
  private onMsg = (e: MessageEvent) => {
    if (!this.frame || e.source !== this.frame.contentWindow) return;
    const m = e.data as RunnerEvent | { type: "ready" };
    if (!m || typeof m !== "object") return;
    if (m.type === "ready") return this.readyResolve?.();
    if (!this.running) return;
    if (m.type === "started") {
      this.started = true;
      // Süre, Python yüklendikten sonra başlar
      this.clearTimer();
      this.timer = setTimeout(() => this.kill(`Süre doldu: bir çalıştırma en fazla ${CODE_LIMITS.runMs / 1000} saniye sürebilir.`), CODE_LIMITS.runMs);
      return;
    }
    if (m.type === "image") {
      if (typeof m.data !== "string" || m.data.length > 4_000_000 || ++this.images > 20) return;
    }
    if (m.type === "out") {
      this.chars += m.text.length;
      if (this.chars > CODE_LIMITS.outputChars) return this.kill("Çıktı çok uzun; çalıştırma durduruldu.");
    }
    if (m.type === "done") {
      // Kod hiç başlamadan bittiyse (yükleme hatası) Python dosyaları bir dahakine yeniden gönderilir
      if (!this.started) {
        this.pyLoaded = false;
        this.pyPkgs.clear();
      }
      this.running = false;
      this.clearTimer();
    }
    this.on(m);
  };
  private readyResolve: (() => void) | null = null;

  constructor(private on: (e: RunnerEvent) => void) {
    window.addEventListener("message", this.onMsg);
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private ensureFrame() {
    if (this.frame && this.ready) return this.ready;
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("aria-hidden", "true");
    f.tabIndex = -1;
    f.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px";
    this.ready = new Promise<void>((res) => (this.readyResolve = res));
    if (RUNNER_URL) f.src = `${RUNNER_URL}/runner.html`;
    else f.srcdoc = FRAME_SRC;
    document.body.appendChild(f);
    this.frame = f;
    return this.ready;
  }

  get busy() {
    return this.running;
  }

  async run(req: RunRequest) {
    if (this.running) this.kill(null);
    this.chars = 0;
    this.images = 0;
    this.running = true;
    this.started = false;
    await this.ensureFrame();
    if (!this.running) return;
    let assets: Record<string, ArrayBuffer> | undefined;
    let packages: { names: string[]; label: string; files: Record<string, ArrayBuffer> } | undefined;
    const fail = (text: string) => {
      this.running = false;
      this.on({ type: "out", stream: "stderr", text: text + "\n" });
      this.on({ type: "done", ok: false });
    };
    if (req.lang === "python") {
      if (!this.pyLoaded) this.on({ type: "status", text: "Python hazırlanıyor… (ilk seferde birkaç saniye sürer)" });
      let all: Record<string, ArrayBuffer>;
      try {
        all = await loadPyAssets();
      } catch (e) {
        return fail(`Python yüklenemedi: ${(e as Error).message}`);
      }
      if (!this.running || !this.frame) return;
      if (!this.pyLoaded) assets = all;

      // Koddaki import'lardan gereken paketler (bağımlılıklarıyla); bu çerçevede yüklü olanlar atlanır
      const sources = [req.code, ...(req.modules ?? []).map((m) => m.text)];
      const want = resolvePackages(all["pyodide-lock.json"], sources);
      if (want.missing.length) {
        return fail(
          `"${want.missing.join(", ")}" paketi bu editörde yok. Kullanılabilen paketler: ${PY_PACKAGES.join(", ")} (ve Python'un standart kütüphanesi).`,
        );
      }
      const names = want.names.filter((n) => !this.pyPkgs.has(n));
      if (names.length) {
        this.on({ type: "status", text: `${want.roots.join(", ")} indiriliyor…` });
        try {
          const files = await Promise.all(names.map((n) => loadPackageFile(want.files[n]).then((b) => [want.files[n], b] as const)));
          packages = { names, label: want.roots.join(", "), files: Object.fromEntries(files) };
        } catch (e) {
          return fail(`Paket indirilemedi: ${(e as Error).message}`);
        }
        if (!this.running || !this.frame) return;
        names.forEach((n) => this.pyPkgs.add(n));
      }
      this.pyLoaded = true;
    }
    // JavaScript her seferinde temiz worker'da; Python yüklemesi pahalı olduğu için worker korunur
    this.frame!.contentWindow!.postMessage({ type: "run", fresh: req.lang !== "python", assets, packages, ...req }, "*");
  }

  /** Çerçeveyi tamamen yok eder (sonsuz döngüler dahil her şey durur) */
  kill(reason: string | null) {
    const was = this.running;
    this.running = false;
    this.clearTimer();
    this.frame?.remove();
    this.frame = null;
    this.pyLoaded = false;
    this.pyPkgs.clear();
    this.ready = null;
    if (was && reason !== null) {
      this.on({ type: "out", stream: "info", text: reason + "\n" });
      this.on({ type: "done", ok: false });
    }
  }

  dispose() {
    this.kill(null);
    window.removeEventListener("message", this.onMsg);
  }
}

// ---------- HTML önizleme ----------

const PREVIEW_HOOK = `<script>(function(){
var send=function(level,args){try{parent.postMessage({__odakoda:"console",level:level,text:Array.prototype.map.call(args,function(a){
if(typeof a==="string")return a;try{return JSON.stringify(a)}catch(e){return String(a)}}).join(" ")},"*")}catch(e){}};
["log","info","warn","error","debug"].forEach(function(k){var o=console[k];console[k]=function(){send(k,arguments);o&&o.apply(console,arguments)}});
addEventListener("error",function(e){send("error",[e.message])});
addEventListener("unhandledrejection",function(e){send("error",["Yakalanmayan hata: "+(e.reason&&e.reason.message||e.reason)])});
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(a&&!/^#/.test(a.getAttribute("href")))e.preventDefault()},true);
})();<\/script>`;

const escapeScript = (s: string) => s.replace(/<\/script/gi, "<\\/script");
const escapeStyle = (s: string) => s.replace(/<\/style/gi, "<\\/style");

/** HTML dosyasındaki yerel style.css / script.js bağlantılarını dosya içerikleriyle değiştirir */
export function buildPreview(htmlText: string, files: { name: string; text: string }[]) {
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f.text]));
  const local = (href: string) => byName.get(href.replace(/^\.\//, "").toLowerCase());
  let out = htmlText
    .replace(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi, (tag, href: string) => {
      if (!/stylesheet/i.test(tag)) return tag;
      const css = local(href);
      return css === undefined ? tag : `<style>${escapeStyle(css)}</style>`;
    })
    .replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, a: string, src: string, b: string) => {
      const js = local(src);
      return js === undefined ? tag : `<script${a}${b}>${escapeScript(js)}</script>`;
    });
  // Konsol kancası en başta çalışsın
  if (/<head[^>]*>/i.test(out)) out = out.replace(/<head[^>]*>/i, (h) => h + PREVIEW_HOOK);
  else out = PREVIEW_HOOK + out;
  return out;
}
