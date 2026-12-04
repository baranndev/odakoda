import fs from "node:fs/promises";
import path from "node:path";
import { createServer } from "node:http";
import express from "express";
import next from "next";
import { config, reportsDir, sharesDir, uploadsDir } from "./config";
import { initDb } from "./db";
import { apiRouter } from "./api";
import { aiRouter } from "./aiRoute";
import { attachSocket } from "./socket";
import { adminRouter } from "./admin";
import { passRouter } from "./pass";
import { activeBan, banMessage } from "./bans";
import { clientIp } from "./util";
import { restorePomodoros } from "./pomodoro";
import { loadMaintenance, maintenanceGate, publicMaintenance } from "./maintenance";
import { markAllEmpty, sweepOrphanUploads } from "./rooms";
import { startIpRetention } from "./ipRetention";
import { startStats } from "./stats";
import { startHealth } from "./health";
import { sharesRouter, startShareSweeper } from "./shares";
import { loadPublicSwitch } from "./publicSwitch";
import { flushCode } from "./code";
import { PYODIDE_VERSION } from "../lib/shared/code";

async function main() {
  try {
    await initDb();
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { code?: string };
    console.error("\n✖ MySQL'e bağlanılamadı.");
    if (e.code === "ECONNREFUSED") console.error("  MySQL çalışmıyor gibi görünüyor. Servisi başlatıp tekrar dene.");
    else if (e.code === "ER_ACCESS_DENIED_ERROR") console.error("  Kullanıcı adı veya şifre hatalı. .env dosyasındaki DB_USER / DB_PASSWORD değerlerini kontrol et.");
    else console.error("  ", e.message);
    console.error(`  Bağlantı: ${config.db.user}@${config.db.host}:${config.db.port}\n`);
    process.exit(1);
  }

  await fs.mkdir(uploadsDir, { recursive: true });
  await fs.mkdir(reportsDir, { recursive: true });
  await sweepOrphanUploads();
  // Yeniden başlatmada kimse bağlı değil: herkes geri bağlanana kadar odalar "boş" sayılır
  await markAllEmpty();
  await restorePomodoros();
  await loadMaintenance();
  await loadPublicSwitch();
  startIpRetention();
  startStats();
  startHealth();
  await fs.mkdir(sharesDir, { recursive: true });
  startShareSweeper();

  const nextApp = next({ dev: config.dev });
  const handle = nextApp.getRequestHandler();
  await nextApp.prepare();

  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, nxt) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    // Oda linkleri başka sitelere "referer" olarak sızmasın
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), display-capture=(self)");
    nxt();
  });
  // Bakım durumu (bakım sayfası ve odalar bunu sorar)
  app.get("/api/site-status", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, data: publicMaintenance() });
  });
  // Kod editörü: Python (Pyodide) dosyaları kendi sunucumuzdan. Kod, kimliksiz (sandbox) bir
  // çerçevede çalıştığı için bu dosyalar her kökene açık (CORS *); sürüm yolda olduğundan sonsuza dek önbellekte kalabilir.
  app.use(
    `/pyodide/${PYODIDE_VERSION}`,
    (_req, res, nxt) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      nxt();
    },
    express.static(path.join(process.cwd(), "node_modules", "pyodide"), { immutable: true, maxAge: "365d", index: false }),
    // numpy, pandas, matplotlib (scripts/pyodide-packages.mjs indirir ve doğrular)
    express.static(path.join(process.cwd(), "vendor", "pyodide", PYODIDE_VERSION), { immutable: true, maxAge: "365d", index: false }),
  );
  // Bakım modu: panel dışındaki her şeyi kapatır (geri sayımda yalnızca yeni oda/katılım)
  app.use(maintenanceGate);
  // Yönetici paneli API'si (engelli adresler de giriş yapabilsin diye engel kontrolünden önce)
  app.use("/api/admin", adminRouter());
  // Site geneli IP engeli: engelli adres oda kuramaz, katılamaz, dosya yükleyemez, asistanı kullanamaz
  app.use("/api", (req, res, nxt) => {
    if (req.method === "GET" || req.method === "HEAD") return nxt();
    activeBan(clientIp(req.socket.remoteAddress, req.headers))
      .then((ban) => (ban ? res.status(403).json({ ok: false, code: "banned", error: banMessage(ban) }) : nxt()))
      .catch(nxt);
  });
  // Yapay zekâ rotası kendi (daha büyük) gövde sınırıyla, diğer API rotalarından önce
  app.use("/api/pass", passRouter());
  app.use("/api", aiRouter());
  app.use("/api", sharesRouter());
  app.use("/api", apiRouter());
  app.all("*", (req, res) => handle(req, res));

  const server = createServer(app);
  attachSocket(server);

  // Kapanırken kod editöründe bekleyen değişiklikleri kaydet
  const stop = () => void flushCode().finally(() => process.exit(0));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  server.listen(config.port, () => {
    console.log(`\n  ● Odakoda hazır → http://localhost:${config.port}\n`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
