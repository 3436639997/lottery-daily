export const GAME_CONFIG = {
  ssq: {
    id: "ssq",
    name: "双色球",
    shortName: "双色球",
    frontMax: 33,
    frontPick: 6,
    backMax: 16,
    backPick: 1,
    frontLabel: "红球",
    backLabel: "蓝球",
    frontBigStart: 17,
    backBigStart: 9,
    zones: [
      [1, 11],
      [12, 22],
      [23, 33],
    ],
    zoneLabels: ["一区(01-11)", "二区(12-22)", "三区(23-33)"],
    drawDays: [2, 4, 0], // 周二、周四、周日
    drawDayLabel: "每周二、四、日开奖",
    cutoffHour: 20,
    cutoffMinute: 0,
    drawTimeStr: "21:15",
    cutoffTimeStr: "20:00",
    accentColor: "#D9363E",
    backAccentColor: "#2563EB",
    org: "中国福利彩票",
  },
  dlt: {
    id: "dlt",
    name: "超级大乐透",
    shortName: "大乐透",
    frontMax: 35,
    frontPick: 5,
    backMax: 12,
    backPick: 2,
    frontLabel: "前区",
    backLabel: "后区",
    frontBigStart: 18,
    backBigStart: 7,
    zones: [
      [1, 12],
      [13, 24],
      [25, 35],
    ],
    zoneLabels: ["一区(01-12)", "二区(13-24)", "三区(25-35)"],
    drawDays: [1, 3, 6], // 周一、周三、周六
    drawDayLabel: "每周一、三、六开奖",
    cutoffHour: 21,
    cutoffMinute: 0,
    drawTimeStr: "21:25",
    cutoffTimeStr: "21:00",
    accentColor: "#1D6FE2",
    backAccentColor: "#D97706",
    org: "中国体育彩票",
  },
};

const WEEKDAY_CN = ["日", "一", "二", "三", "四", "五", "六"];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // 周一到周日

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function formatMoneyYi(amount) {
  const num = Number(amount) || 0;
  if (num <= 0) return "—";
  if (num >= 1e8) {
    return `${(num / 1e8).toFixed(2)} 亿`;
  }
  if (num >= 1e4) {
    const wan = num / 1e4;
    return `${wan >= 100 ? wan.toFixed(1) : wan.toFixed(2)} 万`;
  }
  return `${Math.round(num).toLocaleString("zh-CN")} 元`;
}

export function formatPrizeExact(amount) {
  const num = Number(amount) || 0;
  if (num <= 0) return "—";
  return `${Math.round(num).toLocaleString("zh-CN")} 元`;
}

