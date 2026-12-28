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

const NON_RETRYABLE_STATUS = new Set([403, 404, 429, 567]);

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

export async function fetchJsonWithRetry(url, headers = {}, retries = 2, timeoutMs = 12000) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} from ${url}`);
        if (NON_RETRYABLE_STATUS.has(res.status)) {
          err.noRetry = true;
        }
        throw err;
      }
      const text = await res.text();
      if (!text || text.trim().startsWith("<")) {
        const err = new Error(`Non-JSON HTML response from ${url}`);
        err.noRetry = true;
        throw err;
      }
      return JSON.parse(text);
    } catch (err) {
      lastError = err;
      if (err?.noRetry || attempt >= retries) break;
      await sleep(500 * Math.pow(2, attempt - 1));
    }
  }
  throw lastError;
}

function normalizeSSQOfficialItem(item) {
  const issue = String(item?.code ?? "").trim();
  const date = String(item?.date ?? "").trim().slice(0, 10);
  if (!issue || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const front = [...new Set(
    String(item?.red ?? "")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 33)
  )].sort((a, b) => a - b);

  const blueNum = Number(String(item?.blue ?? "").trim());
  if (front.length !== 6 || !Number.isInteger(blueNum) || blueNum < 1 || blueNum > 16) {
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
    front,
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

function normalizeDLTOfficialItem(item) {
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

export function normalizeSinaItem(gameId, item) {
  const issue = String(item?.issueNo ?? "").trim();
  const date = String(item?.openTime ?? "").trim().slice(0, 10);
  if (!issue || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const isSSQ = gameId === "ssq";
  const frontMax = isSSQ ? 33 : 35;
  const frontPick = isSSQ ? 6 : 5;
  const backMax = isSSQ ? 16 : 12;
  const backPick = isSSQ ? 1 : 2;

  const front = [...new Set(
    (Array.isArray(item?.redResults) ? item.redResults : [])
      .map((s) => Number(String(s).trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= frontMax)
  )].sort((a, b) => a - b);

  const back = [...new Set(
    (Array.isArray(item?.blueResults) ? item.blueResults : [])
      .map((s) => Number(String(s).trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= backMax)
  )].sort((a, b) => a - b);

  if (front.length !== frontPick || back.length !== backPick) return null;

  const rawPrizes = Array.isArray(item?.prizeList) ? item.prizeList : [];
  const prizes = rawPrizes
    .map((p) => ({
      level: String(p?.prizeDesc ?? "").trim(),
      count: parseNum(p?.prizeCount),
      money: parseNum(p?.prizeMoney),
    }))
    .filter((p) => p.level && (p.count > 0 || p.money > 0));

  const first = prizes.find((p) => p.level === "一等奖") || { count: 0, money: 0 };
  const firstExtra =
    prizes.find((p) => p.level === "追加一等奖" || p.level === "一等奖(追加)") || {
      count: 0,
      money: 0,
    };
  const second = prizes.find((p) => p.level === "二等奖") || { count: 0, money: 0 };

  return {
    issue,
    date,
    week: weekdayFromDate(date),
    front,
    back,
    sales: parseNum(item?.saleMoney),
    pool: parseNum(item?.poolMoney),
    prizes,
    firstPrizeCount: first.count,
    firstPrizeMoney: first.money,
    secondPrizeCount: second.count,
    secondPrizeMoney: second.money,
    firstPrizeExtraCount: firstExtra.count,
    firstPrizeExtraMoney: firstExtra.money,
    regionNote: String(item?.prize1Detail ?? "").trim(),
  };
}

export function normalizeHuiniaoItem(gameId, item) {
  const issue = String(item?.code ?? "").trim();
  const date = String(item?.day ?? "").trim().slice(0, 10);
  if (!issue || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const keys = ["one", "two", "three", "four", "five", "six", "seven"];
  const nums = keys.map((k) => Number(String(item?.[k] ?? "").trim()));
  if (nums.length !== 7 || nums.some((n) => !Number.isInteger(n))) return null;

  const isSSQ = gameId === "ssq";
  const frontMax = isSSQ ? 33 : 35;
  const frontPick = isSSQ ? 6 : 5;
  const backMax = isSSQ ? 16 : 12;
  const backPick = isSSQ ? 1 : 2;

  const front = [...new Set(nums.slice(0, frontPick))]
    .filter((n) => n >= 1 && n <= frontMax)
    .sort((a, b) => a - b);
  const back = [...new Set(nums.slice(frontPick, 7))]
    .filter((n) => n >= 1 && n <= backMax)
    .sort((a, b) => a - b);

  if (front.length !== frontPick || back.length !== backPick) return null;

  return {
    issue,
    date,
    week: weekdayFromDate(date),
    front,
    back,
    sales: 0,
    pool: 0,
    prizes: [],
    firstPrizeCount: 0,
    firstPrizeMoney: 0,
    secondPrizeCount: 0,
    secondPrizeMoney: 0,
    firstPrizeExtraCount: 0,
    firstPrizeExtraMoney: 0,
    regionNote: "",
  };
}

// Tier 1: Official lottery sites
async function fetchSSQOfficial(pages = 2) {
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
      const normalized = normalizeSSQOfficialItem(item);
      if (normalized) results.push(normalized);
    }
    if (json.result.length < 100) break;
  }
  if (!results.length) {
    throw new Error("SSQ official API returned 0 valid draws");
  }
  return results;
}

async function fetchDLTOfficial(pages = 2) {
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
      const normalized = normalizeDLTOfficialItem(item);
      if (normalized) results.push(normalized);
    }
    if (json.value.list.length < 100) break;
  }
  if (!results.length) {
    throw new Error("DLT official API returned 0 valid draws");
  }
  return results;
}

// Tier 2: Sina Lottery Gateway (works reliably from overseas/cloud IPs, with full pool/sales/prize enrichment)
async function fetchSina(gameId, pages = 2, existing = []) {
  const lottoType = gameId === "ssq" ? "101" : "201";
  const headers = {
    "User-Agent": UA,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9",
    Referer: "https://lottery.sina.com.cn/",
  };

  const results = [];
  for (let page = 1; page <= pages; page++) {
    const url = `https://mix.lottery.sina.com.cn/gateway/index/entry?format=json&__caller__=wap&__version__=1.0.0&__verno__=1&cat1=gameOpenList&lottoType=${lottoType}&paginationType=1&page=${page}&pageSize=100`;
    const json = await fetchJsonWithRetry(url, headers);
    if (json?.result?.status?.code !== 0 || !Array.isArray(json?.result?.data)) {
      throw new Error(`Unexpected Sina ${gameId} list payload: code=${json?.result?.status?.code}`);
    }
    for (const item of json.result.data) {
      const normalized = normalizeSinaItem(gameId, item);
      if (normalized) results.push(normalized);
    }
    if (json.result.data.length < 100) break;
  }

  if (!results.length) {
    throw new Error(`Sina ${gameId} API returned 0 valid draws`);
  }

  // Enrich the newest 10 draws missing pool/prizes using gameOpenInfo
  const existingMap = new Map(existing.map((d) => [String(d.issue), d]));
  const newestTen = [...results]
    .sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : Number(b.issue) - Number(a.issue)))
    .slice(0, 10);

  const needDetail = newestTen.filter((d) => {
    const prev = existingMap.get(d.issue);
    return !(prev && prev.pool > 0 && Array.isArray(prev.prizes) && prev.prizes.length > 0);
  });

  const detailMap = new Map();
  for (let i = 0; i < needDetail.length; i += 5) {
    const batch = needDetail.slice(i, i + 5);
    const settled = await Promise.allSettled(
      batch.map(async (d) => {
        const url = `https://mix.lottery.sina.com.cn/gateway/index/entry?format=json&__caller__=wap&__version__=1.0.0&__verno__=1&cat1=gameOpenInfo&lottoType=${lottoType}&issueNo=${encodeURIComponent(d.issue)}`;
        const json = await fetchJsonWithRetry(url, headers, 2, 10000);
        if (json?.result?.status?.code === 0 && json?.result?.data?.issueNo) {
          return normalizeSinaItem(gameId, json.result.data);
        }
        return null;
      })
    );
    for (const res of settled) {
      if (res.status === "fulfilled" && res.value) {
        detailMap.set(res.value.issue, res.value);
      }
    }
  }

  return results.map((d) => detailMap.get(d.issue) || d);
}

