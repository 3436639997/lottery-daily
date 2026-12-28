import { GAME_CONFIG, pad2 } from "./stats.js";

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderFrequencyBarChart(items = [], { accentColor = "#D9363E", unitLabel = "次" } = {}) {
  if (!items.length) return `<div class="chart-empty">暂无统计数据</div>`;

  const w = Math.max(640, items.length * 24 + 54);
  const h = 216;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 24;
  const padBottom = 34;
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;

  const maxCount = Math.max(1, ...items.map((x) => x.count));
  const step = plotW / items.length;
  const barW = Math.max(8, Math.min(20, step * 0.62));

  const gridLines = [];
  const tickSteps = 4;
  for (let i = 0; i <= tickSteps; i++) {
    const val = Math.round((maxCount * i) / tickSteps);
    const y = padTop + plotH - (val / maxCount) * plotH;
    gridLines.push(`
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${w - padRight}" y2="${y.toFixed(1)}" stroke="#ECE6DC" stroke-dasharray="${i === 0 ? "none" : "3,3"}" />
      <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#8C8379">${val}</text>
    `);
  }

  const bars = items
    .map((item, idx) => {
      const xCenter = padLeft + idx * step + step / 2;
      const barH = (item.count / maxCount) * plotH;
      const x = xCenter - barW / 2;
      const y = padTop + plotH - barH;
      const fill =
        item.temp === "hot"
          ? accentColor
          : item.temp === "cold"
            ? "#B8B0A6"
            : `${accentColor}99`;
      const numLabel = pad2(item.num);
      const title = `${numLabel} 号：出现 ${item.count}${unitLabel}（占比 ${item.rate}%），当前遗漏 ${item.currentOmission} 期`;
      return `
        <g class="svg-bar-group" data-num="${item.num}" data-count="${item.count}" data-omission="${item.currentOmission}" data-rate="${item.rate}" data-temp="${item.temp}" role="button" tabindex="0" aria-label="${escapeHtml(title)}">
          <title>${escapeHtml(title)}</title>
          <rect x="${(x - 3).toFixed(1)}" y="${padTop}" width="${(barW + 6).toFixed(1)}" height="${plotH}" fill="transparent" />
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, barH).toFixed(1)}" rx="4" fill="${fill}" />
          ${
            items.length <= 20 || item.count === maxCount || item.temp === "hot"
              ? `<text x="${xCenter.toFixed(1)}" y="${Math.max(12, y - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#57534E">${item.count}</text>`
              : ""
          }
          <text x="${xCenter.toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="10" font-weight="500" fill="#6B655E">${numLabel}</text>
        </g>
      `;
    })
    .join("");

  return `
    <div class="svg-scroll">
      <svg class="chart-svg" viewBox="0 0 ${w} ${h}" style="min-width:${items.length > 18 ? 620 : 340}px" preserveAspectRatio="xMidYMid meet">
        ${gridLines.join("")}
        ${bars}
      </svg>
    </div>
  `;
}

