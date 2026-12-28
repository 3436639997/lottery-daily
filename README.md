# 天天彩韵 · 双色球 & 大乐透每日数据与趣味选号

一个专为手机和电脑设计的**纯静态、零依赖**双色球 & 超级大乐透工具：自动同步官方开奖数据，支持每日开奖日历、冷热遗漏走势图表，以及 6 种趣味选号玩法与本地待买小纸条。

> 温馨提示：彩票每次开奖均为独立随机事件，本站统计与选号仅供娱乐参考，请理性购彩。

## 功能亮点

- **今日开奖 & 每日开奖日历**：按北京时间自动提醒今天开哪种彩票、停售倒计时、本周开奖排期与最新奖池/销量/一等奖。
- **双彩最新开奖 & 历史期数**：内置双色球（中国福彩）与大乐透（中国体彩）最近 200 期开奖记录，支持期号/日期/号码搜索与奖级明细展开。
- **6 种趣味选号玩法**：冷热均衡、高频追热、追冷补漏、走势模拟、幸运密码（输入生日/纪念日/心情词生成当天固定号码）、纯随机机选。
- **锁定心仪胆码 & 待买小纸条**：支持提前锁胆再摇号，心仪号码可存到手机本地并自动对比最新开奖结果标出命中球。
- **纯原生 SVG 走势统计**：冷热/遗漏热力表（支持按号序/热门/遗漏排序）、频次柱状图（可点击查看详情）、蓝球/后区走势、和值走势与常见带、奇偶/大小/三区分布、近 20 期走势矩阵。

## 一、本地运行 & 手机同 Wi-Fi 打开看

需要 Node.js 18+（无需 `npm install` 任何依赖）：

```bash
# 拉取最新官方开奖数据到 data/
npm run fetch

# 启动本地服务（支持网页内「刷新数据」实时拉取）
npm run dev
```

启动后终端会打印：
- 电脑打开：`http://localhost:4173`
- 手机（连接同一 Wi-Fi）打开：`http://你的电脑局域网IP:4173`

## 二、方案 A（推荐）：免费部署到 Vercel + 每天自动更新

1. 在 GitHub 新建一个仓库，把本项目文件推上去（`main` 分支）。
2. 打开 [Vercel](https://vercel.com/) 用 GitHub 登录，点击 **Add New Project** 导入该仓库。
3. 框架预设选 **Other**（纯静态站点），其余保持默认，点击 **Deploy**。
4. 部署完成后把网址发给对象，手机打开即可用。
   - **每日自动更新**：GitHub Actions 会每天北京时间 `21:35`、`22:15`、`09:00` 自动运行并提交最新 `data/*.json`；
   - **实时一键刷新**：网页右上角「刷新数据」按钮会直接调用 Vercel 内置的 `/api/lottery` 函数，即时同步官网最新结果。

## 三、方案 B：免费部署到 GitHub Pages + 每天自动更新

1. 将本项目推到 GitHub 仓库的 `main` 分支。
2. 在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 在仓库 **Settings → Secrets and variables → Actions → Variables** 新增变量：
   - Name：`ENABLE_GH_PAGES`
   - Value：`true`
4. 到 **Actions** 页面手动运行一次 `Update Lottery Data`，之后每天定时更新数据后都会自动重新发布网页。

## 四、手机添加到桌面（像 App 一样打开）

- **iPhone (Safari)**：打开网址 → 点底部「分享」按钮 → 选择 **添加到主屏幕**。
- **Android (Chrome / Edge)**：打开网址 → 点右上角菜单 → 选择 **添加到主屏幕 / 安装应用**。

## 目录结构

```text
lottery-daily/
├── index.html                        # 页面入口（全相对路径，兼容子路径部署）
├── styles.css                        # 响应式暖纸质感样式（桌面 + 手机底部导航）
├── manifest.webmanifest              # PWA 桌面图标配置
├── icons/icon.svg                    # 应用图标
├── js/
│   ├── app.js                        # 交互、视图渲染与 localStorage 小纸条
│   ├── stats.js                      # 开奖日历、冷热/遗漏/和值/分布统计引擎
│   ├── predictor.js                  # 6 种趣味选号引擎与对奖工具
│   └── charts.js                     # 原生 SVG 图表与走势矩阵
├── data/                             # 自动同步的官方开奖数据（最近 200 期）
│   ├── ssq.json
│   ├── dlt.json
│   └── meta.json
├── scripts/
│   ├── lib/fetcher.mjs               # 双彩官方 API 抓取与归一化模块
│   ├── fetch-data.mjs                # 定时/手动数据同步脚本
│   └── serve.mjs                     # 本地与局域网预览服务（含 /api/lottery）
├── api/lottery.js                    # Vercel Serverless 实时刷新接口
├── vercel.json                       # Vercel 缓存头配置
├── .github/workflows/update-lottery.yml
└── tests/core.test.mjs               # Node 原生单元测试
```