// Tier 3: Huiniao Open API (numbers + date fallback)
async function fetchHuiniao(gameId, pages = 2) {
  const headers = {
    "User-Agent": UA,
    Accept: "application/json, text/plain, */*",
  };
  const results = [];
  for (let page = 1; page <= pages; page++) {
    const url = `https://api.huiniao.top/interface/home/lotteryHistory?type=${gameId}&page=${page}&limit=100`;
    const json = await fetchJsonWithRetry(url, headers);
    const list = json?.data?.data?.list;
    if (json?.code !== 1 || !Array.isArray(list)) {
      throw new Error(`Unexpected Huiniao ${gameId} payload: code=${json?.code}`);
    }
    for (const item of list) {
      const normalized = normalizeHuiniaoItem(gameId, item);
      if (normalized) results.push(normalized);
    }
    if (list.length < 100) break;
  }
  if (!results.length) {
    throw new Error(`Huiniao ${gameId} API returned 0 valid draws`);
  }
  return results;
}

function mergeOneDraw(prev, next) {
  if (!prev) return next;
  const keepPrizes =
    Array.isArray(next.prizes) && next.prizes.length > 0
      ? next.prizes
      : Array.isArray(prev.prizes)
        ? prev.prizes
        : [];
  const hasRichFresh = next.firstPrizeCount > 0 || next.firstPrizeMoney > 0 || keepPrizes === next.prizes;
  return {
    issue: next.issue || prev.issue,
    date: next.date || prev.date,
    week: next.week || prev.week,
    front: Array.isArray(next.front) && next.front.length ? next.front : prev.front,
    back: Array.isArray(next.back) && next.back.length ? next.back : prev.back,
    sales: next.sales > 0 ? next.sales : prev.sales || 0,
    pool: next.pool > 0 ? next.pool : prev.pool || 0,
    prizes: keepPrizes,
    firstPrizeCount:
      next.firstPrizeCount > 0 ? next.firstPrizeCount : hasRichFresh ? next.firstPrizeCount : prev.firstPrizeCount || 0,
    firstPrizeMoney:
      next.firstPrizeMoney > 0 ? next.firstPrizeMoney : prev.firstPrizeMoney || 0,
    secondPrizeCount:
      next.secondPrizeCount > 0 ? next.secondPrizeCount : prev.secondPrizeCount || 0,
    secondPrizeMoney:
      next.secondPrizeMoney > 0 ? next.secondPrizeMoney : prev.secondPrizeMoney || 0,
    firstPrizeExtraCount:
      next.firstPrizeExtraCount > 0 ? next.firstPrizeExtraCount : prev.firstPrizeExtraCount || 0,
    firstPrizeExtraMoney:
      next.firstPrizeExtraMoney > 0 ? next.firstPrizeExtraMoney : prev.firstPrizeExtraMoney || 0,
    regionNote: next.regionNote ? next.regionNote : prev.regionNote || "",
  };
}

