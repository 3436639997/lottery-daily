import {
  GAME_CONFIG,
  computeGameStats,
  formatMoneyYi,
  formatPrizeExact,
  getDailySchedule,
  pad2,
} from "./stats.js";
import {
  STRATEGIES,
  formatTicketPlainText,
  generatePicks,
  matchTicketAgainstDraw,
} from "./predictor.js";
import {
  renderBackTrendChart,
  renderDistributionBars,
  renderFrequencyBarChart,
  renderSumTrendChart,
  renderTrendMatrix,
} from "./charts.js";

const STORAGE_SAVED_KEY = "lottery_daily_saved_picks_v1";
const LUCKY_PRESETS = ["520", "暴富", "奶茶好运", "开心每一天", "1314"];

const state = {
  activeTab: "overview",
  data: {
    ssq: [],
    dlt: [],
    meta: null,
  },
  isRefreshing: false,

  // Home quick pick preview
  quickGame: "ssq",
  quickTicket: null,
  quickAnimate: false,

  // Predictor state
  predictGame: "ssq",
  strategy: "balanced",
  predictWindow: 50,
  pickCount: 5,
  seedText: "",
  luckyNonce: 0,
  lockedFront: [],
  lockedBack: [],
  lockExpanded: false,
  generatedTickets: [],
  shouldAnimateTickets: false,
  savedPicks: loadSavedPicks(),

  // Stats state
  statsGame: "ssq",
  statsWindow: 50,
  statsPool: "front",
  statsSort: "num", // 'num' | 'count' | 'omission'
  selectedBarInfo: "",
  showMatrix: true,

  // History state
  historyGame: "ssq",
  historyQuery: "",
  historyLimit: 20,
  expandedIssues: new Set(),
};

let toastTimer = null;

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
}

async function copyText(text, successMsg = "已复制到剪贴板") {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast(successMsg);
  } catch {
    showToast("复制失败，请手动长按复制");
  }
}

