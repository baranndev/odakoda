// Geliştirme başlatıcısı: LiveKit medya sunucusunu (varsa) ve uygulamayı birlikte çalıştırır.
// LiveKit, uygulama kodu değiştikçe yeniden başlamaz; böylece sesli görüşmeler kopmaz.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const root = process.cwd();
const exe = path.join(root, "tools", "livekit", process.platform === "win32" ? "livekit-server.exe" : "livekit-server");
const children = [];

const portBusy = (port) =>
  new Promise((resolve) => {
    const s = net.connect({ port, host: "127.0.0.1" });
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
  });

function kill(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

function shutdown(code = 0) {
  children.forEach(kill);
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

if (await portBusy(7880)) {
  console.log("  ● LiveKit zaten çalışıyor (7880)");
} else if (fs.existsSync(exe)) {
  const log = fs.createWriteStream(path.join(root, "tools", "livekit", "livekit.log"), { flags: "a" });
  const lk = spawn(exe, ["--dev", "--bind", "127.0.0.1"], { stdio: ["ignore", "pipe", "pipe"] });
  lk.stdout.pipe(log);
  lk.stderr.pipe(log);
  lk.on("exit", (code) => code && console.error(`  ✖ LiveKit kapandı (kod ${code}). Ayrıntı: tools/livekit/livekit.log`));
  children.push(lk);
  console.log("  ● LiveKit başlatıldı → ws://localhost:7880");
} else {
  console.warn("  ! tools/livekit/livekit-server bulunamadı: sesli kanallar çalışmaz. README'deki adımlara bak.");
}

const app = spawn(
  process.execPath,
  [
    path.join(root, "node_modules", "tsx", "dist", "cli.mjs"),
    "watch",
    "--clear-screen=false",
    ...["./app", "./components", "./lib/client", "./.next", "./scripts", "./tools"].flatMap((d) => ["--ignore", d]),
    "server/index.ts",
  ],
  { stdio: "inherit" },
);
children.push(app);
app.on("exit", (code) => shutdown(code ?? 0));
