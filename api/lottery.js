import { fetchAllLotteryData } from "../scripts/lib/fetcher.mjs";

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    const result = await fetchAllLotteryData({
      pages: 2,
      existingSSQ: [],
      existingDLT: [],
      maxKeep: 200,
    });

    if (!result.ssq.length && !result.dlt.length) {
      return res.status(502).json({
        error: "Upstream lottery APIs unavailable",
        errors: result.errors,
      });
    }

    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({
      updatedAt: result.meta.updatedAt,
      beijingUpdatedAt: result.meta.beijingUpdatedAt,
      ssq: result.ssq,
      dlt: result.dlt,
      meta: result.meta,
      errors: result.errors,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || String(err) });
  }
}
