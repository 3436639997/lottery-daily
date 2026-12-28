import {
  GAME_CONFIG,
  analyzeCombination,
  computeGameStats,
  getBeijingParts,
  getZoneIndex,
  pad2,
} from "./stats.js";

export const STRATEGIES = [
  {
    id: "balanced",
    name: "冷热均衡",
    badge: "推荐",
    desc: "热号、温号、冷号均衡搭配，和值与奇偶尽量落在常见区间。",
    howItWorks: "按分析窗口将号码分为热/温/冷三档均衡抽样，并筛选奇偶与和值较稳健的组合。",
  },
  {
    id: "hot",
    name: "高频追热",
    badge: "热度",
    desc: "优先倾向近期出现更频繁的“当红热号”，走顺势手感。",
    howItWorks: "以 (出现次数 + 0.5)² 作为加权权重进行无放回随机抽样。",
  },
  {
    id: "cold",
    name: "追冷补漏",
    badge: "遗漏",
    desc: "关注长期未出现的遗漏号码，适合喜欢守冷等回补的玩家。",
    howItWorks: "以 (当前遗漏期数 + 1)^1.6 作为加权权重进行无放回随机抽样。",
  },
  {
    id: "trend",
    name: "走势模拟",
    badge: "模型",
    desc: "综合近30期热度、遗漏回归均值倾向与上期同现关联度。",
    howItWorks: "结合短期频次、平均遗漏回归度及上期共现频率加权，并偏好常见和值带与多区覆盖。",
  },
  {
    id: "lucky",
    name: "幸运密码",
    badge: "专属",
    desc: "输入生日、纪念日或今日心情词，当天同词生成固定专属号码。",
    howItWorks: "基于北京时间日期 + 关键词 + 轮次进行哈希种子化（Mulberry32）确定性抽样。",
  },
  {
    id: "random",
    name: "纯随机机选",
    badge: "公平",
    desc: "每个号码完全等概率随机抽出，最贴近真实开奖本质。",
    howItWorks: "使用浏览器 crypto.getRandomValues 等概率无放回随机抽样。",
  },
];

export function cryptoRandom() {
  const g = globalThis.crypto;
  if (g && typeof g.getRandomValues === "function") {
    const arr = new Uint32Array(1);
    g.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

export function hashStringFNV1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function createSeededRng(seedStr) {
  let a = hashStringFNV1a(String(seedStr));
  if (a === 0) a = 0x6d2b79f5;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function weightedSampleWithoutReplacement(pool, weightFn, k, rng) {
  const chosen = [];
  const available = [...pool];
  const need = Math.min(Math.max(0, k), available.length);

  for (let step = 0; step < need; step++) {
    const weights = available.map((item) => {
      const w = Number(weightFn(item));
      return Number.isFinite(w) && w > 0 ? w : 0.0001;
    });
    const total = weights.reduce((acc, w) => acc + w, 0);
    let r = rng() * total;
    let pickIdx = available.length - 1;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        pickIdx = i;
        break;
      }
    }
    chosen.push(available[pickIdx]);
    available.splice(pickIdx, 1);
  }
  return chosen;
}

function sanitizeLocks(locks, maxVal, maxPick) {
  if (!Array.isArray(locks)) return [];
  const unique = [];
  for (const raw of locks) {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= maxVal && !unique.includes(n)) {
      unique.push(n);
    }
  }
  return unique.sort((a, b) => a - b).slice(0, maxPick);
}

function pickUniform(pool, k, rng) {
  return weightedSampleWithoutReplacement(pool, () => 1, k, rng);
}

function buildTrendScores(gameId, allDraws, stats) {
  const cfg = GAME_CONFIG[gameId];
  const recent30 = allDraws.slice(0, Math.min(30, allDraws.length));
  const recentCounts = new Map();
  for (let n = 1; n <= cfg.frontMax; n++) recentCounts.set(n, 0);
  for (const d of recent30) {
    for (const n of d.front) recentCounts.set(n, (recentCounts.get(n) || 0) + 1);
  }

  const lastDrawSet = new Set(allDraws[0]?.front || []);
  const cooccur = new Map();
  for (let n = 1; n <= cfg.frontMax; n++) cooccur.set(n, 0);
  for (const d of allDraws.slice(0, Math.min(80, allDraws.length))) {
    const overlap = d.front.some((n) => lastDrawSet.has(n));
    if (!overlap) continue;
    for (const n of d.front) {
      cooccur.set(n, (cooccur.get(n) || 0) + 1);
    }
  }

  const frontScores = new Map();
  for (const item of stats.front) {
    const recency = (recentCounts.get(item.num) || 0) / Math.max(1, recent30.length);
    const avgOm = Math.max(1, item.avgOmission);
    const omissionDistance = Math.abs(item.currentOmission - avgOm) / (avgOm + 2);
    const reversionScore = Math.max(0.15, 1.3 - omissionDistance * 0.75);
    const affinity = (cooccur.get(item.num) || 0) / 15;
    const score = 0.6 + recency * 6.5 + reversionScore * 1.4 + affinity * 0.9;
    frontScores.set(item.num, score);
  }

  const backScores = new Map();
  for (const item of stats.back) {
    const avgOm = Math.max(1, item.avgOmission);
    const reversion = item.currentOmission >= avgOm ? 1.35 : 0.95;
    const score = 0.8 + item.count * 0.28 + reversion * 0.65;
    backScores.set(item.num, score);
  }

  return { frontScores, backScores };
}