export function getBeijingParts(now = new Date()) {
  const shifted = new Date(now.getTime() + 8 * 3600 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const weekday = shifted.getUTCDay();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  return {
    year,
    month,
    day,
    weekday,
    hour,
    minute,
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
    weekdayCn: WEEKDAY_CN[weekday],
  };
}

function addDaysBeijing(dateStr, offsetDays) {
  const base = new Date(`${dateStr}T12:00:00+08:00`);
  const next = new Date(base.getTime() + offsetDays * 86400 * 1000);
  return getBeijingParts(next);
}

function gameForWeekday(weekday) {
  if (GAME_CONFIG.ssq.drawDays.includes(weekday)) return "ssq";
  if (GAME_CONFIG.dlt.drawDays.includes(weekday)) return "dlt";
  return null;
}

function formatDurationMinutes(totalMinutes) {
  const mins = Math.max(0, Math.floor(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) return `${h}小时${m}分钟`;
  return `${m}分钟`;
}

function findNextDrawForGame(gameId, todayParts, hasDrawnToday) {
  const cfg = GAME_CONFIG[gameId];
  for (let offset = 0; offset <= 7; offset++) {
    const p = offset === 0 ? todayParts : addDaysBeijing(todayParts.dateStr, offset);
    if (!cfg.drawDays.includes(p.weekday)) continue;
    if (offset === 0 && hasDrawnToday) continue;
    let label = "";
    if (offset === 0) label = "今晚";
    else if (offset === 1) label = "明天";
    else if (offset === 2) label = "后天";
    else label = `周${p.weekdayCn}`;
    return {
      offset,
      dateStr: p.dateStr,
      weekday: p.weekday,
      weekdayCn: p.weekdayCn,
      label,
      drawTimeStr: cfg.drawTimeStr,
      cutoffTimeStr: cfg.cutoffTimeStr,
    };
  }
  return null;
}

export function getDailySchedule(ssqDraws = [], dltDraws = [], now = new Date()) {
  const today = getBeijingParts(now);
  const todayGame = gameForWeekday(today.weekday);
  const latestByGame = {
    ssq: ssqDraws[0] || null,
    dlt: dltDraws[0] || null,
  };

  const hasTodayDraw = {
    ssq: latestByGame.ssq?.date === today.dateStr,
    dlt: latestByGame.dlt?.date === today.dateStr,
  };

  let todayStatus = "rest";
  let countdownText = "";
  let statusBadge = "今日休市";

  const nowMinutes = today.hour * 60 + today.minute;

  if (todayGame) {
    const cfg = GAME_CONFIG[todayGame];
    const cutoffMinutes = cfg.cutoffHour * 60 + cfg.cutoffMinute;
    const drawParts = cfg.drawTimeStr.split(":").map(Number);
    const drawMinutes = drawParts[0] * 60 + drawParts[1];

    if (hasTodayDraw[todayGame]) {
      todayStatus = "drawn";
      statusBadge = "今晚已开奖";
      countdownText = `今日 ${cfg.shortName} 第 ${latestByGame[todayGame].issue} 期结果已同步`;
    } else if (nowMinutes < cutoffMinutes) {
      todayStatus = "open";
      statusBadge = "今日开奖";
      countdownText = `距今晚 ${cfg.cutoffTimeStr} 停售还有 ${formatDurationMinutes(cutoffMinutes - nowMinutes)}`;
    } else if (nowMinutes < drawMinutes) {
      todayStatus = "closed";
      statusBadge = "待开奖";
      countdownText = `已停售，距今晚 ${cfg.drawTimeStr} 开奖约 ${formatDurationMinutes(drawMinutes - nowMinutes)}`;
    } else {
      todayStatus = "closed";
      statusBadge = "开奖更新中";
      countdownText = `已过 ${cfg.drawTimeStr} 开奖时间，稍后点击刷新或等待自动同步`;
    }
  } else {
    const tomorrow = addDaysBeijing(today.dateStr, 1);
    const tomorrowGame = gameForWeekday(tomorrow.weekday);
    if (tomorrowGame) {
      const tCfg = GAME_CONFIG[tomorrowGame];
      countdownText = `周五休市调整，明天（周${tomorrow.weekdayCn}）${tCfg.drawTimeStr} 开${tCfg.shortName}`;
    } else {
      countdownText = "今日休市，可提前看看走势、收藏心仪号码";
    }
  }

  const nextDraws = {
    ssq: findNextDrawForGame("ssq", today, hasTodayDraw.ssq),
    dlt: findNextDrawForGame("dlt", today, hasTodayDraw.dlt),
  };

  const weeklyStrip = WEEK_ORDER.map((wd) => {
    const g = gameForWeekday(wd);
    return {
      weekday: wd,
      weekdayLabel: `周${WEEKDAY_CN[wd]}`,
      gameId: g,
      gameLabel: g ? GAME_CONFIG[g].shortName : "休市",
      drawTimeStr: g ? GAME_CONFIG[g].drawTimeStr : "",
      isToday: wd === today.weekday,
    };
  });

  return {
    today,
    todayGame,
    todayStatus,
    statusBadge,
    countdownText,
    nextDraws,
    weeklyStrip,
  };
}

function assignTemps(items) {
  const ranked = [...items].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.currentOmission !== b.currentOmission) return a.currentOmission - b.currentOmission;
    return a.num - b.num;
  });
  const total = ranked.length;
  const hotCut = Math.max(1, Math.round(total * 0.3));
  const coldCut = Math.max(1, Math.round(total * 0.3));
  const tempMap = new Map();
  ranked.forEach((item, idx) => {
    if (idx < hotCut) tempMap.set(item.num, "hot");
    else if (idx >= total - coldCut) tempMap.set(item.num, "cold");
    else tempMap.set(item.num, "warm");
  });
  return items.map((item) => ({
    ...item,
    temp: tempMap.get(item.num) || "warm",
  }));
}