export function renderBackTrendChart(backRecent = [], gameId = "ssq") {
  if (!backRecent.length) return `<div class="chart-empty">暂无走势数据</div>`;
  const cfg = GAME_CONFIG[gameId];
  const maxVal = cfg.backMax;
  const w = Math.max(540, backRecent.length * 26 + 56);
  const h = 216;
  const padLeft = 36;
  const padRight = 22;
  const padTop = 22;
  const padBottom = 38;
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;

  const xFor = (i) =>
    backRecent.length === 1 ? padLeft + plotW / 2 : padLeft + (i / (backRecent.length - 1)) * plotW;
  const yFor = (val) => padTop + plotH - ((val - 1) / Math.max(1, maxVal - 1)) * plotH;

  const yTicks = gameId === "ssq" ? [1, 4, 8, 12, 16] : [1, 3, 6, 9, 12];
  const grid = yTicks
    .map((tick) => {
      const y = yFor(tick);
      return `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${w - padRight}" y2="${y.toFixed(1)}" stroke="#ECE6DC" stroke-dasharray="3,3" />
        <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#8C8379">${pad2(tick)}</text>
      `;
    })
    .join("");

  const color = cfg.backAccentColor;
  let pathsHtml = "";
  let nodesHtml = "";

  if (gameId === "ssq") {
    const pts = backRecent.map((d, i) => `${xFor(i).toFixed(1)},${yFor(d.back[0]).toFixed(1)}`).join(" ");
    pathsHtml = `<polyline fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${pts}" />`;
    nodesHtml = backRecent
      .map((d, i) => {
        const cx = xFor(i);
        const cy = yFor(d.back[0]);
        const shortIssue = String(d.issue).slice(-3);
        return `
          <g>
            <title>第 ${escapeHtml(d.issue)} 期 (${escapeHtml(d.date)}): 蓝球 ${pad2(d.back[0])}</title>
            <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9" fill="${color}" stroke="#FFFFFF" stroke-width="1.5" />
            <text x="${cx.toFixed(1)}" y="${(cy + 3.4).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="700" fill="#FFFFFF">${pad2(d.back[0])}</text>
            ${
              i % 2 === 0 || i === backRecent.length - 1
                ? `<text x="${cx.toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="9.5" fill="#8C8379">${escapeHtml(shortIssue)}</text>`
                : ""
            }
          </g>
        `;
      })
      .join("");
  } else {
    const ptsLow = backRecent.map((d, i) => `${xFor(i).toFixed(1)},${yFor(d.back[0]).toFixed(1)}`).join(" ");
    const ptsHigh = backRecent.map((d, i) => `${xFor(i).toFixed(1)},${yFor(d.back[1]).toFixed(1)}`).join(" ");
    const connectors = backRecent
      .map((d, i) => {
        const x = xFor(i);
        return `<line x1="${x.toFixed(1)}" y1="${yFor(d.back[0]).toFixed(1)}" x2="${x.toFixed(1)}" y2="${yFor(d.back[1]).toFixed(1)}" stroke="#F59E0B55" stroke-width="2" />`;
      })
      .join("");
    pathsHtml = `
      ${connectors}
      <polyline fill="none" stroke="#F59E0B" stroke-width="1.8" stroke-dasharray="4,3" points="${ptsLow}" />
      <polyline fill="none" stroke="#B45309" stroke-width="2" points="${ptsHigh}" />
    `;
    nodesHtml = backRecent
      .map((d, i) => {
        const cx = xFor(i);
        const y0 = yFor(d.back[0]);
        const y1 = yFor(d.back[1]);
        const shortIssue = String(d.issue).slice(-3);
        return `
          <g>
            <title>第 ${escapeHtml(d.issue)} 期 (${escapeHtml(d.date)}): 后区 ${pad2(d.back[0])} ${pad2(d.back[1])}</title>
            <circle cx="${cx.toFixed(1)}" cy="${y0.toFixed(1)}" r="8" fill="#F59E0B" stroke="#FFFFFF" stroke-width="1.3" />
            <text x="${cx.toFixed(1)}" y="${(y0 + 3.2).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#FFFFFF">${pad2(d.back[0])}</text>
            <circle cx="${cx.toFixed(1)}" cy="${y1.toFixed(1)}" r="8" fill="#B45309" stroke="#FFFFFF" stroke-width="1.3" />
            <text x="${cx.toFixed(1)}" y="${(y1 + 3.2).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#FFFFFF">${pad2(d.back[1])}</text>
            ${
              i % 2 === 0 || i === backRecent.length - 1
                ? `<text x="${cx.toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="9.5" fill="#8C8379">${escapeHtml(shortIssue)}</text>`
                : ""
            }
          </g>
        `;
      })
      .join("");
  }

  return `
    <div class="svg-scroll">
      <svg class="chart-svg chart-svg-trend" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">
        ${grid}
        ${pathsHtml}
        ${nodesHtml}
      </svg>
    </div>
  `;
}

export function renderSumTrendChart(sumSeries = [], sumBand = { p20: 80, p80: 120 }, accentColor = "#D9363E") {
  if (!sumSeries.length) return `<div class="chart-empty">暂无和值数据</div>`;
  const w = Math.max(540, sumSeries.length * 26 + 58);
  const h = 216;
  const padLeft = 38;
  const padRight = 24;
  const padTop = 26;
  const padBottom = 38;
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;

  const vals = sumSeries.map((d) => d.sum);
  const minVal = Math.max(10, Math.min(...vals, sumBand.p20) - 12);
  const maxVal = Math.max(...vals, sumBand.p80) + 12;
  const span = Math.max(10, maxVal - minVal);

  const xFor = (i) =>
    sumSeries.length === 1 ? padLeft + plotW / 2 : padLeft + (i / (sumSeries.length - 1)) * plotW;
  const yFor = (val) => padTop + plotH - ((val - minVal) / span) * plotH;

  const bandTop = yFor(sumBand.p80);
  const bandBottom = yFor(sumBand.p20);
  const bandHeight = Math.max(2, bandBottom - bandTop);

  const ticks = 4;
  const grid = Array.from({ length: ticks + 1 }, (_, i) => {
    const val = Math.round(minVal + (span * i) / ticks);
    const y = yFor(val);
    return `
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${w - padRight}" y2="${y.toFixed(1)}" stroke="#ECE6DC" stroke-dasharray="3,3" />
      <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#8C8379">${val}</text>
    `;
  }).join("");

  const pts = sumSeries.map((d, i) => `${xFor(i).toFixed(1)},${yFor(d.sum).toFixed(1)}`).join(" ");
  const nodes = sumSeries
    .map((d, i) => {
      const cx = xFor(i);
      const cy = yFor(d.sum);
      const prevSum = i > 0 ? sumSeries[i - 1].sum : d.sum;
      const nextSum = i < sumSeries.length - 1 ? sumSeries[i + 1].sum : d.sum;
      const isLocalMin = d.sum <= prevSum && d.sum <= nextSum && (d.sum < prevSum || d.sum < nextSum);
      const labelY = isLocalMin ? Math.min(padTop + plotH + 10, cy + 14) : Math.max(12, cy - 9);
      const inBand = d.sum >= sumBand.p20 && d.sum <= sumBand.p80;
      const shortIssue = String(d.issue).slice(-3);
      return `
        <g>
          <title>第 ${escapeHtml(d.issue)} 期 (${escapeHtml(d.date)}): 和值 ${d.sum}</title>
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.2" fill="${inBand ? accentColor : "#78716C"}" stroke="#FFFFFF" stroke-width="1.5" />
          <text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="8.8" font-weight="600" fill="#57534E">${d.sum}</text>
          ${
            i % 2 === 0 || i === sumSeries.length - 1
              ? `<text x="${cx.toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="9.5" fill="#8C8379">${escapeHtml(shortIssue)}</text>`
              : ""
          }
        </g>
      `;
    })
    .join("");

  return `
    <div class="svg-scroll">
      <svg class="chart-svg chart-svg-trend" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">
        ${grid}
        <rect x="${padLeft}" y="${bandTop.toFixed(1)}" width="${plotW}" height="${bandHeight.toFixed(1)}" fill="${accentColor}14" rx="4" />
        <text x="${w - padRight}" y="13" text-anchor="end" font-size="9.5" font-weight="600" fill="${accentColor}" opacity="0.9">阴影区：常见和值带 ${sumBand.p20}-${sumBand.p80}</text>
        <polyline fill="none" stroke="${accentColor}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${pts}" />
        ${nodes}
      </svg>
    </div>
  `;
}

export function renderDistributionBars(entries = [], accentColor = "#D9363E") {
  if (!entries.length) return `<div class="chart-empty">暂无分布数据</div>`;
  const maxPct = Math.max(1, ...entries.map((e) => e.pct));
  return `
    <div class="dist-list">
      ${entries
        .map(
          (e) => `
        <div class="dist-row">
          <div class="dist-label">${escapeHtml(e.label)}</div>
          <div class="dist-track">
            <div class="dist-fill" style="width:${Math.max(2, (e.pct / maxPct) * 100).toFixed(1)}%; background:${accentColor};"></div>
          </div>
          <div class="dist-val">${e.count}次 <span>${e.pct.toFixed(1)}%</span></div>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

export function renderTrendMatrix(draws = [], gameId = "ssq") {
  const cfg = GAME_CONFIG[gameId];
  if (!draws.length) return `<div class="chart-empty">暂无矩阵数据</div>`;

  const frontHeaders = Array.from({ length: cfg.frontMax }, (_, i) => `<th>${pad2(i + 1)}</th>`).join("");
  const backHeaders = Array.from({ length: cfg.backMax }, (_, i) => `<th class="back-col">${pad2(i + 1)}</th>`).join("");

  const rows = draws
    .map((d) => {
      const fSet = new Set(d.front);
      const bSet = new Set(d.back);
      const fCells = Array.from({ length: cfg.frontMax }, (_, i) => {
        const n = i + 1;
        return fSet.has(n)
          ? `<td class="hit-cell"><span class="mini-ball front ${gameId}">${pad2(n)}</span></td>`
          : `<td class="empty-cell">·</td>`;
      }).join("");
      const bCells = Array.from({ length: cfg.backMax }, (_, i) => {
        const n = i + 1;
        return bSet.has(n)
          ? `<td class="hit-cell back-col"><span class="mini-ball back ${gameId}">${pad2(n)}</span></td>`
          : `<td class="empty-cell back-col">·</td>`;
      }).join("");

      return `
        <tr>
          <th class="sticky-issue">${escapeHtml(String(d.issue).slice(-5))}</th>
          ${fCells}
          ${bCells}
        </tr>
      `;
    })
    .join("");

  return `
    <div class="matrix-wrap">
      <table class="trend-matrix">
        <thead>
          <tr>
            <th class="sticky-issue" rowspan="2">期号</th>
            <th colspan="${cfg.frontMax}" class="group-head front-${gameId}">${cfg.frontLabel}（01-${pad2(cfg.frontMax)}）</th>
            <th colspan="${cfg.backMax}" class="group-head back-${gameId}">${cfg.backLabel}（01-${pad2(cfg.backMax)}）</th>
          </tr>
          <tr>
            ${frontHeaders}
            ${backHeaders}
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}