function scoreBalancedCandidate(gameId, front, stats, rng) {
  const sum = front.reduce((a, b) => a + b, 0);
  const odd = front.filter((n) => n % 2 === 1).length;
  const big = front.filter((n) => n >= GAME_CONFIG[gameId].frontBigStart).length;
  const zones = new Set(front.map((n) => getZoneIndex(gameId, n))).size;

  let score = 100;
  if (sum >= stats.sumBand.p20 && sum <= stats.sumBand.p80) score += 28;
  else if (sum >= stats.minSum && sum <= stats.maxSum) score += 10;
  else score -= 18;

  const idealOddMid = front.length / 2;
  score -= Math.abs(odd - idealOddMid) * 14;
  score -= Math.abs(big - idealOddMid) * 10;
  if (zones >= 3) score += 16;
  else if (zones === 2) score += 6;
  else score -= 12;

  return score + rng() * 14;
}

function sampleBalancedFront(gameId, lockedFront, stats, rng) {
  const cfg = GAME_CONFIG[gameId];
  const need = cfg.frontPick - lockedFront.length;
  if (need <= 0) return [...lockedFront].sort((a, b) => a - b);

  const lockedSet = new Set(lockedFront);
  const availableItems = stats.front.filter((x) => !lockedSet.has(x.num));
  const hotPool = availableItems.filter((x) => x.temp === "hot").map((x) => x.num);
  const warmPool = availableItems.filter((x) => x.temp === "warm").map((x) => x.num);
  const coldPool = availableItems.filter((x) => x.temp === "cold").map((x) => x.num);

  let bestFront = null;
  let bestScore = -Infinity;

  for (let attempt = 0; attempt < 24; attempt++) {
    const picked = [];
    // Target ~40% hot, ~40% warm, ~20% cold among unlocked slots
    const wantHot = Math.min(hotPool.length, Math.max(0, Math.round(need * 0.4)));
    const wantCold = Math.min(coldPool.length, Math.max(need >= 3 ? 1 : 0, Math.round(need * 0.22)));
    const wantWarm = Math.min(warmPool.length, Math.max(0, need - wantHot - wantCold));

    picked.push(...pickUniform(hotPool, wantHot, rng));
    picked.push(...pickUniform(warmPool, wantWarm, rng));
    picked.push(...pickUniform(coldPool, wantCold, rng));

    const remainingNeeded = need - picked.length;
    if (remainingNeeded > 0) {
      const usedSet = new Set(picked);
      const rest = availableItems.map((x) => x.num).filter((n) => !usedSet.has(n));
      picked.push(...pickUniform(rest, remainingNeeded, rng));
    }

    const candidate = [...lockedFront, ...picked].sort((a, b) => a - b);
    const sc = scoreBalancedCandidate(gameId, candidate, stats, rng);
    if (sc > bestScore) {
      bestScore = sc;
      bestFront = candidate;
    }
  }
  return bestFront;
}

