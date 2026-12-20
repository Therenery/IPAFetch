# IPAFetch

去中心化 IPA 追踪与软件源聚合器，同时服务 iDroid、PlayCover、TrollStore 与常规侧载用户。项目采用纯静态 PWA 架构，结合 GitHub Actions 定时抓取与 GitHub Pages 免费托管，无需自建后端或数据库。

## 合规说明

本项目只索引开源项目元数据、公开 AltStore JSON 软件源与 GitHub Releases 下载直链，不托管任何商业砸壳 IPA 文件。

## 核心功能

- **发现推流**：默认优先展示高可用度应用，支持按全部、实测可用、近期更新、热门高星以及分类筛选，卡片展示版本、更新时间、Star 数、iDroid 兼容状态徽章与适用场景标签。
- **软件源聚合**：内置 4 个合规开源 AltStore 与 SideStore JSON 软件源，并支持用户粘贴外部源 URL 订阅，配备浏览器直连与 CORS 代理双层回退策略。
- **跨源统一搜索**：同时检索 GitHub 精选索引、已启用预置与自定义软件源以及本地追踪列表，并在结果卡片标注来源徽章；底部提供可配置的外部搜索跳转模板。
- **自定义追踪**：类似 Obtainium 的订阅体验，支持粘贴任意 GitHub 链接或 `owner/repo` 实时嗅探 `.ipa` 或 `.tipa` 安装包、检查更新、导出与导入完整备份 JSON。

## 技术栈

- 前端：Vite + React 18 + TypeScript + Tailwind CSS v3 + `vite-plugin-pwa`
- 索引抓取：Python 3 与 `requests`
- 自动化：GitHub Actions 定时更新双索引并部署至 GitHub Pages

## 本地运行

```bash
npm install
npm run dev
```

构建生产产物与本地预览：

```bash
npm run build
npm run preview
```

手动刷新双索引：

```bash
pip install -r scripts/requirements.txt
python scripts/fetch_releases.py
python scripts/fetch_alt_sources.py
```

如需避免 GitHub API 匿名限流，可提前设置环境变量 `GITHUB_TOKEN`。

## 目录结构

- `data/sources.json`：人工维护的开源 GitHub 项目种子清单
- `data/alt_sources.json`：预置的合规开源 AltStore JSON 软件源清单
- `scripts/fetch_releases.py`：GitHub Releases 自动抓取脚本
- `scripts/fetch_alt_sources.py`：AltStore JSON 软件源自动抓取脚本
- `public/data/apps.json`：脚本自动生成的 GitHub 索引
- `public/data/repo_apps.json`：脚本自动生成的预置软件源索引
- `src/`：移动端优先 PWA 前端源码
- `.github/workflows/`：定时更新索引与 GitHub Pages 自动部署工作流
