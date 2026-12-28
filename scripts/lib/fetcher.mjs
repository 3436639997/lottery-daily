const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

const SSQ_PRIZE_LEVELS = {
  1: "一等奖",
  2: "二等奖",
  3: "三等奖",
  4: "四等奖",
  5: "五等奖",
  6: "六等奖",
};

export function parseNum(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value == null) return 0;
  const cleaned = String(value).replace(/,/g, "").replace(/\s+/g, "").trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function weekdayFromDate(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "";
  const d = new Date(`${dateStr}T12:00:00+08:00`);
  if (Number.isNaN(d.getTime())) return "";
  return WEEKDAYS[d.getUTCDay()] || "";
}

export function formatBeijingTimestamp(date = new Date()) {
  const shifted = new Date(date.getTime() + 8 * 3600 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
  const ss = String(shifted.getUTCSeconds()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJsonWithRetry(url, headers = {}, retries = 3, timeoutMs = 15000) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${url}`);
      }
      const text = await res.text();
      if (!text || text.trim().startsWith("<")) {
        throw new Error(`Non-JSON HTML response from ${url}`);
      }
      return JSON.parse(text);
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await sleep(500 * Math.pow(2, attempt - 1));
      }
    }
  }
  throw lastError;
}

function normalizeSSQItem(item) {
  const issue = String(item?.code ?? "").trim();
  const date = String(item?.date ?? "").trim().slice(0, 10);
  if (!issue || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const front = String(item?.red ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 33)
    .sort((a, b) => a - b);

  const uniqueFront = [...new Set(front)];
  const blueNum = Number(String(item?.blue ?? "").trim());
  if (uniqueFront.length !== 6 || !Number.isInteger(blueNum) || blueNum < 1 || blueNum > 16) {
    return null;
  }

  const rawGrades = Array.isArray(item?.prizegrades) ? item.prizegrades : [];
  const prizes = rawGrades
    .filter((g) => SSQ_PRIZE_LEVELS[Number(g?.type)])
    .map((g) => ({
      level: SSQ_PRIZE_LEVELS[Number(g.type)],
      count: parseNum(g.typenum),
      money: parseNum(g.typemoney),
    }))
    .filter((p) => p.count > 0 || p.money > 0);

  const first = prizes.find((p) => p.level === "一等奖") || { count: 0, money: 0 };
  const second = prizes.find((p) => p.level === "二等奖") || { count: 0, money: 0 };

  return {
    issue,
    date,
    week: String(item?.week ?? "").trim() || weekdayFromDate(date),
    front: uniqueFront,
    back: [blueNum],
    sales: parseNum(item?.sales),
    pool: parseNum(item?.poolmoney),
    prizes,
    firstPrizeCount: first.count,
    firstPrizeMoney: first.money,
    secondPrizeCount: second.count,
    secondPrizeMoney: second.money,
    firstPrizeExtraCount: 0,
    firstPrizeExtraMoney: 0,
    regionNote: String(item?.content ?? "").trim(),
  };
}

function normalizeDLTItem(item) {
  const issue = String(item?.lotteryDrawNum ?? "").trim();
  const date = String(item?.lotteryDrawTime ?? "").trim().slice(0, 10);
  if (!issue || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const nums = String(item?.lotteryDrawResult ?? "")
    .trim()
    .split(/\s+/)
    .map((s) => Number(s));
  if (nums.length !== 7 || nums.some((n) => !Number.isInteger(n))) return null;

  const front = [...new Set(nums.slice(0, 5))].filter((n) => n >= 1 && n <= 35).sort((a, b) => a - b);
  const back = [...new Set(nums.slice(5, 7))].filter((n) => n >= 1 && n <= 12).sort((a, b) => a - b);
  if (front.length !== 5 || back.length !== 2) return null;

  const rawList = Array.isArray(item?.prizeLevelList) ? item.prizeLevelList : [];
  const prizes = rawList
    .map((p) => ({
      level: String(p?.prizeLevel ?? "").trim(),
      count: parseNum(p?.stakeCount),
      money: parseNum(p?.stakeAmountFormat || p?.stakeAmount),
    }))
    .filter((p) => p.level);

  const first = prizes.find((p) => p.level === "一等奖") || { count: 0, money: 0 };
  const firstExtra = prizes.find((p) => p.level === "一等奖(追加)") || { count: 0, money: 0 };
  const second = prizes.find((p) => p.level === "二等奖") || { count: 0, money: 0 };

  return {
    issue,
    date,
    week: weekdayFromDate(date),
    front,
    back,
    sales: parseNum(item?.totalSaleAmount),
    pool: parseNum(item?.poolBalanceAfterdraw),
    prizes,
    firstPrizeCount: first.count,
    firstPrizeMoney: first.money,
    secondPrizeCount: second.count,
    secondPrizeMoney: second.money,
    firstPrizeExtraCount: firstExtra.count,
    firstPrizeExtraMoney: firstExtra.money,
    regionNote: "",
  };
}

export async function fetchSSQ(pages = 2) {
  const headers = {
    "User-Agent": UA,
    Referer: "https://www.cwl.gov.cn/ygkj/wqkjgg/ssq/",
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9",
  };
  const results = [];
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/findDrawNotice?name=ssq&issueCount=&issueStart=&issueEnd=&dayStart=&dayEnd=&pageNo=${pageNo}&pageSize=100&week=&systemType=PC`;
    const json = await fetchJsonWithRetry(url, headers);
    if (json?.state !== 0 || !Array.isArray(json?.result)) {
      throw new Error(`Unexpected SSQ payload: state=${json?.state}, message=${json?.message}`);
    }
    for (const item of json.result) {
      const normalized = normalizeSSQItem(item);
      if (normalized) results.push(normalized);
    }
    if (json.result.length < 100) break;
  }
  if (!results.length) {
    throw new Error("SSQ API returned 0 valid draws");
  }
  return results;
}

export async function fetchDLT(pages = 2) {
  const headers = {
    "User-Agent": UA,
    Origin: "https://static.sporttery.cn",
    Referer: "https://static.sporttery.cn/",
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9",
  };
  const results = [];
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry?gameNo=85&provinceId=0&pageSize=100&isVerify=1&pageNo=${pageNo}`;
    const json = await fetchJsonWithRetry(url, headers);
    if (json?.success !== true || !Array.isArray(json?.value?.list)) {
      throw new Error(`Unexpected DLT payload: success=${json?.success}, errorMessage=${json?.errorMessage}`);
    }
    for (const item of json.value.list) {
      const normalized = normalizeDLTItem(item);
      if (normalized) results.push(normalized);
    }
    if (json.value.list.length < 100) break;
  }
  if (!results.length) {
    throw new Error("DLT API returned 0 valid draws");
  }
  return results;
}

export function mergeDraws(fresh = [], existing = [], maxKeep = 200) {
  const map = new Map();
  for (const d of existing) {
    if (d && d.issue && d.date) map.set(String(d.issue), d);
  }
  for (const d of fresh) {
    if (d && d.issue && d.date) map.set(String(d.issue), d);
  }
  return [...map.values()]
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return Number(b.issue) - Number(a.issue);
    })
    .slice(0, maxKeep);
}

export async function fetchAllLotteryData({
  pages = 2,
  existingSSQ = [],
  existingDLT = [],
  maxKeep = 200,
} = {}) {
  const [ssqRes, dltRes] = await Promise.allSettled([fetchSSQ(pages), fetchDLT(pages)]);
  const errors = {};

  let ssq = Array.isArray(existingSSQ) ? existingSSQ : [];
  let ssqSource = "cached";
  if (ssqRes.status === "fulfilled") {
    ssq = mergeDraws(ssqRes.value, ssq, maxKeep);
    ssqSource = "live";
  } else {
    errors.ssq = ssqRes.reason?.message || String(ssqRes.reason);
  }

  let dlt = Array.isArray(existingDLT) ? existingDLT : [];
  let dltSource = "cached";
  if (dltRes.status === "fulfilled") {
    dlt = mergeDraws(dltRes.value, dlt, maxKeep);
    dltSource = "live";
  } else {
    errors.dlt = dltRes.reason?.message || String(dltRes.reason);
  }

  const now = new Date();
  const meta = {
    updatedAt: now.toISOString(),
    beijingUpdatedAt: formatBeijingTimestamp(now),
    ssq: {
      latestIssue: ssq[0]?.issue || "",
      latestDate: ssq[0]?.date || "",
      count: ssq.length,
    },
    dlt: {
      latestIssue: dlt[0]?.issue || "",
      latestDate: dlt[0]?.date || "",
      count: dlt.length,
    },
    sources: {
      ssq: ssqSource,
      dlt: dltSource,
    },
  };

  return { ssq, dlt, meta, errors };
}
