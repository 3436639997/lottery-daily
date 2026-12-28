import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GAME_CONFIG,
  computeGameStats,
  getDailySchedule,
} from "../js/stats.js";
import {
  STRATEGIES,
  generatePicks,
  matchTicketAgainstDraw,
} from "../js/predictor.js";
import {
  mergeDraws,
  normalizeHuiniaoItem,
  normalizeSinaItem,
} from "../scripts/lib/fetcher.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

async function loadData(name) {
  const raw = await readFile(path.join(ROOT, "data", `${name}.json`), "utf8");
  return JSON.parse(raw);
}

test("data/ssq.json and data/dlt.json have >= 100 valid normalized draws", async () => {
  for (const gameId of ["ssq", "dlt"]) {
    const cfg = GAME_CONFIG[gameId];
    const draws = await loadData(gameId);
    assert.ok(Array.isArray(draws), `${gameId} should be an array`);
    assert.ok(draws.length >= 100, `${gameId} should have >= 100 draws, got ${draws.length}`);

    for (const d of draws) {
      assert.match(d.issue, /^\d+$/);
      assert.match(d.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(d.front.length, cfg.frontPick);
      assert.equal(d.back.length, cfg.backPick);

      for (let i = 0; i < d.front.length; i++) {
        assert.ok(d.front[i] >= 1 && d.front[i] <= cfg.frontMax);
        if (i > 0) assert.ok(d.front[i] > d.front[i - 1], "front must be strictly ascending");
      }
      for (let i = 0; i < d.back.length; i++) {
        assert.ok(d.back[i] >= 1 && d.back[i] <= cfg.backMax);
        if (i > 0) assert.ok(d.back[i] > d.back[i - 1], "back must be strictly ascending");
      }
    }

    // Ensure sorted descending by date
    for (let i = 1; i < draws.length; i++) {
      assert.ok(draws[i - 1].date >= draws[i].date, `${gameId} must be sorted newest first`);
    }
  }
});

test("getDailySchedule accurately classifies weekdays and draw states in Beijing time", () => {
  const ssqDrawn = [{ issue: "2026150", date: "2026-12-29" }];
  const dltDrawn = [{ issue: "26149", date: "2026-12-28" }];

  // Monday 2026-12-28 16:00 CST -> DLT open
  const monOpen = getDailySchedule([], [], new Date("2026-12-28T08:00:00Z"));
  assert.equal(monOpen.todayGame, "dlt");
  assert.equal(monOpen.todayStatus, "open");
  assert.match(monOpen.countdownText, /21:00/);

  // Monday 2026-12-28 22:00 CST with draw synced -> drawn
  const monDrawn = getDailySchedule([], dltDrawn, new Date("2026-12-28T14:00:00Z"));
  assert.equal(monDrawn.todayGame, "dlt");
  assert.equal(monDrawn.todayStatus, "drawn");

  // Tuesday 2026-12-29 19:00 CST -> SSQ open
  const tueOpen = getDailySchedule([], [], new Date("2026-12-29T11:00:00Z"));
  assert.equal(tueOpen.todayGame, "ssq");
  assert.equal(tueOpen.todayStatus, "open");
  assert.match(tueOpen.countdownText, /20:00/);

  // Tuesday 2026-12-29 21:40 CST with draw synced -> drawn
  const tueDrawn = getDailySchedule(ssqDrawn, [], new Date("2026-12-29T13:40:00Z"));
  assert.equal(tueDrawn.todayGame, "ssq");
  assert.equal(tueDrawn.todayStatus, "drawn");

  // Friday 2026-12-25 12:00 CST -> rest
  const friRest = getDailySchedule([], [], new Date("2026-12-25T04:00:00Z"));
  assert.equal(friRest.todayGame, null);
  assert.equal(friRest.todayStatus, "rest");

  // Sunday 2026-12-27 15:00 CST -> SSQ open
  const sunOpen = getDailySchedule([], [], new Date("2026-12-27T07:00:00Z"));
  assert.equal(sunOpen.todayGame, "ssq");
  assert.equal(sunOpen.todayStatus, "open");

  assert.equal(monOpen.weeklyStrip.length, 7);
});

test("computeGameStats calculates valid counts, true omissions, temps, and distributions", async () => {
  for (const gameId of ["ssq", "dlt"]) {
    const cfg = GAME_CONFIG[gameId];
    const draws = await loadData(gameId);
    const stats = computeGameStats(gameId, draws, 50);

    assert.equal(stats.windowSize, 50);
    assert.equal(stats.front.length, cfg.frontMax);
    assert.equal(stats.back.length, cfg.backMax);

    const totalFrontCounts = stats.front.reduce((acc, x) => acc + x.count, 0);
    assert.equal(totalFrontCounts, 50 * cfg.frontPick);

    const totalBackCounts = stats.back.reduce((acc, x) => acc + x.count, 0);
    assert.equal(totalBackCounts, 50 * cfg.backPick);

    // Every number present in draws[0] must have currentOmission === 0
    for (const n of draws[0].front) {
      assert.equal(stats.frontByNum.get(n).currentOmission, 0);
    }
    for (const n of draws[0].back) {
      assert.equal(stats.backByNum.get(n).currentOmission, 0);
    }

    // All three temp buckets exist
    const temps = new Set(stats.front.map((x) => x.temp));
    assert.ok(temps.has("hot") && temps.has("warm") && temps.has("cold"));

    assert.ok(stats.sumBand.p20 <= stats.avgSum + 10);
    assert.ok(stats.sumBand.p80 >= stats.sumBand.p20);
    assert.equal(stats.sumSeries.length, 20);
    assert.equal(stats.backRecent.length, 20);
  }
});

test("all 6 prediction strategies obey ranges, uniqueness, locks, and lucky determinism", async () => {
  const ssq = await loadData("ssq");
  const dlt = await loadData("dlt");
  const fixedNow = new Date("2026-12-28T09:00:00Z");

  for (const [gameId, draws] of [
    ["ssq", ssq],
    ["dlt", dlt],
  ]) {
    const cfg = GAME_CONFIG[gameId];
    const lockedFront = [3, 12];
    const lockedBack = [5];

    for (const s of STRATEGIES) {
      const tickets = generatePicks({
        gameId,
        strategy: s.id,
        allDraws: draws,
        windowSize: 50,
        count: 5,
        lockedFront,
        lockedBack,
        seedText: "520",
        nonce: 0,
        now: fixedNow,
      });

      assert.equal(tickets.length, 5, `${gameId}/${s.id} should return 5 tickets`);
      for (const t of tickets) {
        assert.equal(t.front.length, cfg.frontPick);
        assert.equal(t.back.length, cfg.backPick);
        assert.equal(new Set(t.front).size, cfg.frontPick);
        assert.equal(new Set(t.back).size, cfg.backPick);
        for (let i = 1; i < t.front.length; i++) assert.ok(t.front[i] > t.front[i - 1]);
        for (let i = 1; i < t.back.length; i++) assert.ok(t.back[i] > t.back[i - 1]);
        for (const lf of lockedFront) assert.ok(t.front.includes(lf), `locked front ${lf} missing`);
        for (const lb of lockedBack) assert.ok(t.back.includes(lb), `locked back ${lb} missing`);
        assert.ok(t.analysis.sum > 0);
        assert.ok(t.reason.length > 0);
      }
    }

    // Lucky determinism check
    const runA = generatePicks({
      gameId,
      strategy: "lucky",
      allDraws: draws,
      count: 3,
      seedText: "奶茶好运",
      nonce: 2,
      now: fixedNow,
    });
    const runB = generatePicks({
      gameId,
      strategy: "lucky",
      allDraws: draws,
      count: 3,
      seedText: "奶茶好运",
      nonce: 2,
      now: fixedNow,
    });
    assert.deepEqual(
      runA.map((t) => ({ front: t.front, back: t.back })),
      runB.map((t) => ({ front: t.front, back: t.back }))
    );
  }
});

test("matchTicketAgainstDraw reports exact hits and prizes", () => {
  const ssqDraw = { issue: "2026149", front: [2, 6, 17, 19, 24, 27], back: [12] };
  const ssqHit = matchTicketAgainstDraw("ssq", { front: [2, 6, 17, 19, 24, 27], back: [12] }, ssqDraw);
  assert.equal(ssqHit.frontHitCount, 6);
  assert.equal(ssqHit.backHitCount, 1);
  assert.equal(ssqHit.isWin, true);
  assert.equal(ssqHit.prizeLabel, "一等奖");

  const ssqBlueOnly = matchTicketAgainstDraw("ssq", { front: [1, 3, 5, 7, 9, 11], back: [12] }, ssqDraw);
  assert.equal(ssqBlueOnly.prizeLabel, "六等奖(5元)");

  const dltDraw = { issue: "26148", front: [4, 10, 23, 28, 33], back: [4, 9] };
  const dltHit = matchTicketAgainstDraw("dlt", { front: [1, 2, 3, 5, 6], back: [4, 9] }, dltDraw);
  assert.equal(dltHit.backHitCount, 2);
  assert.equal(dltHit.isWin, true);
  assert.equal(dltHit.prizeLabel, "七等奖(5元)");
});

test("fetcher normalizers handle Sina and Huiniao payloads and mergeDraws is non-destructive", () => {
  const sinaSsq = normalizeSinaItem("ssq", {
    issueNo: "2026149",
    openTime: "2026-12-27 21:15:00",
    redResults: ["27", "02", "19", "06", "24", "17"],
    blueResults: ["12"],
    saleMoney: "415619752",
    poolMoney: "1380099608",
    prize1Detail: "共10注，北京2注",
    prizeList: [
      { prizeDesc: "一等奖", prizeCount: "10", prizeMoney: "7543526" },
      { prizeDesc: "二等奖", prizeCount: "123", prizeMoney: "258488" },
    ],
  });
  assert.deepEqual(sinaSsq.front, [2, 6, 17, 19, 24, 27]);
  assert.deepEqual(sinaSsq.back, [12]);
  assert.equal(sinaSsq.pool, 1380099608);
  assert.equal(sinaSsq.firstPrizeCount, 10);
  assert.equal(sinaSsq.regionNote, "共10注，北京2注");

  const sinaDlt = normalizeSinaItem("dlt", {
    issueNo: "26148",
    openTime: "2026-12-26 21:25:00",
    redResults: ["33", "04", "28", "10", "23"],
    blueResults: ["09", "04"],
    saleMoney: "312511233",
    poolMoney: "721956904.53",
    prizeList: [
      { prizeDesc: "一等奖", prizeCount: "13", prizeMoney: "5617977" },
      { prizeDesc: "追加一等奖", prizeCount: "6", prizeMoney: "4494382" },
    ],
  });
  assert.deepEqual(sinaDlt.front, [4, 10, 23, 28, 33]);
  assert.deepEqual(sinaDlt.back, [4, 9]);
  assert.equal(sinaDlt.firstPrizeExtraCount, 6);
  assert.equal(sinaDlt.firstPrizeExtraMoney, 4494382);

  const huiniaoSsq = normalizeHuiniaoItem("ssq", {
    code: "2026149",
    day: "2026-12-27",
    one: "02",
    two: "06",
    three: "17",
    four: "19",
    five: "24",
    six: "27",
    seven: "12",
  });
  assert.deepEqual(huiniaoSsq.front, [2, 6, 17, 19, 24, 27]);
  assert.deepEqual(huiniaoSsq.back, [12]);

  const huiniaoDlt = normalizeHuiniaoItem("dlt", {
    code: "26148",
    day: "2026-12-26",
    one: "04",
    two: "10",
    three: "23",
    four: "28",
    five: "33",
    six: "04",
    seven: "09",
  });
  assert.deepEqual(huiniaoDlt.front, [4, 10, 23, 28, 33]);
  assert.deepEqual(huiniaoDlt.back, [4, 9]);

  // mergeDraws must keep rich existing pool/sales/prizes when fresh only has numbers
  const merged = mergeDraws([huiniaoSsq], [sinaSsq], 200);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].pool, 1380099608);
  assert.equal(merged[0].sales, 415619752);
  assert.equal(merged[0].prizes.length, 2);
  assert.equal(merged[0].regionNote, "共10注，北京2注");
});