function computePoolStats(allDraws, windowDraws, maxNum, fieldName) {
  const totalWindow = windowDraws.length;
  const raw = [];
  for (let num = 1; num <= maxNum; num++) {
    let count = 0;
    let maxOmission = 0;
    let runningGap = 0;
    const gaps = [];

    // Calculate max omission chronologically within windowDraws (oldest -> newest)
    for (let i = totalWindow - 1; i >= 0; i--) {
      const hit = windowDraws[i][fieldName].includes(num);
      if (hit) {
        count++;
        gaps.push(runningGap);
        if (runningGap > maxOmission) maxOmission = runningGap;
        runningGap = 0;
      } else {
        runningGap++;
      }
    }
    if (runningGap > maxOmission) maxOmission = runningGap;

    // True current omission across all loaded draws (newest -> oldest)
    let currentOmission = allDraws.length;
    for (let i = 0; i < allDraws.length; i++) {
      if (allDraws[i][fieldName].includes(num)) {
        currentOmission = i;
        break;
      }
    }

    const avgOmission = count > 0 ? Number(((totalWindow - count) / count).toFixed(1)) : totalWindow;
    const rate = totalWindow > 0 ? Number(((count / totalWindow) * 100).toFixed(1)) : 0;

    raw.push({
      num,
      count,
      rate,
      currentOmission,
      maxOmission,
      avgOmission,
    });
  }
  return assignTemps(raw);
}

function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = (sortedArr.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedArr[lo];
  return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
}

export function getZoneIndex(gameId, num) {
  const zones = GAME_CONFIG[gameId].zones;
  for (let i = 0; i < zones.length; i++) {
    if (num >= zones[i][0] && num <= zones[i][1]) return i;
  }
  return zones.length - 1;
}

