# IPAFetch

去中心化 IPA 追踪与全生态软件源聚合器，面向 **iDroid**、**TrollStore**、**SideStore**、**AltStore** 与 **PlayCover** 用户。项目采用纯静态前端 PWA 加双端轻量原生壳架构，零付费后端依赖，不托管任何商业安装包文件。

## 在线地址与下载

- 官网与下载中心：`https://ipafetch.zhangxz.cn/`
- 备用在线网页版（GitHub Pages）：`https://therenery.github.io/IPAFetch/`
- 最新 Release：`https://github.com/Therenery/IPAFetch/releases/latest`
- 安卓伴侣壳：`https://github.com/Therenery/IPAFetch/releases/download/v0.6.5/IPAFetch-android-v0.6.5.apk`
- iOS 与 iPadOS 无签名壳：`https://github.com/Therenery/IPAFetch/releases/download/v0.6.5/IPAFetch-unsigned-v0.6.5.ipa`
- Web 纯静态包：`https://github.com/Therenery/IPAFetch/releases/download/v0.6.5/IPAFetch-web-v0.6.5.zip`

### 平台安装分流指引

- **iDroid 容器内路线**，推荐一站式体验：先在 iDroid 中安装官方 `iDroid Assistant`，再安装 **IPAFetch iOS 版**；搜包下载后自动完成流式验壳并弹出系统分享面板，选 `iDroid` 即可安装并自动回写追踪。
- **安卓桌面端路线**：安装 **Android APK** 伴侣壳，自动识别本机已安装的 `dev.idroid.panel`，内置源聚合与流式 Mach-O 验壳，下载后一键直传安装。
- **iOS 与 iPadOS 真机用户**：下载 **IPA** 安装包，配合 TrollStore、SideStore、AltStore、LiveContainer 或 Feather 使用。

### 界面预览

| 发现页 | 跨源搜索 | 应用详情与防呆 | 软件源管理 |
| :---: | :---: | :---: | :---: |
| ![发现页](landing/assets/screenshots/discover.png) | ![跨源搜索](landing/assets/screenshots/search.png) | ![应用详情](landing/assets/screenshots/detail.png) | ![软件源](landing/assets/screenshots/repos.png) |

## 核心特性

- **多源聚合与动态发现**：统一聚合人工精选 GitHub 开源仓库、预置 AltStore 源、自动发现开源索引及用户自定义外部源，支持每次点击刷新动态轮换前排内容。
- **全生态软件源免跨域直连**：Android 与 iOS 原生壳提供安全 `fetchText` 异步拉取桥接，绕开浏览器跨域拦截；统一解析 AltStore v1/v2、SideStore、TrollApps、Feather、ESign、KSign、GBox、Scarlet 分类格式及 PlayCover 列表格式。
- **万能整段文本提取**：可从夹杂中文说明与换行的分享文本中提取 `altstore://`、`sidestore://`、`trollapps://`、`feather://`、`scarlet://`、`esign://`、`ksign://`、`gbox://`、`ipafetch://` 协议链接、`source[...]` 口令、`IPAFETCH:` 紧凑口令、Base64 源列表及裸露 GitHub 仓库地址。
- **`ipafetch://` 一键深链与安全确认**：支持 `ipafetch://subscribe?url=...`、`ipafetch://import?key=...`、`ipafetch://add-repo?url=...` 与同名网页查询参数；所有深链与剪贴板导入在写入本地前均会弹出确认框。
- **Obtainium 式防限流追踪**：支持单条查新、15 分钟冷却队列、`ETag` 304 条件请求与可选本地 GitHub Token。
- **详情页与追踪页下拉刷新**：发现页、追踪订阅页以及应用与更新详情弹窗均统一使用无锁死阻尼下拉刷新，支持连续多次触发；追踪页下拉会强制检查全部订阅并复用 `ETag` 304 条件请求与限流保护。
- **逐级返回栈与双击防误退**：前端统一协调关闭弹窗、返回子视图与切换首页；安卓端拦截系统返回键并在首页根部启用 2 秒内双击退出提示。
- **双层未加密与架构防呆**：前端按真实来源诚实标注「开源明文」「第三方源」「官方加密」三态徽章；Android 与 iOS 双端原生壳在移交或分享前均会流式读取压缩包内的 `Info.plist` 与主程序 Mach-O 头部，不解压整包，校验 `LC_ENCRYPTION_INFO` 与 `LC_ENCRYPTION_INFO_64` 的 `cryptid` 与 `ARM64` 架构并弹出防呆确认，同时自动回写包名与版本号至追踪列表。
- **全系统本地 IPA 中转与官方版本追踪**：安卓端注册 `.ipa / .tipa` 系统 `ACTION_VIEW` 与 `ACTION_SEND` 接收并提供「导入本地 IPA」按钮，自动识别 `dev.idroid.panel` 并规避 `SendActivity` 选择冲突；双端验壳放行后均自动回调 `bundleId` 与版本号回写至 App Store 官方追踪列表。支持用户自定义 `https://` 占位符外部跳转模板，默认为空，并支持检测 Firefox 进行外跳引导。
- **客户端可选 GitHub 下载加速**：静态索引始终保留纯净 GitHub 直链；用户可在「网络与下载设置」中按需开启并填写自定义 `https://` 加速前缀，仅重写 GitHub Releases 与 Raw 直链，关闭即恢复直连。
- **iDroid 双通道落盘与沙盒预警**：安卓伴侣壳优先尝试移交 `dev.idroid.panel` 导入，异常时降级至共享与选择器，同时提供保存至系统 `Downloads/IPAFetch/` 的次级按钮；对依赖系统级权限或注入的工具在 iDroid 环境下给出琥珀色预警。
- **PWA 自动更新**：前端启用 `autoUpdate` 与新版 Service Worker 自动接管重载，确保网页版及时同步最新版本。

## 目录结构

- `src/`：React + TypeScript + Tailwind CSS 前端应用。
- `server/`：可选自有服务器轻量化网关，提供静态托管、安全 CORS 代理与 GitHub/iTunes 缓存接口。
- `android/`：Kotlin + Gradle 安卓伴侣壳工程，支持深链、免跨域桥接、返回键逐级拦截与双通道落盘。
- `ios/`：SwiftUI + XcodeGen iOS 与 iPadOS 无签名壳工程，支持全面屏启动页、深链与免跨域桥接。
- `scripts/`：索引抓取、分段开源 IPA 发现爬虫、`public/source.json` 生成与同步脚本。
- `landing/`：独立纯静态国内宣传官网，含完整 SEO 元信息、Nginx 配置与 Docker 部署套件。

## 本地开发与构建

```bash
npm install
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
