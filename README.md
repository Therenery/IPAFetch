中文 | [English](README_EN.md)

# IPAFetch

> 跨平台 IPA 发现、版本追踪与软件源聚合器（PWA + Android / iOS 原生壳），与同名旧项目 `drewg233/ipafetch` 无关。

直连源站的 IPA 发现、版本追踪与多源聚合工具（PWA + Android/iOS 轻量原生壳），面向 iDroid、TrollStore、SideStore、AltStore 与 PlayCover 用户，零付费后端依赖，不托管任何第三方安装包。

## 在线地址与下载

- 官网与下载中心：`https://ipafetch.zhangxz.cn/`
- 备用在线网页版（GitHub Pages）：`https://therenery.github.io/IPAFetch/`
- 最新 Release：`https://github.com/Therenery/IPAFetch/releases/latest`
- 安卓伴侣壳：`https://github.com/Therenery/IPAFetch/releases/download/v0.6.6/IPAFetch-android-v0.6.6.apk`
- iOS 与 iPadOS 无签名壳：`https://github.com/Therenery/IPAFetch/releases/download/v0.6.6/IPAFetch-unsigned-v0.6.6.ipa`
- Web 纯静态包：`https://github.com/Therenery/IPAFetch/releases/download/v0.6.6/IPAFetch-web-v0.6.6.zip`

Android 与 iOS 原生壳默认加载 `https://therenery.github.io/IPAFetch/`，用户可在应用内设置中切换为自建站点或网关。

### 平台安装分流指引

- **iDroid 容器内路线**，推荐一站式体验：先在 iDroid 中安装官方 `iDroid Assistant`，再安装 **IPAFetch iOS 版**；搜包下载后自动完成流式验壳并弹出系统分享面板，选 `iDroid` 即可安装并自动回写追踪。
- **安卓桌面端路线**：安装 **Android APK** 伴侣壳，自动识别本机已安装的 `dev.idroid.panel`，内置源聚合与流式 Mach-O 验壳，下载后一键直传安装。
- **iOS 与 iPadOS 真机用户**：下载 **IPA** 安装包，配合 TrollStore、SideStore、AltStore、LiveContainer 或 Feather 使用。

### 界面预览

| 发现页 | 跨源搜索 | 应用详情与防呆 | 软件源管理 |
| :---: | :---: | :---: | :---: |
| ![发现页](landing/assets/screenshots/discover.png) | ![跨源搜索](landing/assets/screenshots/search.png) | ![应用详情](landing/assets/screenshots/detail.png) | ![软件源](landing/assets/screenshots/repos.png) |

## 功能介绍

### 四个主界面

1. **发现（Discover）**：聚合人工精选 GitHub 开源仓库、预置软件源与自动发现开源索引，支持分类浏览、刷新换一批与屏蔽列表。
2. **搜索（Search）**：跨已订阅软件源检索 + App Store 官方应用检索（iTunes 接口）；支持用户自定义 `https://` 外部跳转模板（默认为空，支持 `{trackId}`、`{bundleId}`、`{name}`、`{country}` 占位符），安卓端支持检测并优先唤起 Firefox。
3. **软件源（Repos）**：支持多格式源解析（AltStore / SideStore / TrollApps / Feather / ESign / KSign / GBox / Scarlet / PlayCover）、整段文本智能提取（协议链接、裸 GitHub 仓库、`source[...]`、Base64、`IPAFETCH:` 口令、`ipafetch-pack` 配置包）以及 `ipafetch://` 深链与网页参数导入，写入前均弹确认框。
4. **追踪（Tracker）**：Obtainium 式 GitHub Releases 更新追踪（`ETag` 304、15 分钟冷却队列、可选本地 GitHub Token）+ App Store 官方版本追踪；支持将追踪列表导出为标准 AltStore 软件源 JSON 并同步至个人 GitHub Gist。

### 核心特色机制

- **安装前双层防呆**：前端「开源明文 / 第三方源 / 官方加密」三态徽章 + iDroid 沙盒高权限工具预警（Filza、TrollFools、TrollDecrypt、Bootstrap 等）；Android/iOS 双端原生壳下载或接收本地 `.ipa`/`.tipa` 时流式读取 `Info.plist`（XML + `bplist00`）与主 Mach-O 头部，不解压整包，校验 `LC_ENCRYPTION_INFO`/`LC_ENCRYPTION_INFO_64` 的 `cryptid` 与 `ARM64` 架构，放行后自动回写 `bundleId` 与版本号至追踪列表。
- **与 iDroid 及系统生态衔接**：Android 壳接管系统 `.ipa`/`.tipa`（`ACTION_VIEW` / `ACTION_SEND`）并优先直传 `dev.idroid.panel`，支持降级分享与另存至 `Downloads/IPAFetch/`；iOS 无签名壳验壳后唤起系统分享面板交给 `iDroid` 或侧载工具。
- **网络与隐私可控**：首次场景引导与免责认知测验、可选本地 GitHub 下载加速前缀（仅重写 Releases/Raw 直链）、PWA 自动更新。

### 运行形态与部署方式

- **Web PWA**：纯静态单页应用，可直接托管在 GitHub Pages 或任意静态服务器上，支持离线缓存与自动更新。
- **双端轻量原生壳**：Android（Kotlin + WebView）与 iOS/iPadOS（SwiftUI + WKWebView）壳提供同源受控的 `fetchText` 原生直连、流式验壳、深链接收与系统安装移交。
- **可选 `server/` 网关**：Node.js 轻量化服务，提供静态托管、安全 `/api/proxy` 跨域代理以及 `/api/github` 与 `/api/itunes` 缓存接口，适合自建部署。

## 目录结构

- `src/`：React + TypeScript + Tailwind CSS 前端应用。
- `server/`：可选自有服务器轻量化网关，提供静态托管、安全 CORS 代理与 GitHub/iTunes 缓存接口。
- `android/`：Kotlin + Gradle 安卓伴侣壳工程，支持深链、免跨域桥接、返回键逐级拦截与双通道落盘。
- `ios/`：SwiftUI + XcodeGen iOS 与 iPadOS 无签名壳工程，支持全面屏启动页、深链、免跨域桥接与 Swift 单元测试。
- `scripts/`：索引抓取、分段开源 IPA 发现爬虫、`public/source.json` 生成、版本号同步与校验脚本。
- `landing/`：独立纯静态国内宣传官网，含完整 SEO 元信息、Nginx 配置与 Docker 部署套件。

## 本地开发与构建

```bash
npm install
npm run check:version
npm run test:unit
npm run dev
npm run build
npm run test:server
node scripts/generate_self_source.mjs
```

独立宣传官网部署说明见 [landing/DEPLOY.md](landing/DEPLOY.md)，自有服务器网关部署说明见 [DEPLOY_SERVER.md](DEPLOY_SERVER.md)。

## 合规与能力边界

- 仅索引与处理未加密明文 `.ipa` 与 `.tipa` 安装包直链，不托管任何商业安装包文件。
- 内置目录与宣传站仅包含公开合规的开源项目，不预置任何商业砸壳源、盗版源或网络代理工具。
- 第三方软件源、配置包口令与外部检索模板由用户按需主动导入并本地持久化。

## 开源协议 / License

本项目基于 **GNU General Public License v3.0** 协议开源，完整条款详见 [LICENSE](./LICENSE)。
