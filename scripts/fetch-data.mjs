import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchAllLotteryData } from "./lib/fetcher.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function main() {
  await mkdir(DATA_DIR, { recursive: true });

  const ssqPath = path.join(DATA_DIR, "ssq.json");
  const dltPath = path.join(DATA_DIR, "dlt.json");
  const metaPath = path.join(DATA_DIR, "meta.json");

  const existingSSQ = await readJsonSafe(ssqPath, []);
  const existingDLT = await readJsonSafe(dltPath, []);

  console.log("Fetching latest SSQ (双色球) & DLT (大乐透) draw data...");
  const { ssq, dlt, meta, errors } = await fetchAllLotteryData({
    pages: 2,
    existingSSQ,
    existingDLT,
    maxKeep: 200,
  });

  if (errors.ssq) console.warn(`[SSQ] Live fetch failed (${errors.ssq}), using ${ssq.length} cached draws.`);
  if (errors.dlt) console.warn(`[DLT] Live fetch failed (${errors.dlt}), using ${dlt.length} cached draws.`);

  if (!ssq.length && !dlt.length) {
    console.error("Failed to fetch both SSQ and DLT and no cached data exists.");
    process.exit(1);
  }

  if (ssq.length) {
    await writeFile(ssqPath, JSON.stringify(ssq, null, 2) + "\n", "utf8");
  }
  if (dlt.length) {
    await writeFile(dltPath, JSON.stringify(dlt, null, 2) + "\n", "utf8");
  }
  await writeFile(metaPath, JSON.stringify(meta, null, 2) + "\n", "utf8");

  console.log(
    `Done (${meta.beijingUpdatedAt} CST)\n` +
      `  SSQ 双色球: ${meta.ssq.count} draws | latest #${meta.ssq.latestIssue} (${meta.ssq.latestDate}) [${meta.sources.ssq}]\n` +
      `  DLT 大乐透: ${meta.dlt.count} draws | latest #${meta.dlt.latestIssue} (${meta.dlt.latestDate}) [${meta.sources.dlt}]`
  );
}

main().catch((err) => {
  console.error("Unexpected error:", err);
  process.exit(1);
});