function sampleSingleTicket({
  gameId,
  strategy,
  stats,
  trendScores,
  lockedFront,
  lockedBack,
  rng,
}) {
  const cfg = GAME_CONFIG[gameId];
  const lockedFrontSet = new Set(lockedFront);
  const lockedBackSet = new Set(lockedBack);
  const availFront = stats.front.filter((x) => !lockedFrontSet.has(x.num));
  const availBack = stats.back.filter((x) => !lockedBackSet.has(x.num));
  const needFront = cfg.frontPick - lockedFront.length;
  const needBack = cfg.backPick - lockedBack.length;

  let frontPicked = [];
  let backPicked = [];

  if (strategy === "balanced") {
    const front = sampleBalancedFront(gameId, lockedFront, stats, rng);
    const back = [
      ...lockedBack,
      ...weightedSampleWithoutReplacement(
        availBack,
        (x) => (x.temp === "warm" ? 1.5 : x.temp === "hot" ? 1.25 : 1.05),
        needBack,
        rng
      ).map((x) => x.num),
    ].sort((a, b) => a - b);
    return { front, back };
  }

  if (strategy === "hot") {
    frontPicked = weightedSampleWithoutReplacement(
      availFront,
      (x) => Math.pow(x.count + 0.5, 2),
      needFront,
      rng
    ).map((x) => x.num);
    backPicked = weightedSampleWithoutReplacement(
      availBack,
      (x) => Math.pow(x.count + 0.5, 2),
      needBack,
      rng
    ).map((x) => x.num);
  } else if (strategy === "cold") {
    frontPicked = weightedSampleWithoutReplacement(
      availFront,
      (x) => Math.pow(x.currentOmission + 1, 1.6),
      needFront,
      rng
    ).map((x) => x.num);
    backPicked = weightedSampleWithoutReplacement(
      availBack,
      (x) => Math.pow(x.currentOmission + 1, 1.6),
      needBack,
      rng
    ).map((x) => x.num);
  } else if (strategy === "trend") {
    let bestFront = null;
    let bestScore = -Infinity;
    for (let attempt = 0; attempt < 20; attempt++) {
      const sample = weightedSampleWithoutReplacement(
        availFront,
        (x) => trendScores.frontScores.get(x.num) || 1,
        needFront,
        rng
      ).map((x) => x.num);
      const candidate = [...lockedFront, ...sample].sort((a, b) => a - b);
      const sum = candidate.reduce((a, b) => a + b, 0);
      const zones = new Set(candidate.map((n) => getZoneIndex(gameId, n))).size;
      let sc = 50 + rng() * 12;
      if (sum >= stats.sumBand.p15 && sum <= stats.sumBand.p85) sc += 30;
      if (zones >= 2) sc += 15;
      if (zones >= 3) sc += 8;
      if (sc > bestScore) {
        bestScore = sc;
        bestFront = candidate;
      }
    }
    const back = [
      ...lockedBack,
      ...weightedSampleWithoutReplacement(
        availBack,
        (x) => trendScores.backScores.get(x.num) || 1,
        needBack,
        rng
      ).map((x) => x.num),
    ].sort((a, b) => a - b);
    return { front: bestFront, back };
  } else {
    // 'lucky' and 'random' both sample uniformly using the provided rng
    frontPicked = pickUniform(availFront.map((x) => x.num), needFront, rng);
    backPicked = pickUniform(availBack.map((x) => x.num), needBack, rng);
  }

  return {
    front: [...lockedFront, ...frontPicked].sort((a, b) => a - b),
    back: [...lockedBack, ...backPicked].sort((a, b) => a - b),
  };
}

function buildReason(strategy, analysis, stats, { seedLabel, lockedCount }) {
  const parts = [];
  if (strategy === "balanced") {
    parts.push(`热${analysis.hotCount} 温${analysis.warmCount} 冷${analysis.coldCount} 均衡搭配`);
    if (analysis.sum >= stats.sumBand.p20 && analysis.sum <= stats.sumBand.p80) {
      parts.push(`和值落入常见带(${stats.sumBand.p20}-${stats.sumBand.p80})`);
    }
  } else if (strategy === "hot") {
    parts.push(`高频顺势选号，含 ${analysis.hotCount} 个热号`);
  } else if (strategy === "cold") {
    parts.push(`侧重遗漏回补，含 ${analysis.coldCount} 个冷号`);
  } else if (strategy === "trend") {
    parts.push(`综合热度、遗漏回归与上期关联，奇偶 ${analysis.oddCount}:${analysis.evenCount}`);
  } else if (strategy === "lucky") {
    parts.push(`由今日幸运词「${seedLabel}」专属生成`);
  } else {
    parts.push("全号码等概率随机抽出");
  }
  if (lockedCount > 0) {
    parts.push(`已保留 ${lockedCount} 个胆码`);
  }
  return parts.join(" · ");
}

