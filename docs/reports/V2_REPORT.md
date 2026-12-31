# IPAFetch V2 验收报告

项目已完成 V2 迭代，目录仍保留在 `F:\__AI__\projects\iDroidHub` 以保证终端环境不断开，但应用名称、页面标题、PWA 安装信息与文档已全部更新为 **IPAFetch**，并完成 4 个里程碑的独立 Git 提交。

## 1. V2 新增功能

- **全局更名与多场景定位**：统一更名为 IPAFetch，定位升级为去中心化 IPA 追踪与软件源聚合器，同时面向 iDroid、PlayCover、TrollStore 与常规侧载用户。保留 iDroid 兼容状态徽章，同时在卡片上新增适用平台小标签。
- **标准 AltStore / SideStore JSON 软件源聚合**：
  - 底部导航扩展为 4 个标签：发现、搜索、软件源、追踪。
  - 新增预置精选源离线静态索引 `public/data/repo_apps.json`，由 GitHub Actions 每天定时抓取生成，浏览器打开即用且无跨域报错。
  - 支持用户粘贴任意外部 AltStore JSON 源 URL 并订阅，持久化保存到浏览器本地。请求策略先尝试直连，遇到跨域拦截时自动切换代理通道，均失败时给出清晰中文提示。
  - 详情抽屉统一兼容 GitHub 应用、自定义追踪项与软件源应用，支持浏览与切换历史版本列表、查看安装包体积、一键下载与复制直链。
- **跨源统一搜索与外部跳转模板**：搜索页同时检索 GitHub 精选清单、已启用的预置与自定义软件源以及我的追踪列表，并在结果卡片标注来源徽章。页面底部新增外部扩展搜索模板，允许用户自定义含 `{query}` 占位符的纯前端跳转链接。
- **V2 完整备份**：追踪页的导出与导入已升级为 `ipafetch-backup.json`，一次性备份自定义追踪、自定义软件源与外部搜索模板，同时兼容读取 V1 旧版备份文件。

## 2. 本次抓取数据统计

### GitHub 精选开源项目：成功 16 / 16，失败 0
| 分类 | 应用 | 仓库 | 版本 | 大小 |
| --- | --- | --- | --- | --- |
| 影音阅读 | Kazumi | Predidit/Kazumi | 2.5.0 | 29.2 MB |
| 影音阅读 | Animeko | open-ani/animeko | v6.4.1 | 46.4 MB |
| 影音阅读 | PiliPlus | bggRGjQaUbCoE/PiliPlus | 2.2.1 | 23.9 MB |
| 影音阅读 | Aidoku | Aidoku/Aidoku | v0.9.1 | 14.3 MB |
| 影音阅读 | Yattee | yattee/yattee | 2.0.0-beta.278 | 新增 |
| 模拟器 | PPSSPP | hrydgard/ppsspp | v2.0.1 | 19.6 MB |
| 模拟器 | Delta | rileytestut/Delta | v1.6 | 83.7 MB |
| 模拟器 | Provenance | Provenance-Emu/Provenance | alpha | 761.2 MB |
| 游戏移植 | DevilutionX | diasurgical/devilutionX | 1.5.5 | 8.2 MB |
| 游戏移植 | PojavLauncher | PojavLauncherTeam/PojavLauncher_iOS | v2.2 | 103.2 MB |
| 实用工具 | UTM | utmapp/UTM | v5.0.9-2 | 新增 |
| 实用工具 | Hiddify | hiddify/hiddify-app | v6.1.0 | 新增 |
| 实用工具 | Feather | khcrysalis/Feather | v2.10.1 | 13.5 MB |
| 实用工具 | iTorrent | XITRIX/iTorrent | v2.3.0-1 | 23.9 MB |
| 实用工具 | LiveContainer | LiveContainer/LiveContainer | nightly | 21.0 MB |
| 实用工具 | TrollSpeed | Lessica/TrollSpeed | v2.0-13 | 0.4 MB |

### 预置 AltStore JSON 软件源：成功 4 / 4，共 35 款应用
| 源名称 | 应用数 | 地址 |
| --- | --- | --- |
| SideStore Team Picks | 23 | https://community-apps.sidestore.io/sidecommunity.json |
| AltStore | 6 | https://apps.altstore.io/ |
| Provenance Emulator | 4 | https://provenance-emu.com/apps.json |
| UTM Repository | 2 | https://alt.getutm.app |

## 3. 发现并修复的 V1 隐患清单

