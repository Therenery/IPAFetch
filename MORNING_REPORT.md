# iDroidHub 早安验收报告

早安！iDroidHub 的 MVP 版本已经全部搭建并验收通过，代码保存在 `F:\__AI__\projects\iDroidHub`，四个里程碑均已独立提交到 Git。

## 1. 本次完成了什么

### 已实现功能
- **项目与数据规范**：确立了种子清单 `data/sources.json` 与自动化索引 `public/data/apps.json` 的字段格式，前端统一使用 TypeScript 严格类型检查。
- **自动抓取脚本**：完成 `scripts/fetch_releases.py`，读取种子清单后并发请求 GitHub 官方接口，自动向前翻查最近 5 个正式 Release，提取 `.ipa` 或 `.tipa` 直链与体积。支持 `GITHUB_TOKEN` 鉴权与单仓库容错缓存，单个仓库出错不会中断全局更新。
- **移动端优先 PWA 前端**：适配手机竖屏、刘海屏、底部安全区，以及浅色与深色模式自动跟随系统，支持添加到主屏幕与离线缓存静态资源。
  - **发现页**：顶部横向筛选胶囊，包含全部、实测可用、近期更新、热门高星、模拟器、实用工具、影音阅读、游戏移植。卡片展示图标、名称、简介、版本、更新时间、Star 数以及 iDroid 兼容状态徽章。
  - **详情抽屉**：点击任意卡片弹出底部抽屉，展示适配备注、更新日志摘要、安装包体积，支持多包切换、一键下载、复制直链与跳转 GitHub Release。下载按钮已通过 `src/lib/idroidScheme.ts` 预留未来唤起 `idroid://install?url=` 的接口。
  - **搜索页**：本地毫秒级模糊匹配名称、简介、仓库名、分类与标签；未命中时提供按钮，直连 GitHub 搜索含 IPA 的开源仓库，并可一键嗅探加入追踪。
  - **自定义追踪页**：参考 Obtainium 体验，粘贴任意 GitHub 链接或 `owner/repo` 即可实时嗅探最新安装包，保存到浏览器本地存储。支持一键检查更新、导出 JSON 备份与导入配置。
- **自动化工作流**：已在 `.github/workflows/` 配好 `update-index.yml` 和 `deploy.yml`。前者每天 UTC 00:00 自动抓取并提交更新，也支持手动点运行；后者在 `main` 分支更新时自动打包并部署到 GitHub Pages。

### 实际抓取结果
本次成功抓取 **14 个** 开源 iOS 项目，**失败 0 个**，全部含有真实的 GitHub Releases 下载直链。

| 分类 | 应用名称 | GitHub 仓库 | 当前版本 | 安装包示例 | 大小 |
| --- | --- | --- | --- | --- | --- |
| 影音阅读 | Kazumi | Predidit/Kazumi | 2.5.0 | Kazumi_ios_2.5.0_no_sign.ipa | 29.2 MB |
| 影音阅读 | Animeko | open-ani/animeko | v6.4.1 | ani-6.4.1.ipa | 46.4 MB |
| 影音阅读 | PiliPlus | bggRGjQaUbCoE/PiliPlus | 2.2.1 | PiliPlus_ios_2.2.1+5655.ipa | 23.9 MB |
| 实用工具 | LiveContainer | LiveContainer/LiveContainer | nightly | LiveContainer+SideStore.ipa | 21.0 MB |
| 模拟器 | PPSSPP | hrydgard/ppsspp | v2.0.1 | PPSSPP-iOS-v2.0.1.ipa | 19.6 MB |
| 游戏移植 | DevilutionX | diasurgical/devilutionX | 1.5.5 | devilutionx-iOS.ipa | 8.2 MB |
| 模拟器 | Provenance | Provenance-Emu/Provenance | alpha | Provenance-iOS-NoExtensions.ipa | 761.2 MB |
| 模拟器 | Delta | rileytestut/Delta | v1.6 | Delta_1_6.ipa | 83.7 MB |
| 实用工具 | Feather | khcrysalis/Feather | v2.10.1 | Feather.ipa | 13.5 MB |
| 影音阅读 | Aidoku | Aidoku/Aidoku | v0.9.1 | Aidoku.ipa | 14.3 MB |
| 实用工具 | iTorrent | XITRIX/iTorrent | v2.3.0-1 | iTorrent.ipa | 23.9 MB |
| 游戏移植 | PojavLauncher | PojavLauncherTeam/PojavLauncher_iOS | v2.2 | net.kdt.pojavlauncher-2.2-ios.ipa | 103.2 MB |
| 游戏移植 | Moonlight | moonlight-stream/moonlight-ios | v0.9.2 | Moonlight_0_9_2.ipa | 2.0 MB |
| 实用工具 | TrollSpeed | Lessica/TrollSpeed | v2.0-13 | TrollSpeed+AppIntents16_2.0-13.tipa | 0.4 MB |