export function computeGameStats(gameId, allDraws = [], windowSize = 50) {
  const cfg = GAME_CONFIG[gameId];
  const actualWindow = Math.min(Math.max(1, windowSize), allDraws.length);
  const windowDraws = allDraws.slice(0, actualWindow);

  const front = computePoolStats(allDraws, windowDraws, cfg.frontMax, "front");
  const back = computePoolStats(allDraws, windowDraws, cfg.backMax, "back");

  const sums = [];
  const oddEvenDist = {};
  const bigSmallDist = {};
  const zoneTotals = [0, 0, 0];
  let consecutiveCount = 0;

  for (const d of windowDraws) {
    const f = d.front;
    const sum = f.reduce((acc, n) => acc + n, 0);
    sums.push(sum);

    const odd = f.filter((n) => n % 2 === 1).length;
    const even = f.length - odd;
    const oeKey = `${odd}:${even}`;
    oddEvenDist[oeKey] = (oddEvenDist[oeKey] || 0) + 1;

    const big = f.filter((n) => n >= cfg.frontBigStart).length;
    const small = f.length - big;
    const bsKey = `${big}:${small}`;
    bigSmallDist[bsKey] = (bigSmallDist[bsKey] || 0) + 1;

    for (const n of f) {
      zoneTotals[getZoneIndex(gameId, n)]++;
    }

    let hasConsec = false;
    for (let i = 1; i < f.length; i++) {
      if (f[i] - f[i - 1] === 1) {
        hasConsec = true;
        break;
      }
    }
    if (hasConsec) consecutiveCount++;
  }

  const sortedSums = [...sums].sort((a, b) => a - b);
  const avgSum = sums.length
    ? Number((sums.reduce((a, b) => a + b, 0) / sums.length).toFixed(1))
    : 0;
  const minSum = sortedSums[0] ?? 0;
  const maxSum = sortedSums[sortedSums.length - 1] ?? 0;
  const sumBand = {
    p15: Math.round(percentile(sortedSums, 0.15)),
    p20: Math.round(percentile(sortedSums, 0.2)),
    p80: Math.round(percentile(sortedSums, 0.8)),
    p85: Math.round(percentile(sortedSums, 0.85)),
  };

  const recent20NewestFirst = allDraws.slice(0, 20);
  const recent20Chrono = [...recent20NewestFirst].reverse();

  const sumSeries = recent20Chrono.map((d) => ({
    issue: d.issue,
    date: d.date,
    sum: d.front.reduce((acc, n) => acc + n, 0),
  }));

  const backRecent = recent20Chrono.map((d) => ({
    issue: d.issue,
    date: d.date,
    back: d.back,
  }));

  const hottestFront = [...front].sort((a, b) => b.count - a.count || a.currentOmission - b.currentOmission)[0] || null;
  const coldestFront = [...front].sort((a, b) => b.currentOmission - a.currentOmission || a.count - b.count)[0] || null;
  const hottestBack = [...back].sort((a, b) => b.count - a.count || a.currentOmission - b.currentOmission)[0] || null;
  const coldestBack = [...back].sort((a, b) => b.currentOmission - a.currentOmission || a.count - b.count)[0] || null;

  const zoneDist = {};
  const totalFrontBalls = actualWindow * cfg.frontPick;
  cfg.zoneLabels.forEach((label, idx) => {
    zoneDist[label] = {
      count: zoneTotals[idx],
      pct: totalFrontBalls > 0 ? Number(((zoneTotals[idx] / totalFrontBalls) * 100).toFixed(1)) : 0,
    };
  });

  return {
    gameId,
    windowSize: actualWindow,
    totalLoaded: allDraws.length,
    front,
    back,
    frontByNum: new Map(front.map((x) => [x.num, x])),
    backByNum: new Map(back.map((x) => [x.num, x])),
    sumSeries,
    avgSum,
    minSum,
    maxSum,
    sumBand,
    oddEvenDist,
    bigSmallDist,
    zoneDist,
    consecutiveCount,
    consecutiveRate: actualWindow > 0 ? Number(((consecutiveCount / actualWindow) * 100).toFixed(1)) : 0,
    backRecent,
    recentMatrix: recent20NewestFirst,
    highlights: {
      hottestFront,
      coldestFront,
      hottestBack,
      coldestBack,
    },
  };
}

export function analyzeCombination(gameId, front, back, stats, allDraws = []) {
  const cfg = GAME_CONFIG[gameId];
  const sortedFront = [...front].sort((a, b) => a - b);
  const sortedBack = [...back].sort((a, b) => a - b);

  const sum = sortedFront.reduce((acc, n) => acc + n, 0);
  const oddCount = sortedFront.filter((n) => n % 2 === 1).length;
  const evenCount = sortedFront.length - oddCount;
  const bigCount = sortedFront.filter((n) => n >= cfg.frontBigStart).length;
  const smallCount = sortedFront.length - bigCount;

  const zoneCounts = [0, 0, 0];
  let hotCount = 0;
  let warmCount = 0;
  let coldCount = 0;
  for (const n of sortedFront) {
    zoneCounts[getZoneIndex(gameId, n)]++;
    const temp = stats?.frontByNum?.get(n)?.temp || "warm";
    if (temp === "hot") hotCount++;
    else if (temp === "cold") coldCount++;
    else warmCount++;
  }

  let hasConsecutive = false;
  for (let i = 1; i < sortedFront.length; i++) {
    if (sortedFront[i] - sortedFront[i - 1] === 1) {
      hasConsecutive = true;
      break;
    }
  }

  const span = sortedFront.length ? sortedFront[sortedFront.length - 1] - sortedFront[0] : 0;
  const key = `${sortedFront.join(",")}|${sortedBack.join(",")}`;
  const seenExactInHistory = allDraws.some(
    (d) => `${d.front.join(",")}|${d.back.join(",")}` === key
  );

  return {
    sum,
    oddCount,
    evenCount,
    bigCount,
    smallCount,
    zoneCounts,
    hotCount,
    warmCount,
    coldCount,
    hasConsecutive,
    span,
    seenExactInHistory,
  };
}