- **`package-lock.json` 镜像源锁死问题**：原文件含有 1 处 `npmmirror` 地址且缺失大量官方校验信息，已通过官方源 `https://registry.npmjs.org/` 重新生成。校验结果：`npmmirror` 出现次数 **0**，全部 **460** 个依赖均指向官方源，同时移除了误写入 `dependencies` 的 `csstype`。
- **移除停更远古包并扩充活跃项目**：移除了停留在 2015 年的 Moonlight v0.9.2，补充了 UTM、Yattee、Hiddify 三个活跃开源项目。
- **修复过短简介**：为 `data/sources.json` 新增 `customDescription` 字段并更新抓取脚本逻辑。`PiliPlus` 简介已从单调的 `PiliPlus` 修复为「使用 Flutter 编写的开源第三方 B 站客户端，支持弹幕、动态与离线缓存。」
- **发现页默认排序优化**：将默认排序改为兼容可用度优先，确保 `verified` 排在最前、`issues` 排在最后。实测首屏前 4 张卡片为 Kazumi、Animeko、PPSSPP、DevilutionX，均无异常徽章。
- **桌面端横向筛选胶囊滚轮支持**：新增纵向鼠标滚轮转横向滚动，并增加左右柔和渐隐提示与桌面端快捷滚动箭头，移动端触控滑动保持顺滑。
- **构建类型修复**：修复了 `SearchTab.tsx` 中未使用的 `ChevronDown` 导入与 `ES2020` 目标不支持 `replaceAll` 的报错，最终 `npm run build` 零报错通过。

## 4. 双视口自动验收结果

- **移动端 390×844**：标题与品牌已更新为 IPAFetch，无旧品牌残留；首页 16 张卡片且前 4 张无异常；软件源页正常列出 4 个预置源并能打开真实 `.ipa` 详情抽屉；成功导入外部源 `https://raw.githubusercontent.com/khcrysalis/Feather/main/app-repo.json` 并写入本地存储；跨源搜索同时命中 `GitHub 精选` 与 `SideStore Team Picks` 徽章，外部搜索模板区正常展示。
- **桌面端 1280×800**：首页与软件源、搜索检查全部通过；筛选胶囊滚轮测试从 `scrollLeft=0` 顺利滚至 `148`，分类切换正常。
- **稳定性**：全程控制台报错 **0**，未捕获页面异常 **0**。

## 5. 本地预览

打开 PowerShell 运行：

```powershell
cd F:\__AI__\projects\iDroidHub
npm run preview
```

浏览器打开终端提示的 `http://localhost:4173/` 即可查看。

## 6. 推送到新建 GitHub 仓库 `IPAFetch` 并开启免费 GitHub Pages

1. 打开浏览器登录 GitHub，新建仓库名为 `IPAFetch` 的 **Public** 公开仓库，不要勾选生成 README。
2. 在 PowerShell 运行下面命令，将 `你的用户名` 替换为你的 GitHub 账号名：

```powershell
cd F:\__AI__\projects\iDroidHub
git remote add origin https://github.com/你的用户名/IPAFetch.git
git push -u origin main
```

3. 打开 GitHub 网页进入 `IPAFetch` 仓库，点 **Settings → Pages**，在 **Source** 下拉菜单选择 **GitHub Actions**。
4. 再点 **Settings → Actions → General**，在页面底部 **Workflow permissions** 选择 **Read and write permissions** 并保存，这样每天的定时抓取才能自动提交双索引文件。
5. 等 **Actions** 里的 `Deploy to GitHub Pages` 变绿后，回到 **Settings → Pages** 就能看到免费访问网址，用手机或 iDroid 打开即可添加到主屏幕使用。

## 7. 自主决策记录

- 预置软件源选用 SideStore 社区源、AltStore 官方源、Provenance 官方源与 UTM 官方源，均经实测返回 HTTP 200 且完全合规开源。
- 自定义外部源的 CORS 回退代理默认配置 `corsproxy.io` 与 `api.allorigins.win`，浏览器直连失败时按顺序尝试，均失败时展示中文报错提示。
- 为兼容 V1 老用户本地已保存的追踪数据，`src/lib/storage.ts` 内部仍沿用旧键名 `idroidhub_tracked_v1` 读取历史追踪列表，新数据使用 `ipafetch_custom_repos_v1` 与 `ipafetch_search_templates_v1`。
- 本地文件夹路径按要求暂维持 `F:\__AI__\projects\iDroidHub`，避免中断当前会话。
