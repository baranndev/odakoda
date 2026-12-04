// Kod editörü için Python paketlerini (numpy, pandas, matplotlib ve bağımlılıkları) indirir.
// Paketler resmi Pyodide dağıtımından alınır, Pyodide'in kendi kilit dosyasındaki sha256 ile doğrulanır
// ve vendor/pyodide/<sürüm>/ klasörüne konur. Sunucu bunları kendisi verir: kullanıcının tarayıcısı dışarıya bağlanmaz.
//
//   node scripts/pyodide-packages.mjs          (npm install sonrası kendiliğinden çalışır)
//   node scripts/pyodide-packages.mjs --soft   (hata olursa kurulumu bozmaz, yalnızca uyarır)
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/** Editörde kullanılabilecek paketler (bağımlılıkları kendiliğinden eklenir) */
const PACKAGES = ["numpy", "pandas", "matplotlib"];

const soft = process.argv.includes("--soft");
const root = process.cwd();
const pkgDir = path.join(root, "node_modules", "pyodide");

async function main() {
  const version = JSON.parse(await fs.readFile(path.join(pkgDir, "package.json"), "utf8")).version;
  const lock = JSON.parse(await fs.readFile(path.join(pkgDir, "pyodide-lock.json"), "utf8"));
  const outDir = path.join(root, "vendor", "pyodide", version);
  const base = `https://cdn.jsdelivr.net/pyodide/v${version}/full/`;

  // Bağımlılıklarla birlikte tam liste
  const need = new Set();
  const walk = (name) => {
    const key = name.toLowerCase();
    if (need.has(key)) return;
    const p = lock.packages[key];
    if (!p) throw new Error(`Kilit dosyasında paket yok: ${name}`);
    need.add(key);
    (p.depends ?? []).forEach(walk);
  };
  PACKAGES.forEach(walk);

  await fs.mkdir(outDir, { recursive: true });
  let fetched = 0;
  let bytes = 0;
  for (const key of need) {
    const { file_name: file, sha256 } = lock.packages[key];
    const dest = path.join(outDir, file);
    const have = await fs.readFile(dest).catch(() => null);
    if (have && createHash("sha256").update(have).digest("hex") === sha256) continue;
    const res = await fetch(base + file);
    if (!res.ok) throw new Error(`${file} indirilemedi (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    const got = createHash("sha256").update(buf).digest("hex");
    if (got !== sha256) throw new Error(`${file} doğrulanamadı (sha256 uyuşmuyor)`);
    await fs.writeFile(dest + ".tmp", buf);
    await fs.rename(dest + ".tmp", dest);
    fetched++;
    bytes += buf.length;
  }
  const label = [...need].join(", ");
  if (fetched) console.log(`  ● Python paketleri indirildi (${fetched} dosya, ${(bytes / 1e6).toFixed(1)} MB): ${label}`);
  else console.log(`  ● Python paketleri hazır: ${label}`);
}

main().catch((err) => {
  console.warn(`  ! Python paketleri indirilemedi: ${err.message}`);
  console.warn("    Kod editöründe numpy/pandas/matplotlib çalışmaz. Sonra şunu çalıştır: node scripts/pyodide-packages.mjs");
  process.exit(soft ? 0 : 1);
});
