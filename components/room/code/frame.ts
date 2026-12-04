/**
 * Kod çalıştırıcının sandbox çerçevesi (HTML) ve içindeki Web Worker kodu. Hiçbir şey içe aktarmaz:
 * scripts/build-runner.ts bunu Cloudflare Worker için runner.html olarak da yazar.
 */

// Worker içinde çalışan kod (düz JavaScript; derleyiciden geçmez)
const WORKER_SRC = String.raw`
let py = null, pyLoading = null;
const post = (stream, text) => postMessage({ type: "out", stream, text });

function fmt(v, depth, seen) {
  depth = depth || 0; seen = seen || new Set();
  if (typeof v === "string") return depth ? JSON.stringify(v) : v;
  if (v === null || v === undefined || typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "bigint") return v + "n";
  if (typeof v === "symbol") return v.toString();
  if (typeof v === "function") return "[Function " + (v.name || "anonim") + "]";
  if (v instanceof Error) return v.name + ": " + v.message;
  if (seen.has(v)) return "[Döngü]";
  if (depth > 3) return Array.isArray(v) ? "[Array]" : "[Object]";
  seen.add(v);
  let out;
  if (Array.isArray(v)) {
    const items = v.slice(0, 100).map((x) => fmt(x, depth + 1, seen));
    if (v.length > 100) items.push("… " + (v.length - 100) + " öğe daha");
    out = "[ " + items.join(", ") + " ]";
    if (!v.length) out = "[]";
  } else if (v instanceof Map) {
    out = "Map(" + v.size + ") { " + [...v].slice(0, 50).map(([k, x]) => fmt(k, depth + 1, seen) + " => " + fmt(x, depth + 1, seen)).join(", ") + " }";
  } else if (v instanceof Set) {
    out = "Set(" + v.size + ") { " + [...v].slice(0, 50).map((x) => fmt(x, depth + 1, seen)).join(", ") + " }";
  } else if (v instanceof Date) {
    out = v.toISOString();
  } else {
    const keys = Object.keys(v);
    const name = v.constructor && v.constructor.name && v.constructor.name !== "Object" ? v.constructor.name + " " : "";
    const items = keys.slice(0, 50).map((k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ": " + fmt(v[k], depth + 1, seen));
    if (keys.length > 50) items.push("…");
    out = name + (items.length ? "{ " + items.join(", ") + " }" : "{}");
  }
  seen.delete(v);
  return out;
}

function jsError(e) {
  if (!e || typeof e !== "object") return "Hata: " + String(e);
  let msg = (e.name || "Error") + ": " + e.message;
  const m = /<anonymous>:(\d+):(\d+)/.exec(e.stack || "");
  if (m) msg += "  (satır " + (Number(m[1]) - 2) + ")";
  return msg;
}

function cleanTraceback(text) {
  const lines = String(text).split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*File "\/lib\//.test(lines[i]) || /^\s*File "<exec>"/.test(lines[i]) && /_pyodide/.test(lines[i])) {
      while (i + 1 < lines.length && /^\s{4,}/.test(lines[i + 1]) && !/^\s*File /.test(lines[i + 1])) i++;
      continue;
    }
    out.push(lines[i]);
  }
  return out.join("\n");
}

// Pyodide dosyaları ana sayfadan bellekte gelir: bu çerçeve hiçbir yere istek atmaz
const BASE = "https://pyodide.invalid/";
const ASSETS = {};
const pyPkgs = new Set();
function serveAssets() {
  const realFetch = self.fetch.bind(self);
  self.fetch = (u, o) => {
    const url = String(u && u.url ? u.url : u);
    if (url.startsWith(BASE)) {
      const name = url.slice(BASE.length).split("?")[0];
      const b = ASSETS[name];
      if (!b) return Promise.reject(new Error("Dosya yok: " + name));
      const type = name.endsWith(".wasm") ? "application/wasm" : name.endsWith(".json") ? "application/json" : "application/octet-stream";
      return Promise.resolve(new Response(b, { headers: { "Content-Type": type } }));
    }
    return realFetch(u, o);
  };
}
const PRELUDE = [
  "import os, sys",
  "os.environ['MPLBACKEND'] = 'Agg'",
  "if '/home/pyodide' not in sys.path: sys.path.insert(0, '/home/pyodide')",
  "def _odakoda_figures():",
  "    plt = sys.modules.get('matplotlib.pyplot')",
  "    if plt is None: return",
  "    import io, base64, warnings, _odakoda",
  "    for num in plt.get_fignums()[:20]:",
  "        buf = io.BytesIO()",
  // Kaydetme sırasında kütüphanenin kendi iç uyarıları (öğrencinin kodundan değil) gösterilmesin
  "        with warnings.catch_warnings():",
  "            warnings.simplefilter('ignore')",
  "            plt.figure(num).savefig(buf, format='png', dpi=110, bbox_inches='tight')",
  "        _odakoda.image(base64.b64encode(buf.getvalue()).decode('ascii'))",
  "    plt.close('all')",
  "def _odakoda_mpl():",
  "    import matplotlib",
  "    matplotlib.use('Agg')",
  "    import matplotlib.pyplot as plt",
  "    if getattr(plt.show, '__name__', '') != '_odakoda_show':",
  "        def _odakoda_show(*a, **k): _odakoda_figures()",
  "        plt.show = _odakoda_show",
].join("\n");
const blobUrl = (b) => URL.createObjectURL(new Blob([b], { type: "text/javascript" }));

async function getPy(assets) {
  if (py) return py;
  if (!pyLoading) {
    if (!assets) throw new Error("Python dosyaları yüklenemedi.");
    pyLoading = (async () => {
      Object.assign(ASSETS, assets);
      serveAssets();
      // Opak kökende "module" worker açılamıyor; klasik worker'da dinamik import çalışır.
      // Pyodide klasik worker'ı importScripts ile tanıyıp reddettiği için onu kapatıyoruz (kullanmıyoruz).
      self.importScripts = () => {
        throw new Error("importScripts kapalı");
      };
      const { loadPyodide } = await import(blobUrl(assets["pyodide.mjs"]));
      const asm = await import(blobUrl(assets["pyodide.asm.mjs"]));
      const p = await loadPyodide({
        indexURL: BASE,
        createPyodideModule: asm.default,
        stdLibURL: BASE + "python_stdlib.zip",
        lockFileContents: new TextDecoder().decode(assets["pyodide-lock.json"]),
        packageBaseUrl: BASE,
      });
      // matplotlib grafikleri PNG olarak sayfaya gönderilir
      p.registerJsModule("_odakoda", { image: (b64) => postMessage({ type: "image", data: b64 }) });
      p.runPython(PRELUDE);
      return p;
    })();
  }
  try {
    py = await pyLoading;
  } catch (e) {
    pyLoading = null;
    throw e;
  }
  return py;
}

async function runPython(m) {
  const p = await getPy(m.assets);
  const d1 = new TextDecoder(), d2 = new TextDecoder();
  p.setStdout({ write: (b) => (post("stdout", d1.decode(b, { stream: true })), b.length) });
  p.setStderr({ write: (b) => (post("stderr", d2.decode(b, { stream: true })), b.length) });
  const lines = m.stdin.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  let asked = false;
  p.setStdin({
    stdin: () => {
      asked = true;
      if (!lines.length) return undefined;
      const l = lines.shift();
      post("stdin", l + "\n");
      return l + "\n";
    },
  });
  // İstenen paketler (numpy, pandas, matplotlib…): dosyaları ana sayfadan bellekte gelir
  const pk = m.packages;
  if (pk && pk.names.length) {
    Object.assign(ASSETS, pk.files);
    postMessage({ type: "status", text: (pk.label || pk.names.join(", ")) + " kuruluyor…" });
    await p.loadPackage(pk.names, { messageCallback: () => {}, errorCallback: (t) => post("stderr", t + "\n") });
    pk.names.forEach((n) => pyPkgs.add(n));
  }
  if (pyPkgs.has("matplotlib")) {
    postMessage({ type: "status", text: "Grafik kütüphanesi hazırlanıyor…" });
    p.runPython("_odakoda_mpl()");
  }
  for (const f of m.modules || []) p.FS.writeFile("/home/pyodide/" + f.name, f.text);
  p.runPython(
    "import sys, importlib\n" +
      "for _n in list(sys.modules):\n" +
      "    _f = getattr(sys.modules[_n], '__file__', None) or ''\n" +
      "    if str(_f).startswith('/home/pyodide/'): del sys.modules[_n]\n" +
      "importlib.invalidate_caches()"
  );
  const g = p.globals.get("dict")();
  g.set("__name__", "__main__");
  postMessage({ type: "started" });
  const t0 = performance.now();
  let ok = false;
  try {
    await p.runPythonAsync(m.code, { globals: g, filename: m.entry });
    ok = true;
  } catch (e) {
    let text = cleanTraceback(e && e.message ? e.message : String(e));
    if (/EOFError/.test(text) && asked) text += "\n→ input() için yeterli girdi yok: alttaki \"Girdi\" kutusuna her satıra bir değer yaz.";
    if (/ModuleNotFoundError/.test(text)) text += "\n→ Tarayıcıdaki Python; standart kütüphaneyi, numpy, pandas, matplotlib'i ve buradaki .py dosyalarını içerir.";
    post("stderr", text.trim() + "\n");
  } finally {
    g.destroy();
    // plt.show() çağrılmasa da çizilen grafikler gösterilsin
    try {
      p.runPython("_odakoda_figures()");
    } catch (e) {
      post("stderr", "Grafik gösterilemedi: " + (e && e.message ? e.message : e) + "\n");
    }
    postMessage({ type: "done", ok, ms: performance.now() - t0 });
  }
}

async function runJs(m) {
  const line = (s) => (...a) => post(s, a.map((x) => fmt(x)).join(" ") + "\n");
  self.console.log = self.console.info = self.console.debug = self.console.table = self.console.dir = line("stdout");
  self.console.warn = self.console.error = line("stderr");
  self.onunhandledrejection = (ev) => post("stderr", "Yakalanmayan hata: " + jsError(ev.reason) + "\n");
  self.onerror = (msg, _s, l) => { post("stderr", String(msg) + (l ? "  (satır " + (l - 2) + ")" : "") + "\n"); return true; };
  self.prompt = () => null;
  postMessage({ type: "started" });
  const t0 = performance.now();
  try {
    const AsyncFunction = (async () => {}).constructor;
    await new AsyncFunction(m.code)();
    postMessage({ type: "done", ok: true, ms: performance.now() - t0 });
  } catch (e) {
    post("stderr", jsError(e) + "\n");
    postMessage({ type: "done", ok: false, ms: performance.now() - t0 });
  }
}

self.onmessage = (ev) => {
  const m = ev.data;
  (m.lang === "python" ? runPython(m) : runJs(m)).catch((e) => {
    post("stderr", "Çalıştırılamadı: " + (e && e.message ? e.message : String(e)) + "\n");
    postMessage({ type: "done", ok: false });
  });
};
`;

// Çalışan kod hiçbir yere ağ isteği atamaz (Pyodide dosyaları bellekten verilir). Blob adresinden
// açılan worker bu kuralı çerçeveden devralır.
export const FRAME_CSP =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src 'none'";

// Gizli çerçevenin içi: worker'ı kurar, mesajları iki yöne taşır
export const FRAME_SRC = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><script>
const SRC = ${JSON.stringify(WORKER_SRC).replace(/</g, "\\u003c")};
let worker = null;
const send = (m) => parent.postMessage(m, "*");
addEventListener("message", (e) => {
  if (e.source !== parent) return;
  const m = e.data;
  if (!m || m.type !== "run") return;
  if (!worker || m.fresh) {
    if (worker) worker.terminate();
    worker = new Worker(URL.createObjectURL(new Blob([SRC], { type: "text/javascript" })));
    worker.onmessage = (ev) => send(ev.data);
    worker.onerror = (ev) => { send({ type: "out", stream: "stderr", text: String(ev.message || "Hata") + "\\n" }); send({ type: "done", ok: false }); };
  }
  worker.postMessage(m);
});
send({ type: "ready" });
<\/script>`;
