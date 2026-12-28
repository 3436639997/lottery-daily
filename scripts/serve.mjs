import http from "node:http";
import os from "node:os";
import path from "node:path";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { fetchAllLotteryData } from "./lib/fetcher.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const PORT = Number(process.env.PORT) || 4173;
const HOST = "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function getLocalLanUrls(port) {
  const nets = os.networkInterfaces();
  const urls = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(reqUrl.pathname);

  if (pathname === "/api/lottery" && req.method === "GET") {
    try {
      await mkdir(DATA_DIR, { recursive: true });
      const ssqPath = path.join(DATA_DIR, "ssq.json");
      const dltPath = path.join(DATA_DIR, "dlt.json");
      const metaPath = path.join(DATA_DIR, "meta.json");

      const existingSSQ = await readJsonSafe(ssqPath, []);
      const existingDLT = await readJsonSafe(dltPath, []);
      const result = await fetchAllLotteryData({
        pages: 2,
        existingSSQ,
        existingDLT,
        maxKeep: 200,
      });

      if (result.ssq.length) await writeFile(ssqPath, JSON.stringify(result.ssq, null, 2) + "\n", "utf8");
      if (result.dlt.length) await writeFile(dltPath, JSON.stringify(result.dlt, null, 2) + "\n", "utf8");
      await writeFile(metaPath, JSON.stringify(result.meta, null, 2) + "\n", "utf8");

      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(
        JSON.stringify({
          updatedAt: result.meta.updatedAt,
          beijingUpdatedAt: result.meta.beijingUpdatedAt,
          ssq: result.ssq,
          dlt: result.dlt,
          meta: result.meta,
          errors: result.errors,
        })
      );
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: err.message || String(err) }));
    }
    return;
  }

  let relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(ROOT, relPath);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  try {
    const info = await stat(resolved);
    const filePath = info.isDirectory() ? path.join(resolved, "index.html") : resolved;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME[ext] || "application/octet-stream";
    const body = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": ext === ".json" ? "no-cache" : "public, max-age=60",
    });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n天天彩韵已启动！`);
  console.log(`  电脑打开：http://localhost:${PORT}`);
  const lanUrls = getLocalLanUrls(PORT);
  if (lanUrls.length) {
    console.log(`  手机同 Wi-Fi 打开：${lanUrls.join("  或  ")}`);
  }
  console.log(`  按 Ctrl+C 停止服务\n`);
});