export function mergeDraws(fresh = [], existing = [], maxKeep = 200) {
  const map = new Map();
  for (const d of existing) {
    if (d && d.issue && d.date) map.set(String(d.issue), d);
  }
  for (const d of fresh) {
    if (!d || !d.issue || !d.date) continue;
    const key = String(d.issue);
    map.set(key, mergeOneDraw(map.get(key), d));
  }
  return [...map.values()]
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return Number(b.issue) - Number(a.issue);
    })
    .slice(0, maxKeep);
}

async function fetchGameWithFallbacks(gameId, pages, existing) {
  const notes = [];
  const tiers = [
    {
      name: "official",
      fn: () => (gameId === "ssq" ? fetchSSQOfficial(pages) : fetchDLTOfficial(pages)),
    },
    {
      name: "sina",
      fn: () => fetchSina(gameId, pages, existing),
    },
    {
      name: "huiniao",
      fn: () => fetchHuiniao(gameId, pages),
    },
  ];

  for (const tier of tiers) {
    try {
      const draws = await tier.fn();
      return { draws, source: tier.name, notes };
    } catch (err) {
      notes.push(`${tier.name}: ${err?.message || String(err)}`);
    }
  }

  throw new Error(notes.join(" | "));
}

export async function fetchSSQ(pages = 2, existing = []) {
  const res = await fetchGameWithFallbacks("ssq", pages, existing);
  return res.draws;
}

export async function fetchDLT(pages = 2, existing = []) {
  const res = await fetchGameWithFallbacks("dlt", pages, existing);
  return res.draws;
}

export async function fetchAllLotteryData({
  pages = 2,
  existingSSQ = [],
  existingDLT = [],
  maxKeep = 200,
} = {}) {
  const [ssqRes, dltRes] = await Promise.allSettled([
    fetchGameWithFallbacks("ssq", pages, existingSSQ),
    fetchGameWithFallbacks("dlt", pages, existingDLT),
  ]);
  const errors = {};
  const fallbackNotes = {};

  let ssq = Array.isArray(existingSSQ) ? existingSSQ : [];
  let ssqSource = "cached";
  if (ssqRes.status === "fulfilled") {
    ssq = mergeDraws(ssqRes.value.draws, ssq, maxKeep);
    ssqSource = ssqRes.value.source;
    if (ssqRes.value.notes.length) {
      fallbackNotes.ssq = ssqRes.value.notes.join(" | ");
    }
  } else {
    errors.ssq = ssqRes.reason?.message || String(ssqRes.reason);
  }

  let dlt = Array.isArray(existingDLT) ? existingDLT : [];
  let dltSource = "cached";
  if (dltRes.status === "fulfilled") {
    dlt = mergeDraws(dltRes.value.draws, dlt, maxKeep);
    dltSource = dltRes.value.source;
    if (dltRes.value.notes.length) {
      fallbackNotes.dlt = dltRes.value.notes.join(" | ");
    }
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

  return { ssq, dlt, meta, errors, fallbackNotes };
}