### 自动验收结果
- 执行 `npm run build`，TypeScript 与 Vite 全部零报错通过，生成了 `dist/manifest.webmanifest`、`dist/sw.js` 和 `dist/data/apps.json`。
- 启动本地预览并用无头 Chrome 按 390×844 手机竖屏实际点击测试：首页正常展示应用列表，点击模拟器分类正确筛选，打开 PPSSPP 详情抽屉可见真实 `.ipa` 直链与复制按钮，搜索页命中本地与显示 GitHub 搜索入口正常，追踪页实测嗅探 `SideStore/SideStore` 成功抓到 `nightly` 版本的 `SideStore.ipa` 并存入本地存储，控制台与页面报错均为 0。

### 自主决策记录
- Tailwind CSS 选用稳定的 v3.4 版本，避免 v4 插件兼容性问题。
- 种子清单从 14 个经实测存在未加密 `.ipa` 或 `.tipa` 的活跃仓库中筛选，涵盖模拟器、实用工具、影音阅读、游戏移植四类。
- 抓取脚本加入 5 线程并发与 3 次重试，实测在本地代理环境下 14 秒即可全部抓完。
- 图标自动生成为圆角渐变矢量图与 180、192、512 像素 PNG，避免 PWA 清单缺少图标告警。
- 本地安装依赖时默认官方源连接较慢且曾中断，已切换 npmmirror 并重新生成干净的 `package-lock.json` 确保后续 GitHub Actions 执行 `npm ci` 正常。

## 2. 起床后怎么立刻在电脑上看效果

打开 PowerShell，复制粘贴下面两行命令并回车：

```powershell
cd F:\__AI__\projects\iDroidHub
npm run preview
```

命令行会显示一个 `http://localhost:4173/` 开头的地址，按住 `Ctrl` 点击打开即可。建议按 `F12` 再点手机图标切到竖屏模式浏览，体验最接近 iDroid 实机。看完了在命令行按 `Ctrl + C` 停止即可。

## 3. 推送到 GitHub 并开启免费 GitHub Pages

1. 打开浏览器登录 GitHub，点击右上角加号，选择 **New repository**。
2. 仓库名填 `iDroidHub`，可见性选 **Public**，不要勾选创建 README，直接点 **Create repository**。
3. 回到 PowerShell，进入项目目录并推送代码，把下面的 `你的用户名` 换成你的 GitHub 账号名：

```powershell
cd F:\__AI__\projects\iDroidHub
git remote add origin https://github.com/你的用户名/iDroidHub.git
git push -u origin main
```

4. 在 GitHub 网页打开刚创建的 `iDroidHub` 仓库，点上方 **Settings**，左侧栏点 **Pages**。
5. 在 **Build and deployment** 下的 **Source** 下拉框里，选择 **GitHub Actions**。
6. 等大约 1 到 2 分钟，切到上方 **Actions** 页面看到 `Deploy to GitHub Pages` 变绿后，回到 **Settings → Pages** 就能看到你的专属免费网址，手机和 iDroid 打开就能用，还可以点浏览器菜单「添加到主屏幕」。
7. 如果希望每天自动更新索引能顺利提交，再去 **Settings → Actions → General** 最下面找到 **Workflow permissions**，勾选 **Read and write permissions** 并保存。

## 4. 未来怎么往目录里加新开源 App

只需要编辑一个文件：`data/sources.json`。

1. 用记事本或 VS Code 打开 `F:\__AI__\projects\iDroidHub\data\sources.json`。
2. 在最后一个 `}` 后面加一个英文逗号 `,`，另起一行贴入下面这段模板并替换成新应用信息：

```json
  {
    "id": "sidestore",
    "name": "SideStore",
    "repo": "SideStore/SideStore",
    "category": "实用工具",
    "compatibility": "untested",
    "compatNotes": "这里写针对 iDroid 的简短适配说明。",
    "tags": ["侧载", "工具"],
    "assetRegex": "(?i)\\.ipa$"
  }
```

字段含义：
- `id`：全小写英文唯一编号，不要和其他条目重复。
- `name`：界面上显示的应用名字。
- `repo`：GitHub 仓库短名，格式是 `作者/仓库名`。
- `category`：可选 `模拟器`、`实用工具`、`影音阅读`、`游戏移植`。
- `compatibility`：可选 `verified` 实测可用、`playable` 基本可用、`issues` 存在异常、`untested` 待测。
- `assetRegex`：筛选安装包文件名的正则，默认保留 `(?i)\\.ipa$` 匹配所有 ipa；如果只收 tipa 改为 `(?i)\\.tipa$`。

3. 保存后推送到 GitHub，去 Actions 页面手动点一次 `Update Apps Index` 的 **Run workflow**，网站几分钟内就会自动刷新出这个新应用。

如果想先在自己电脑上立刻看到新加的应用，在 PowerShell 里执行：

```powershell
cd F:\__AI__\projects\iDroidHub
python scripts/fetch_releases.py
npm run build
npm run preview
```
