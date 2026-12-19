# iDroidHub

面向 iDroid 用户的开源 IPA 追踪与发现轻商店。项目采用纯静态 PWA 架构，结合 GitHub Actions 定时更新索引与 GitHub Pages 免费托管，无需自建后端或数据库。

## 合规说明

本项目只索引开源项目的元数据与 GitHub Releases 公开下载直链，不托管任何商业砸壳 IPA 文件。

## 核心功能

- **发现推流**：按全部、实测可用、近期更新、热门高星以及分类胶囊筛选开源应用，卡片显示版本、更新时间、Star 数与 iDroid 兼容状态徽章。
- **详情抽屉**：查看适配备注、更新日志摘要与安装包体积，支持多包切换、一键下载与复制直链，并预留未来接入 `iDroid URL Scheme` 的扩展接口。
- **实时搜索**：本地毫秒级模糊匹配应用名称、简介、仓库名与标签；本地未命中时可直接调用 GitHub Search API 搜寻含 IPA 的开源仓库。
- **自定义追踪**：类似 Obtainium 的订阅体验，支持粘贴任意 GitHub 链接或 `owner/repo` 实时嗅探 `.ipa` 或 `.tipa` 安装包、检查更新状态、导出与导入 JSON 配置。

## 技术栈

- 前端：Vite + React 18 + TypeScript + Tailwind CSS v3 + `vite-plugin-pwa`
- 索引抓取：Python 3 与 `requests`
- 自动化：GitHub Actions 定时抓取并部署至 GitHub Pages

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

手动刷新应用索引：

```bash
pip install -r scripts/requirements.txt
python scripts/fetch_releases.py
```

如需避免 GitHub API 匿名限流，可提前设置环境变量 `GITHUB_TOKEN`。

## 目录结构

- `data/sources.json`：人工维护的开源项目种子清单
- `scripts/fetch_releases.py`：GitHub Releases 自动抓取脚本
- `public/data/apps.json`：脚本自动生成的完整静态索引
- `src/`：移动端优先 PWA 前端源码
- `.github/workflows/`：定时更新索引与 GitHub Pages 自动部署工作流