export function generatePicks({
  gameId = "ssq",
  strategy = "balanced",
  allDraws = [],
  windowSize = 50,
  count = 5,
  lockedFront = [],
  lockedBack = [],
  seedText = "",
  nonce = 0,
  now = new Date(),
  rng: customRng,
} = {}) {
  const cfg = GAME_CONFIG[gameId];
  if (!cfg) throw new Error(`Unknown gameId: ${gameId}`);

  const validStrategy = STRATEGIES.some((s) => s.id === strategy) ? strategy : "balanced";
  const safeCount = Math.min(Math.max(1, Math.round(Number(count) || 5)), 10);
  const safeLockedFront = sanitizeLocks(lockedFront, cfg.frontMax, cfg.frontPick);
  const safeLockedBack = sanitizeLocks(lockedBack, cfg.backMax, cfg.backPick);

  const stats = computeGameStats(gameId, allDraws, windowSize);
  const trendScores = validStrategy === "trend" ? buildTrendScores(gameId, allDraws, stats) : null;

  const beijingDate = getBeijingParts(now).dateStr;
  const seedLabel = String(seedText || "").trim() || "今日好运";
  const rng =
    typeof customRng === "function"
      ? customRng
      : validStrategy === "lucky"
        ? createSeededRng(`${beijingDate}:${gameId}:${seedLabel}:${nonce}`)
        : cryptoRandom;

  const tickets = [];
  const seenKeys = new Set();
  const maxAttempts = safeCount * 30;
  let attempts = 0;

  while (tickets.length < safeCount && attempts < maxAttempts) {
    attempts++;
    const { front, back } = sampleSingleTicket({
      gameId,
      strategy: validStrategy,
      stats,
      trendScores,
      lockedFront: safeLockedFront,
      lockedBack: safeLockedBack,
      rng,
    });
    const key = `${front.join(",")}|${back.join(",")}`;
    if (seenKeys.has(key) && attempts < maxAttempts - safeCount) {
      continue;
    }
    seenKeys.add(key);

    const analysis = analyzeCombination(gameId, front, back, stats, allDraws);
    const reason = buildReason(validStrategy, analysis, stats, {
      seedLabel,
      lockedCount: safeLockedFront.length + safeLockedBack.length,
    });

    tickets.push({
      id: `${gameId}-${Date.now()}-${tickets.length}-${Math.floor(rng() * 1e5)}`,
      gameId,
      strategy: validStrategy,
      front,
      back,
      lockedFront: [...safeLockedFront],
      lockedBack: [...safeLockedBack],
      analysis,
      reason,
      createdAt: now.toISOString(),
      seedLabel: validStrategy === "lucky" ? seedLabel : "",
    });
  }

  return tickets;
}

export function formatTicketPlainText(ticket) {
  const cfg = GAME_CONFIG[ticket.gameId];
  const f = ticket.front.map(pad2).join(" ");
  const b = ticket.back.map(pad2).join(" ");
  return `${cfg.shortName}: ${f} + ${b}`;
}

export function matchTicketAgainstDraw(gameId, ticket, draw) {
  if (!ticket || !draw) return null;
  const frontSet = new Set(draw.front);
  const backSet = new Set(draw.back);
  const frontHits = ticket.front.filter((n) => frontSet.has(n));
  const backHits = ticket.back.filter((n) => backSet.has(n));
  const f = frontHits.length;
  const b = backHits.length;

  let prizeLabel = "未中奖";
  if (gameId === "ssq") {
    if (f === 6 && b === 1) prizeLabel = "一等奖";
    else if (f === 6) prizeLabel = "二等奖";
    else if (f === 5 && b === 1) prizeLabel = "三等奖(3000元)";
    else if (f === 5 || (f === 4 && b === 1)) prizeLabel = "四等奖(200元)";
    else if (f === 4 || (f === 3 && b === 1)) prizeLabel = "五等奖(10元)";
    else if (b === 1) prizeLabel = "六等奖(5元)";
  } else {
    // 超级大乐透 2026 年七等奖新规
    if (f === 5 && b === 2) prizeLabel = "一等奖";
    else if (f === 5 && b === 1) prizeLabel = "二等奖";
    else if ((f === 5 && b === 0) || (f === 4 && b === 2)) prizeLabel = "三等奖(5000元)";
    else if (f === 4 && b === 1) prizeLabel = "四等奖(300元)";
    else if ((f === 4 && b === 0) || (f === 3 && b === 2)) prizeLabel = "五等奖(150元)";
    else if ((f === 3 && b === 1) || (f === 2 && b === 2)) prizeLabel = "六等奖(15元)";
    else if ((f === 3 && b === 0) || (f === 2 && b === 1) || (f === 1 && b === 2) || (f === 0 && b === 2)) {
      prizeLabel = "七等奖(5元)";
    }
  }

  return {
    issue: draw.issue,
    frontHits,
    backHits,
    frontHitCount: f,
    backHitCount: b,
    isWin: prizeLabel !== "未中奖",
    prizeLabel,
  };
}