function loadSavedPicks() {
  try {
    const raw = localStorage.getItem(STORAGE_SAVED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedPicks() {
  try {
    localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(state.savedPicks.slice(0, 60)));
  } catch {
    // Ignore storage quota errors
  }
}

function renderBalls(gameId, front = [], back = [], options = {}) {
  const { size = "", animate = false, lockedFront = [], lockedBack = [], hitFront = [], hitBack = [] } = options;
  const lf = new Set(lockedFront);
  const lb = new Set(lockedBack);
  const hf = new Set(hitFront);
  const hb = new Set(hitBack);
  const sizeCls = size ? ` ${size}` : "";

  const frontHtml = front
    .map((n, i) => {
      const cls = [
        "ball",
        "front",
        gameId,
        sizeCls.trim(),
        lf.has(n) ? "locked" : "",
        hf.has(n) ? "hit" : "",
        animate ? "animate-pop" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const delay = animate ? ` style="animation-delay:${i * 45}ms"` : "";
      return `<span class="${cls}"${delay}>${pad2(n)}</span>`;
    })
    .join("");

  const backHtml = back
    .map((n, i) => {
      const cls = [
        "ball",
        "back",
        gameId,
        sizeCls.trim(),
        lb.has(n) ? "locked" : "",
        hb.has(n) ? "hit" : "",
        animate ? "animate-pop" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const delay = animate ? ` style="animation-delay:${(front.length + i) * 45}ms"` : "";
      return `<span class="${cls}"${delay}>${pad2(n)}</span>`;
    })
    .join("");

  return `<div class="ball-row">${frontHtml}<span class="ball-sep">+</span>${backHtml}</div>`;
}

function updateFreshnessHeader() {
  const el = document.getElementById("freshnessText");
  const footerEl = document.getElementById("footerMeta");
  const meta = state.data.meta;
  if (!meta) return;
  const label = meta.beijingUpdatedAt ? meta.beijingUpdatedAt.slice(5, 16) : "";
  if (el) el.textContent = label ? `更新于 ${label}` : "数据已就绪";
  if (footerEl) {
    footerEl.textContent = `官方数据来源：中国福利彩票 · 中国体育彩票 ｜ 最近同步：${meta.beijingUpdatedAt || "—"} (北京时间) ｜ 仅供娱乐参考，请理性购彩`;
  }
}

async function fetchStaticData(bustCache = false) {
  const suffix = bustCache ? `?t=${Date.now()}` : "";
  const [ssqRes, dltRes, metaRes] = await Promise.all([
    fetch(`./data/ssq.json${suffix}`, { cache: bustCache ? "no-store" : "default" }),
    fetch(`./data/dlt.json${suffix}`, { cache: bustCache ? "no-store" : "default" }),
    fetch(`./data/meta.json${suffix}`, { cache: bustCache ? "no-store" : "default" }).catch(() => null),
  ]);
  if (!ssqRes.ok || !dltRes.ok) {
    throw new Error("无法加载本地数据文件");
  }
  const ssq = await ssqRes.json();
  const dlt = await dltRes.json();
  const meta = metaRes && metaRes.ok ? await metaRes.json() : null;
  state.data = { ssq, dlt, meta };
}

async function refreshData() {
  if (state.isRefreshing) return;
  state.isRefreshing = true;
  const btn = document.getElementById("refreshBtn");
  btn?.classList.add("loading");

  let usedLiveApi = false;
  const isGithubPages = location.hostname.endsWith("github.io");
  const isFileProtocol = location.protocol === "file:";

  try {
    if (!isGithubPages && !isFileProtocol) {
      try {
        const res = await fetch(`/api/lottery?t=${Date.now()}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        });
        if (res.ok) {
          const payload = await res.json();
          if (Array.isArray(payload?.ssq) && payload.ssq.length && Array.isArray(payload?.dlt) && payload.dlt.length) {
            state.data = {
              ssq: payload.ssq,
              dlt: payload.dlt,
              meta: payload.meta || {
                updatedAt: payload.updatedAt,
                beijingUpdatedAt: payload.beijingUpdatedAt,
                sources: { ssq: "live", dlt: "live" },
              },
            };
            usedLiveApi = true;
          }
        }
      } catch {
        // Fallback to static JSON below
      }
    }

    if (!usedLiveApi) {
      await fetchStaticData(true);
    }

    updateFreshnessHeader();
    renderAll();

    const ssqLatest = state.data.ssq[0]?.issue || "";
    const dltLatest = state.data.dlt[0]?.issue || "";
    showToast(
      usedLiveApi
        ? `已实时同步官方数据（双色球 #${ssqLatest} / 大乐透 #${dltLatest}）`
        : `已重新加载最新存档（双色球 #${ssqLatest} / 大乐透 #${dltLatest}）`
    );
  } catch (err) {
    showToast(`刷新失败：${err.message || "网络异常"}`);
  } finally {
    state.isRefreshing = false;
    btn?.classList.remove("loading");
  }
}

function setActiveTab(tab) {
  if (!["overview", "predict", "stats", "history"].includes(tab)) return;
  state.activeTab = tab;

  document.querySelectorAll(".view-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tab}`);
  });
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });

  if (tab === "overview") renderOverview();
  if (tab === "predict") {
    if (!state.generatedTickets.length && state.data[state.predictGame].length) {
      rollPredictions(false);
    }
    renderPredictor();
  }
  if (tab === "stats") renderStats();
  if (tab === "history") renderHistory();

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function rollQuickPick(animate = true) {
  const draws = state.data[state.quickGame];
  if (!draws.length) return;
  const [ticket] = generatePicks({
    gameId: state.quickGame,
    strategy: "balanced",
    allDraws: draws,
    windowSize: 50,
    count: 1,
  });
  state.quickTicket = ticket;
  state.quickAnimate = animate;
  renderOverview();
}

function rollPredictions(animate = true) {
  const draws = state.data[state.predictGame];
  if (!draws.length) return;
  if (state.strategy === "lucky") {
    state.luckyNonce += animate ? 1 : 0;
  }
  state.generatedTickets = generatePicks({
    gameId: state.predictGame,
    strategy: state.strategy,
    allDraws: draws,
    windowSize: state.predictWindow,
    count: state.pickCount,
    lockedFront: state.lockedFront,
    lockedBack: state.lockedBack,
    seedText: state.seedText,
    nonce: state.luckyNonce,
  });
  state.shouldAnimateTickets = animate;
  renderPredictor();
  state.shouldAnimateTickets = false;
}

function saveTicket(ticket) {
  const key = `${ticket.gameId}:${ticket.front.join(",")}|${ticket.back.join(",")}`;
  const exists = state.savedPicks.some(
    (s) => `${s.gameId}:${s.front.join(",")}|${s.back.join(",")}` === key
  );
  if (exists) {
    showToast("这组号码已经在待买小纸条里啦");
    return;
  }
  const stratName = STRATEGIES.find((s) => s.id === ticket.strategy)?.name || "趣味选号";
  state.savedPicks.unshift({
    id: `saved-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
    gameId: ticket.gameId,
    front: [...ticket.front],
    back: [...ticket.back],
    strategyName: stratName,
    savedAt: new Date().toISOString(),
    referenceIssue: state.data[ticket.gameId][0]?.issue || "",
  });
  persistSavedPicks();
  showToast("已存进待买小纸条");
  if (state.activeTab === "predict") renderPredictor();
}

function renderDrawCard(gameId, draw, nextInfo) {
  const cfg = GAME_CONFIG[gameId];
  if (!draw) {
    return `<div class="card draw-card ${gameId}"><div class="empty-state">暂无${cfg.name}数据</div></div>`;
  }
  const firstPrizeLabel =
    draw.firstPrizeCount > 0
      ? `${draw.firstPrizeCount} 注`
      : "0 注";
  const firstPrizeSub =
    draw.firstPrizeMoney > 0
      ? `单注 ${formatMoneyYi(draw.firstPrizeMoney)}`
      : "奖池滚存";

  return `
    <article class="card draw-card ${gameId}">
      <div>
        <div class="draw-card-head">
          <div>
            <div class="game-badge">
              <span class="game-dot ${gameId}"></span>
              <span>${cfg.name}</span>
            </div>
            <div class="issue-meta tabular">
              第 <strong>${escapeHtml(draw.issue)}</strong> 期 · ${escapeHtml(draw.date)}（周${escapeHtml(draw.week)}）
            </div>
          </div>
          <span class="org-tag">${cfg.org}</span>
        </div>

        ${renderBalls(gameId, draw.front, draw.back, { size: "lg" })}

        <div class="draw-stats-row">
          <div class="draw-stat">
            <div class="label">奖池滚存</div>
            <div class="value tabular">${formatMoneyYi(draw.pool)}</div>
            <div class="sub">${nextInfo ? `${nextInfo.label}${nextInfo.drawTimeStr}开` : cfg.drawDayLabel}</div>
          </div>
          <div class="draw-stat">
            <div class="label">本期销量</div>
            <div class="value tabular">${formatMoneyYi(draw.sales)}</div>
            <div class="sub">${cfg.drawDayLabel.replace("每周", "每")}</div>
          </div>
          <div class="draw-stat">
            <div class="label">一等奖</div>
            <div class="value tabular">${firstPrizeLabel}</div>
            <div class="sub tabular">${firstPrizeSub}</div>
          </div>
        </div>
      </div>

      <div class="draw-card-actions">
        <button type="button" class="btn btn-primary ${gameId === "dlt" ? "dlt-theme" : ""}" style="flex:1" data-jump-predict="${gameId}">
          去给${cfg.shortName}选几注
        </button>
        <button type="button" class="btn btn-secondary" data-jump-stats="${gameId}">
          看走势
        </button>
      </div>
    </article>
  `;
}

function renderOverview() {
  const container = document.getElementById("overviewContent");
  if (!container) return;

  const ssqDraws = state.data.ssq;
  const dltDraws = state.data.dlt;
  const schedule = getDailySchedule(ssqDraws, dltDraws);

  const headline = schedule.todayGame
    ? `今天是周${schedule.today.weekdayCn} · 轮到 ${GAME_CONFIG[schedule.todayGame].name} 开奖`
    : `今天是周${schedule.today.weekdayCn} · 双彩休市日`;

  const weekCells = schedule.weeklyStrip
    .map(
      (cell) => `
      <div class="week-cell ${cell.gameId || "rest"} ${cell.isToday ? "today" : ""}">
        <div class="wk-day">${cell.weekdayLabel}${cell.isToday ? "·今" : ""}</div>
        <div class="wk-game">${cell.gameLabel}</div>
        <div class="wk-time tabular">${cell.drawTimeStr || "休息"}</div>
      </div>
    `
    )
    .join("");

  if (!state.quickTicket && state.data[state.quickGame].length) {
    const [t] = generatePicks({
      gameId: state.quickGame,
      strategy: "balanced",
      allDraws: state.data[state.quickGame],
      windowSize: 50,
      count: 1,
    });
    state.quickTicket = t;
    state.quickAnimate = false;
  }

  const qt = state.quickTicket;

  container.innerHTML = `
    <section class="schedule-banner" aria-label="每日开奖日历">
      <div class="schedule-top">
        <div>
          <div class="today-date-label tabular">
            <span>北京时间 ${schedule.today.dateStr}</span>
            <span class="status-pill ${schedule.todayStatus}">${schedule.statusBadge}</span>
          </div>
          <h2 class="schedule-headline">${headline}</h2>
          <p class="schedule-countdown tabular">${escapeHtml(schedule.countdownText)}</p>
        </div>
        <div class="schedule-next-pills">
          ${
            schedule.nextDraws.ssq
              ? `<div class="next-pill ssq tabular"><strong>下期双色球</strong>${schedule.nextDraws.ssq.label} ${schedule.nextDraws.ssq.drawTimeStr}（${schedule.nextDraws.ssq.cutoffTimeStr}停售）</div>`
              : ""
          }
          ${
            schedule.nextDraws.dlt
              ? `<div class="next-pill dlt tabular"><strong>下期大乐透</strong>${schedule.nextDraws.dlt.label} ${schedule.nextDraws.dlt.drawTimeStr}（${schedule.nextDraws.dlt.cutoffTimeStr}停售）</div>`
              : ""
          }
        </div>
      </div>
      <div class="week-strip">${weekCells}</div>
    </section>

    <section class="dual-grid" aria-label="最新开奖结果">
      ${renderDrawCard("ssq", ssqDraws[0], schedule.nextDraws.ssq)}
      ${renderDrawCard("dlt", dltDraws[0], schedule.nextDraws.dlt)}
    </section>

    <section class="card quick-pick-card" aria-label="今日快捷手气一注">
      <div class="card-header" style="margin-bottom:0">
        <div>
          <h3 class="card-title">今日手气 · 随便摇一注</h3>
          <p class="card-desc">默认按近 50 期冷热均衡生成，想体验更多玩法或锁胆码请点「趣味选号」</p>
        </div>
        <div class="segmented">
          <button type="button" class="seg-btn ${state.quickGame === "ssq" ? "active ssq" : ""}" data-quick-game="ssq">双色球</button>
          <button type="button" class="seg-btn ${state.quickGame === "dlt" ? "active dlt" : ""}" data-quick-game="dlt">大乐透</button>
        </div>
      </div>
      ${
        qt
          ? `
        <div class="quick-pick-body">
          <div>
            ${renderBalls(state.quickGame, qt.front, qt.back, { animate: state.quickAnimate })}
            <div class="quick-pick-meta">
              ${escapeHtml(qt.reason)} · 和值 <strong class="tabular">${qt.analysis.sum}</strong> · 奇偶 <strong class="tabular">${qt.analysis.oddCount}:${qt.analysis.evenCount}</strong>
            </div>
          </div>
          <div class="roll-actions">
            <button type="button" class="btn btn-primary ${state.quickGame === "dlt" ? "dlt-theme" : ""}" id="quickRollBtn">再摇一注</button>
            <button type="button" class="btn btn-secondary" id="quickSaveBtn">存小纸条</button>
            <button type="button" class="btn btn-ghost" id="quickCopyBtn">复制</button>
          </div>
        </div>
      `
          : `<div class="empty-state">加载数据后即可摇号</div>`
      }
    </section>

    <div class="disclaimer">
      <span>💡</span>
      <span>温馨提示：双色球每周二、四、日开奖，大乐透每周一、三、六开奖。彩票每次开奖均为独立随机事件，本站统计与选号仅供娱乐参考，请量力而行、理性购彩。</span>
    </div>
  `;

  state.quickAnimate = false;

  container.querySelectorAll("[data-jump-predict]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.predictGame = btn.dataset.jumpPredict;
      state.lockedFront = [];
      state.lockedBack = [];
      state.generatedTickets = [];
      setActiveTab("predict");
    });
  });

  container.querySelectorAll("[data-jump-stats]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.statsGame = btn.dataset.jumpStats;
      state.selectedBarInfo = "";
      setActiveTab("stats");
    });
  });

  container.querySelectorAll("[data-quick-game]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.quickGame = btn.dataset.quickGame;
      rollQuickPick(true);
    });
  });

  container.querySelector("#quickRollBtn")?.addEventListener("click", () => rollQuickPick(true));
  container.querySelector("#quickSaveBtn")?.addEventListener("click", () => qt && saveTicket(qt));
  container.querySelector("#quickCopyBtn")?.addEventListener("click", () => {
    if (qt) copyText(formatTicketPlainText(qt));
  });
}

function renderPredictor() {
  const container = document.getElementById("predictContent");
  if (!container) return;

  const gameId = state.predictGame;
  const cfg = GAME_CONFIG[gameId];
  const isDlt = gameId === "dlt";
  const currentStrategy = STRATEGIES.find((s) => s.id === state.strategy) || STRATEGIES[0];
  const stats = computeGameStats(gameId, state.data[gameId], state.predictWindow);

  const strategyCardsHtml = STRATEGIES.map(
    (s) => `
    <button type="button" class="strategy-card ${state.strategy === s.id ? "active" : ""} ${isDlt ? "dlt-theme" : ""}" data-strategy="${s.id}">
      <div class="strategy-top">
        <span class="strategy-name">${s.name}</span>
        <span class="strategy-badge">${s.badge}</span>
      </div>
      <div class="strategy-desc">${s.desc}</div>
    </button>
  `
  ).join("");

  const luckyBoxHtml =
    state.strategy === "lucky"
      ? `
      <div class="lucky-box">
        <div style="font-size:13px;font-weight:700;color:#92400e;">输入今日幸运密码（同一天同个词生成固定专属号码）</div>
        <div class="lucky-input-row">
          <input id="seedInput" type="text" class="text-input" placeholder="输入生日、纪念日或今日幸运词，如：520 / 奶茶 / 暴富" value="${escapeHtml(state.seedText)}" maxlength="32" />
          <button type="button" class="btn btn-secondary" id="applySeedBtn">生成专属号</button>
        </div>
        <div class="preset-chips">
          ${LUCKY_PRESETS.map((p) => `<button type="button" class="preset-chip" data-preset="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join("")}
        </div>
      </div>
    `
      : "";

  const frontLockBalls = Array.from({ length: cfg.frontMax }, (_, i) => {
    const n = i + 1;
    const selected = state.lockedFront.includes(n);
    return `<button type="button" class="pick-ball front ${gameId} ${selected ? "selected" : ""}" data-lock-front="${n}">${pad2(n)}</button>`;
  }).join("");

  const backLockBalls = Array.from({ length: cfg.backMax }, (_, i) => {
    const n = i + 1;
    const selected = state.lockedBack.includes(n);
    return `<button type="button" class="pick-ball back ${gameId} ${selected ? "selected" : ""}" data-lock-back="${n}">${pad2(n)}</button>`;
  }).join("");

  const totalLocks = state.lockedFront.length + state.lockedBack.length;

  const lockSectionHtml = `
    <div class="lock-section">
      <button type="button" class="lock-toggle" id="lockToggleBtn" aria-expanded="${state.lockExpanded}">
        <span>🔒 锁定心仪胆码${totalLocks ? `（已锁 ${state.lockedFront.length} ${cfg.frontLabel} + ${state.lockedBack.length} ${cfg.backLabel}）` : "（可选）"}</span>
        <span>${state.lockExpanded ? "收起 ▲" : "展开 ▼"}</span>
      </button>
      ${
        state.lockExpanded
          ? `
        <div class="lock-body">
          <div class="lock-pool-title">
            <span>${cfg.frontLabel}（最多选 ${cfg.frontPick} 个，已选 ${state.lockedFront.length} 个）</span>
            <button type="button" class="btn btn-ghost btn-sm" id="clearLocksBtn">清空锁定</button>
          </div>
          <div class="lock-grid">${frontLockBalls}</div>
          <div class="lock-pool-title">
            <span>${cfg.backLabel}（最多选 ${cfg.backPick} 个，已选 ${state.lockedBack.length} 个）</span>
          </div>
          <div class="lock-grid">${backLockBalls}</div>
        </div>
      `
          : ""
      }
    </div>
  `;

  const ticketsHtml = state.generatedTickets.length
    ? state.generatedTickets
        .map((t, idx) => {
          const a = t.analysis;
          const inBand = a.sum >= stats.sumBand.p20 && a.sum <= stats.sumBand.p80;
          return `
          <div class="ticket-row">
            <div class="ticket-main">
              <div class="ticket-index-row">
                <span class="ticket-no">第 ${idx + 1} 注</span>
                <span class="tag-pill">${escapeHtml(STRATEGIES.find((s) => s.id === t.strategy)?.name || "")}</span>
                ${t.seedLabel ? `<span class="tag-pill warn">密码：${escapeHtml(t.seedLabel)}</span>` : ""}
              </div>
              ${renderBalls(t.gameId, t.front, t.back, {
                animate: state.shouldAnimateTickets,
                lockedFront: t.lockedFront,
                lockedBack: t.lockedBack,
              })}
              <div class="ticket-tags tabular">
                <span class="tag-pill ${inBand ? "good" : ""}">和值 ${a.sum}</span>
                <span class="tag-pill">奇偶 ${a.oddCount}:${a.evenCount}</span>
                <span class="tag-pill">大小 ${a.bigCount}:${a.smallCount}</span>
                <span class="tag-pill">热${a.hotCount} 温${a.warmCount} 冷${a.coldCount}</span>
                <span class="tag-pill ${a.seenExactInHistory ? "warn" : "good"}">${a.seenExactInHistory ? "历史曾出现" : "近200期未重"}</span>
              </div>
              <div class="ticket-reason">${escapeHtml(t.reason)}</div>
            </div>
            <div class="ticket-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-save-idx="${idx}">存小纸条</button>
              <button type="button" class="btn btn-ghost btn-sm" data-copy-idx="${idx}">复制</button>
            </div>
          </div>
        `;
        })
        .join("")
    : `<div class="empty-state">点击上方「摇一组好运号」生成趣味参考号码</div>`;

  const savedHtml = state.savedPicks.length
    ? state.savedPicks
        .map((sp, idx) => {
          const latestDraw = state.data[sp.gameId]?.[0];
          const match = latestDraw ? matchTicketAgainstDraw(sp.gameId, sp, latestDraw) : null;
          const spCfg = GAME_CONFIG[sp.gameId];
          return `
          <div class="ticket-row">
            <div class="ticket-main">
              <div class="saved-meta-row">
                <span class="saved-game-tag ${sp.gameId}">${spCfg.shortName}</span>
                <span class="tag-pill">${escapeHtml(sp.strategyName || "趣味选号")}</span>
                ${
                  match
                    ? `<span class="match-badge ${match.isWin ? "win" : ""} tabular">对比#${escapeHtml(match.issue)}：中 ${match.frontHitCount}+${match.backHitCount}${match.isWin ? ` · ${match.prizeLabel}` : ""}</span>`
                    : ""
                }
              </div>
              ${renderBalls(sp.gameId, sp.front, sp.back, {
                size: "sm",
                hitFront: match?.frontHits || [],
                hitBack: match?.backHits || [],
              })}
            </div>
            <div class="ticket-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-copy-saved="${idx}">复制</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" data-del-saved="${idx}">删</button>
            </div>
          </div>
        `;
        })
        .join("")
    : `<div class="empty-state">还没有收藏号码。摇到看着顺眼的，点「存小纸条」就会保存在手机本地啦。</div>`;

  container.innerHTML = `
    <div class="card">
      <div class="toolbar-row">
        <div class="segmented">
          <button type="button" class="seg-btn ${gameId === "ssq" ? "active ssq" : ""}" data-pred-game="ssq">双色球 (6+1)</button>
          <button type="button" class="seg-btn ${gameId === "dlt" ? "active dlt" : ""}" data-pred-game="dlt">大乐透 (5+2)</button>
        </div>
        <div class="control-pair">
          <span>统计窗口</span>
          <div class="chip-group">
            ${[30, 50, 100, 200]
              .map(
                (w) => `<button type="button" class="chip-btn ${state.predictWindow === w ? "active" : ""}" data-pred-window="${w}">近${w}期</button>`
              )
              .join("")}
          </div>
        </div>
      </div>

      <div class="strategy-grid">${strategyCardsHtml}</div>
      ${luckyBoxHtml}
      ${lockSectionHtml}

      <div class="predictor-controls">
        <div class="control-pair">
          <span>生成注数</span>
          <div class="chip-group">
            ${[1, 3, 5]
              .map(
                (c) => `<button type="button" class="chip-btn ${state.pickCount === c ? "active" : ""}" data-pick-count="${c}">${c}注</button>`
              )
              .join("")}
          </div>
        </div>
        <div class="roll-actions">
          <button type="button" class="btn btn-primary ${isDlt ? "dlt-theme" : ""}" id="rollBtn">🎲 摇一组好运号</button>
          <button type="button" class="btn btn-secondary" id="copyAllTicketsBtn">复制全部</button>
        </div>
      </div>
      <div class="how-it-works">当前玩法原理：${escapeHtml(currentStrategy.howItWorks)}</div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">本次趣味预测结果（${cfg.name}）</h3>
          <p class="card-desc">基于近 ${stats.windowSize} 期数据，常见和值带 ${stats.sumBand.p20}–${stats.sumBand.p80}</p>
        </div>
      </div>
      <div class="ticket-list">${ticketsHtml}</div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">待买小纸条（${state.savedPicks.length}）</h3>
          <p class="card-desc">保存在当前浏览器本地，自动对比最新一期开奖结果标记命中球（绿圈）</p>
        </div>
        ${
          state.savedPicks.length
            ? `
          <div class="roll-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="copyAllSavedBtn">复制全部小纸条</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" id="clearSavedBtn">清空</button>
          </div>
        `
            : ""
        }
      </div>
      <div class="ticket-list">${savedHtml}</div>
    </div>

    <div class="disclaimer">
      <span>⚠️</span>
      <span>彩票每次开奖均为独立随机事件，本站统计分析与趣味选号仅供娱乐参考，无法保证中奖，请理性购彩。</span>
    </div>
  `;

  // Bind events
  container.querySelectorAll("[data-pred-game]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state.predictGame === btn.dataset.predGame) return;
      state.predictGame = btn.dataset.predGame;
      state.lockedFront = [];
      state.lockedBack = [];
      rollPredictions(true);
    });
  });

  container.querySelectorAll("[data-pred-window]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.predictWindow = Number(btn.dataset.predWindow);
      rollPredictions(true);
    });
  });

  container.querySelectorAll("[data-strategy]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.strategy = btn.dataset.strategy;
      state.luckyNonce = 0;
      rollPredictions(true);
    });
  });

  container.querySelectorAll("[data-pick-count]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pickCount = Number(btn.dataset.pickCount);
      rollPredictions(true);
    });
  });

  const seedInput = container.querySelector("#seedInput");
  seedInput?.addEventListener("input", (e) => {
    state.seedText = e.target.value;
  });
  seedInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      state.luckyNonce = 0;
      rollPredictions(true);
    }
  });
  container.querySelector("#applySeedBtn")?.addEventListener("click", () => {
    state.luckyNonce = 0;
    rollPredictions(true);
  });
  container.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.seedText = btn.dataset.preset;
      state.luckyNonce = 0;
      rollPredictions(true);
    });
  });

  container.querySelector("#lockToggleBtn")?.addEventListener("click", () => {
    state.lockExpanded = !state.lockExpanded;
    renderPredictor();
  });

  container.querySelector("#clearLocksBtn")?.addEventListener("click", () => {
    state.lockedFront = [];
    state.lockedBack = [];
    renderPredictor();
  });

  container.querySelectorAll("[data-lock-front]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const n = Number(btn.dataset.lockFront);
      if (state.lockedFront.includes(n)) {
        state.lockedFront = state.lockedFront.filter((x) => x !== n);
      } else if (state.lockedFront.length < cfg.frontPick) {
        state.lockedFront = [...state.lockedFront, n].sort((a, b) => a - b);
      } else {
        showToast(`${cfg.frontLabel}最多锁定 ${cfg.frontPick} 个胆码`);
        return;
      }
      renderPredictor();
    });
  });

  container.querySelectorAll("[data-lock-back]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const n = Number(btn.dataset.lockBack);
      if (state.lockedBack.includes(n)) {
        state.lockedBack = state.lockedBack.filter((x) => x !== n);
      } else if (state.lockedBack.length < cfg.backPick) {
        state.lockedBack = [...state.lockedBack, n].sort((a, b) => a - b);
      } else {
        showToast(`${cfg.backLabel}最多锁定 ${cfg.backPick} 个胆码`);
        return;
      }
      renderPredictor();
    });
  });

  container.querySelector("#rollBtn")?.addEventListener("click", () => rollPredictions(true));

  container.querySelector("#copyAllTicketsBtn")?.addEventListener("click", () => {
    if (!state.generatedTickets.length) return;
    const text = state.generatedTickets.map((t, i) => `${i + 1}. ${formatTicketPlainText(t)}`).join("\n");
    copyText(text, `已复制 ${state.generatedTickets.length} 注号码`);
  });

  container.querySelectorAll("[data-copy-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = state.generatedTickets[Number(btn.dataset.copyIdx)];
      if (t) copyText(formatTicketPlainText(t));
    });
  });

  container.querySelectorAll("[data-save-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = state.generatedTickets[Number(btn.dataset.saveIdx)];
      if (t) saveTicket(t);
    });
  });

  container.querySelectorAll("[data-copy-saved]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sp = state.savedPicks[Number(btn.dataset.copySaved)];
      if (sp) copyText(formatTicketPlainText(sp));
    });
  });

  container.querySelectorAll("[data-del-saved]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.delSaved);
      state.savedPicks.splice(idx, 1);
      persistSavedPicks();
      renderPredictor();
      showToast("已从待买小纸条移除");
    });
  });

  container.querySelector("#copyAllSavedBtn")?.addEventListener("click", () => {
    const text = state.savedPicks.map((sp, i) => `${i + 1}. ${formatTicketPlainText(sp)}`).join("\n");
    copyText(text, "已复制全部小纸条");
  });

  container.querySelector("#clearSavedBtn")?.addEventListener("click", () => {
    state.savedPicks = [];
    persistSavedPicks();
    renderPredictor();
    showToast("已清空待买小纸条");
  });
}

function distObjToEntries(obj, total) {
  return Object.entries(obj)
    .map(([label, count]) => ({
      label,
      count,
      pct: total > 0 ? (count / total) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count);
}

function renderStats() {
  const container = document.getElementById("statsContent");
  if (!container) return;

  const gameId = state.statsGame;
  const cfg = GAME_CONFIG[gameId];
  const draws = state.data[gameId];
  if (!draws.length) {
    container.innerHTML = `<div class="card empty-state">暂无统计数据</div>`;
    return;
  }

  const stats = computeGameStats(gameId, draws, state.statsWindow);
  const poolItems = state.statsPool === "front" ? stats.front : stats.back;
  const sortedPool = [...poolItems].sort((a, b) => {
    if (state.statsSort === "count") return b.count - a.count || a.currentOmission - b.currentOmission;
    if (state.statsSort === "omission") return b.currentOmission - a.currentOmission || a.count - b.count;
    return a.num - b.num;
  });
  const maxPoolCount = Math.max(1, ...poolItems.map((x) => x.count));
  const activeAccent = state.statsPool === "front" ? cfg.accentColor : cfg.backAccentColor;

  const tempLabel = (temp) => (temp === "hot" ? "热" : temp === "cold" ? "冷" : "温");

  const heatCellsHtml = sortedPool
    .map((item) => {
      const pct = Math.max(6, (item.count / maxPoolCount) * 100);
      const fill = item.temp === "hot" ? activeAccent : item.temp === "cold" ? "#A8A29E" : `${activeAccent}AA`;
      return `
      <div class="heat-cell ${item.temp} ${gameId}">
        <div class="heat-num tabular" style="color:${item.temp === "hot" ? activeAccent : "#292524"}">${pad2(item.num)}</div>
        <div class="heat-count tabular">${item.count} 次</div>
        <div class="heat-omit tabular">遗漏 ${item.currentOmission}</div>
        <div class="heat-bar"><div class="heat-bar-fill" style="width:${pct.toFixed(1)}%;background:${fill};"></div></div>
        <span class="heat-tag ${item.temp} ${gameId}">${tempLabel(item.temp)}</span>
      </div>
    `;
    })
    .join("");

  const oddEvenEntries = distObjToEntries(stats.oddEvenDist, stats.windowSize);
  const bigSmallEntries = distObjToEntries(stats.bigSmallDist, stats.windowSize);
  const zoneEntries = Object.entries(stats.zoneDist).map(([label, v]) => ({
    label,
    count: v.count,
    pct: v.pct,
  }));

  const hf = stats.highlights.hottestFront;
  const cf = stats.highlights.coldestFront;

  container.innerHTML = `
    <div class="card">
      <div class="toolbar-row" style="margin-bottom:0">
        <div class="segmented">
          <button type="button" class="seg-btn ${gameId === "ssq" ? "active ssq" : ""}" data-stats-game="ssq">双色球</button>
          <button type="button" class="seg-btn ${gameId === "dlt" ? "active dlt" : ""}" data-stats-game="dlt">大乐透</button>
        </div>
        <div class="chip-group">
          ${[30, 50, 100, 200]
            .map(
              (w) => `<button type="button" class="chip-btn ${state.statsWindow === w ? "active" : ""}" data-stats-window="${w}">近${w}期</button>`
            )
            .join("")}
        </div>
      </div>
    </div>

    <div class="kpi-grid" style="margin-top:16px">
      <div class="kpi-card">
        <div class="kpi-label">${cfg.frontLabel}最热号码</div>
        <div class="kpi-value tabular">${hf ? `<span class="ball front ${gameId} sm">${pad2(hf.num)}</span><span>${hf.count} 次</span>` : "—"}</div>
        <div class="kpi-sub">近 ${stats.windowSize} 期出现率 ${hf ? hf.rate : 0}%</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${cfg.frontLabel}最大遗漏</div>
        <div class="kpi-value tabular">${cf ? `<span class="ball front ${gameId} sm">${pad2(cf.num)}</span><span>${cf.currentOmission} 期</span>` : "—"}</div>
        <div class="kpi-sub">近 ${stats.windowSize} 期仅开出 ${cf ? cf.count : 0} 次</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${cfg.frontLabel}平均和值</div>
        <div class="kpi-value tabular">${stats.avgSum}</div>
        <div class="kpi-sub tabular">常见带 ${stats.sumBand.p20}–${stats.sumBand.p80}（极值 ${stats.minSum}–${stats.maxSum}）</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">连号出现率</div>
        <div class="kpi-value tabular">${stats.consecutiveRate}%</div>
        <div class="kpi-sub tabular">近 ${stats.windowSize} 期共出现 ${stats.consecutiveCount} 期</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">全号码冷热与遗漏热力表</h3>
          <p class="card-desc">遗漏期数按已加载的全部 ${stats.totalLoaded} 期真实计算；热/温/冷按出现频次排名前30% / 中40% / 后30% 划分</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <div class="segmented">
            <button type="button" class="seg-btn ${state.statsPool === "front" ? `active ${gameId}` : ""}" data-stats-pool="front">${cfg.frontLabel}</button>
            <button type="button" class="seg-btn ${state.statsPool === "back" ? `active ${gameId}` : ""}" data-stats-pool="back">${cfg.backLabel}</button>
          </div>
          <div class="chip-group">
            <button type="button" class="chip-btn ${state.statsSort === "num" ? "active" : ""}" data-stats-sort="num">按号序</button>
            <button type="button" class="chip-btn ${state.statsSort === "count" ? "active" : ""}" data-stats-sort="count">按热门</button>
            <button type="button" class="chip-btn ${state.statsSort === "omission" ? "active" : ""}" data-stats-sort="omission">按遗漏</button>
          </div>
        </div>
      </div>
      <div class="heat-grid">${heatCellsHtml}</div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${state.statsPool === "front" ? cfg.frontLabel : cfg.backLabel}出现频次柱状图</h3>
          <p class="card-desc">点击任意柱子查看该号码详细信息</p>
        </div>
      </div>
      ${renderFrequencyBarChart(poolItems, { accentColor: activeAccent })}
      <div id="chartDetailBar" class="chart-detail-bar tabular">
        ${escapeHtml(state.selectedBarInfo || "点击上方柱子查看具体出现次数、占比与当前遗漏期数。")}
      </div>
    </div>

    <div class="charts-two-col">
      <div class="card" style="margin-top:0">
        <div class="card-header">
          <div>
            <h3 class="card-title">近 20 期${cfg.backLabel}走势</h3>
            <p class="card-desc">${gameId === "ssq" ? "蓝球 01-16 连续开出轨迹" : "后区两枚号码 01-12 走势连线"}</p>
          </div>
        </div>
        ${renderBackTrendChart(stats.backRecent, gameId)}
      </div>

      <div class="card" style="margin-top:0">
        <div class="card-header">
          <div>
            <h3 class="card-title">近 20 期${cfg.frontLabel}和值走势</h3>
            <p class="card-desc">阴影区为近 ${stats.windowSize} 期 20%–80% 常见和值带</p>
          </div>
        </div>
        ${renderSumTrendChart(stats.sumSeries, stats.sumBand, cfg.accentColor)}
      </div>
    </div>

    <div class="dist-grid">
      <div class="card" style="margin-top:0">
        <h3 class="card-title" style="margin-bottom:12px">奇偶比分布</h3>
        ${renderDistributionBars(oddEvenEntries, cfg.accentColor)}
      </div>
      <div class="card" style="margin-top:0">
        <h3 class="card-title" style="margin-bottom:12px">大小比分布（≥${pad2(cfg.frontBigStart)}为大）</h3>
        ${renderDistributionBars(bigSmallEntries, cfg.backAccentColor)}
      </div>
      <div class="card" style="margin-top:0">
        <h3 class="card-title" style="margin-bottom:12px">三区出号占比</h3>
        ${renderDistributionBars(zoneEntries, "#0F766E")}
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="card-header">
        <div>
          <h3 class="card-title">近 20 期开奖走势矩阵</h3>
          <p class="card-desc">手机上可左右滑动查看完整号码分布</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="toggleMatrixBtn">
          ${state.showMatrix ? "收起矩阵" : "展开矩阵"}
        </button>
      </div>
      ${state.showMatrix ? renderTrendMatrix(stats.recentMatrix, gameId) : ""}
    </div>
  `;

  container.querySelectorAll("[data-stats-game]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.statsGame = btn.dataset.statsGame;
      state.selectedBarInfo = "";
      renderStats();
    });
  });

  container.querySelectorAll("[data-stats-window]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.statsWindow = Number(btn.dataset.statsWindow);
      state.selectedBarInfo = "";
      renderStats();
    });
  });

  container.querySelectorAll("[data-stats-pool]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.statsPool = btn.dataset.statsPool;
      state.selectedBarInfo = "";
      renderStats();
    });
  });

  container.querySelectorAll("[data-stats-sort]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.statsSort = btn.dataset.statsSort;
      renderStats();
    });
  });

  container.querySelectorAll(".svg-bar-group").forEach((g) => {
    const show = () => {
      const n = pad2(g.dataset.num);
      const t = g.dataset.temp === "hot" ? "热号" : g.dataset.temp === "cold" ? "冷号" : "温号";
      state.selectedBarInfo = `${cfg.frontLabel === "红球" && state.statsPool === "front" ? "红球" : state.statsPool === "front" ? cfg.frontLabel : cfg.backLabel} ${n} 号（${t}）：近 ${stats.windowSize} 期共出现 ${g.dataset.count} 次（占比 ${g.dataset.rate}%），当前遗漏 ${g.dataset.omission} 期。`;
      const bar = container.querySelector("#chartDetailBar");
      if (bar) bar.textContent = state.selectedBarInfo;
    };
    g.addEventListener("click", show);
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        show();
      }
    });
  });

  container.querySelector("#toggleMatrixBtn")?.addEventListener("click", () => {
    state.showMatrix = !state.showMatrix;
    renderStats();
  });
}

function renderHistory() {
  const container = document.getElementById("historyContent");
  if (!container) return;

  const gameId = state.historyGame;
  const cfg = GAME_CONFIG[gameId];
  const allDraws = state.data[gameId];
  const q = state.historyQuery.trim();

  const filtered = q
    ? allDraws.filter((d) => {
        if (d.issue.includes(q) || d.date.includes(q)) return true;
        if (/^\d{1,2}$/.test(q)) {
          const num = Number(q);
          return d.front.includes(num) || d.back.includes(num);
        }
        return false;
      })
    : allDraws;

  const visible = filtered.slice(0, state.historyLimit);

  const itemsHtml = visible.length
    ? visible
        .map((d) => {
          const key = `${gameId}:${d.issue}`;
          const isOpen = state.expandedIssues.has(key);
          const prizeRows = (d.prizes || [])
            .map(
              (p) => `
              <tr>
                <td>${escapeHtml(p.level)}</td>
                <td class="tabular">${p.count.toLocaleString("zh-CN")} 注</td>
                <td class="tabular">${formatPrizeExact(p.money)}</td>
              </tr>
            `
            )
            .join("");
          return `
          <div class="history-item ${isOpen ? "open" : ""}">
            <button type="button" class="history-summary" data-toggle-issue="${escapeHtml(key)}" aria-expanded="${isOpen}">
              <div class="history-left">
                <div class="history-issue tabular">
                  <strong>第 ${escapeHtml(d.issue)} 期</strong>
                  <span>${escapeHtml(d.date)}（周${escapeHtml(d.week)}）</span>
                </div>
                ${renderBalls(gameId, d.front, d.back, { size: "sm" })}
              </div>
              <div class="history-right tabular">
                <span>奖池 <strong>${formatMoneyYi(d.pool)}</strong></span>
                <span class="history-chevron">▼</span>
              </div>
            </button>
            ${
              isOpen
                ? `
              <div class="history-detail">
                <div class="history-note tabular">
                  本期销量：<strong>${formatMoneyYi(d.sales)}</strong> ｜ 奖池滚存：<strong>${formatMoneyYi(d.pool)}</strong>
                </div>
                ${
                  prizeRows
                    ? `<table class="prize-table"><thead><tr><th>奖级</th><th>中奖注数</th><th>单注奖金</th></tr></thead><tbody>${prizeRows}</tbody></table>`
                    : `<div class="history-note">暂无详细奖级数据</div>`
                }
                ${d.regionNote ? `<div class="history-note">一等奖分布：${escapeHtml(d.regionNote)}</div>` : ""}
              </div>
            `
                : ""
            }
          </div>
        `;
        })
        .join("")
    : `<div class="empty-state">没有找到匹配「${escapeHtml(q)}」的${cfg.name}期次</div>`;

  container.innerHTML = `
    <div class="card">
      <div class="toolbar-row" style="margin-bottom:14px">
        <div class="segmented">
          <button type="button" class="seg-btn ${gameId === "ssq" ? "active ssq" : ""}" data-hist-game="ssq">双色球</button>
          <button type="button" class="seg-btn ${gameId === "dlt" ? "active dlt" : ""}" data-hist-game="dlt">大乐透</button>
        </div>
        <div class="history-search-row" style="flex:1;justify-content:flex-end">
          <input id="historySearchInput" type="search" class="text-input" style="max-width:300px" placeholder="搜索期号 / 日期(2026-12) / 号码(07)" value="${escapeHtml(state.historyQuery)}" />
          ${state.historyQuery ? `<button type="button" class="btn btn-ghost btn-sm" id="clearHistorySearchBtn">清除</button>` : ""}
        </div>
      </div>

      <div class="history-note tabular" style="margin:0 0 12px">
        共匹配 <strong>${filtered.length}</strong> 期（已缓存最近 ${allDraws.length} 期官方开奖记录，点击任意期次展开奖级详情）
      </div>

      <div class="history-list">${itemsHtml}</div>

      ${
        filtered.length > state.historyLimit
          ? `<div class="load-more-wrap"><button type="button" class="btn btn-secondary" id="loadMoreHistoryBtn">加载更多（剩余 ${filtered.length - state.historyLimit} 期）</button></div>`
          : ""
      }
    </div>
  `;

  container.querySelectorAll("[data-hist-game]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.historyGame = btn.dataset.histGame;
      state.historyLimit = 20;
      renderHistory();
    });
  });

  const searchInput = container.querySelector("#historySearchInput");
  searchInput?.addEventListener("input", (e) => {
    state.historyQuery = e.target.value;
    state.historyLimit = 20;
    const caret = e.target.selectionStart;
    renderHistory();
    const nextInput = container.querySelector("#historySearchInput");
    if (nextInput) {
      nextInput.focus();
      try {
        nextInput.setSelectionRange(caret, caret);
      } catch {
        // Ignore on search input edge cases
      }
    }
  });

  container.querySelector("#clearHistorySearchBtn")?.addEventListener("click", () => {
    state.historyQuery = "";
    state.historyLimit = 20;
    renderHistory();
  });

  container.querySelectorAll("[data-toggle-issue]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.toggleIssue;
      if (state.expandedIssues.has(key)) state.expandedIssues.delete(key);
      else state.expandedIssues.add(key);
      renderHistory();
    });
  });

  container.querySelector("#loadMoreHistoryBtn")?.addEventListener("click", () => {
    state.historyLimit += 20;
    renderHistory();
  });
}

function renderAll() {
  if (state.activeTab === "overview") renderOverview();
  else if (state.activeTab === "predict") renderPredictor();
  else if (state.activeTab === "stats") renderStats();
  else if (state.activeTab === "history") renderHistory();
}

async function init() {
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
  });
  document.getElementById("refreshBtn")?.addEventListener("click", refreshData);

  try {
    await fetchStaticData(false);
    updateFreshnessHeader();
    renderOverview();
  } catch (err) {
    const el = document.getElementById("overviewContent");
    if (el) {
      el.innerHTML = `<div class="card empty-state">加载开奖数据失败（${escapeHtml(err.message)}），请点击右上角「刷新数据」重试。</div>`;
    }
  }

  // Refresh Beijing countdown text every 60 seconds
  setInterval(() => {
    if (state.activeTab === "overview" && state.data.ssq.length) {
      renderOverview();
    }
  }, 60 * 1000);
}

init();
