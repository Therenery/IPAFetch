# IPAFetch 上线与使用手册

恭喜，**IPAFetch** 已成功部署到公网并完成实测验收，手机和电脑现在都能直接打开使用。

## 1. 公网访问地址

- **在线应用网址**：https://therenery.github.io/IPAFetch/
- **GitHub 开源仓库**：https://github.com/Therenery/IPAFetch
- **当前版本**：v0.3.0
- **已配置自动化**：每天 UTC 00:00 自动抓取最新开源版本与 AltStore 软件源，代码推送到 `main` 分支后自动打包发布。

## 2. 线上验收结果

- GitHub Actions 工作流 `Deploy to GitHub Pages` 构建与部署均已一次跑绿。
- 公网首页、`data/apps.json`、`data/repo_apps.json`、`manifest.webmanifest`、`sw.js` 全部返回 HTTP 200。
- 无头 Chrome 按 390×844 手机竖屏实测公网地址：首页应用卡片、右上角「使用指南」弹窗、多端快捷唤起安装链接、软件源页 4 个预置源、跨源搜索均正常工作。
- 全程 404 错误 **0**，控制台报错 **0**，页面异常 **0**。

## 3. 怎么把网址添加到手机主屏幕当独立 App 用

### iPhone 或 iDroid 内置 Safari
1. 打开 Safari，访问 `https://therenery.github.io/IPAFetch/`。
2. 点击屏幕底部中间的分享图标，是一个方块向上带箭头。
3. 向下滑动菜单，点选 **添加到主屏幕**，再点右上角 **添加**。
4. 返回桌面即可看到 IPAFetch 图标，点击后全屏打开，体验接近原生应用。

### Android 手机浏览器
1. 打开 Chrome 或 Edge，访问 `https://therenery.github.io/IPAFetch/`。
2. 点击右上角菜单图标。
3. 选择 **安装应用** 或 **添加到主屏幕**，确认后即可在桌面打开。

### 以后网站更新了怎么刷新
- 应用已启用 PWA 更新提示，每次我们发布新版本后，再次打开页面时底部导航栏上方会出现提示条「发现 IPAFetch 新版本，点击立即刷新」。
- 你也可以点击首页右上角 **使用指南**，滑到最底部点 **手动检查更新**。

## 4. 怎么给网站加新软件或新软件源

### 新增 GitHub 开源 App
1. 打开仓库中的 `data/sources.json` 文件，点击右上角铅笔图标进入网页编辑。
2. 在最后一个 `}` 后面加英文逗号 `,`，贴入下面模板并替换信息：

```json
  {
    "id": "sidestore",
    "name": "SideStore",
    "repo": "SideStore/SideStore",
    "category": "实用工具",
    "compatibility": "untested",
    "compatNotes": "这里写针对 iDroid 的简短适配说明。",
    "customDescription": "这里写一句话中文简介。",
    "platforms": ["iDroid", "侧载"],
    "tags": ["侧载", "工具"],
    "assetRegex": "(?i)\\.ipa$"
  }
```

3. 点击 **Commit changes** 保存提交。

### 新增预置 AltStore JSON 软件源
1. 打开仓库中的 `data/alt_sources.json`，点击铅笔图标编辑。
2. 在列表末尾追加一条包含 `id`、`name`、`url`、`description`、`homepage`、`tags` 的记录并保存。
3. 如果只是自己临时使用，不用改仓库代码，直接在网页端打开 **软件源** 标签，粘贴源 URL 点击 **添加源** 即可。

## 5. 怎么手动触发一次全量抓取更新

1. 打开 `https://github.com/Therenery/IPAFetch`，点击顶部 **Actions**。
2. 左侧栏选中 **Update Apps & Repos Index**。
3. 点击右侧 **Run workflow** 按钮，再点一次绿色的 **Run workflow**。
4. 等待约 1 分钟任务变绿，若数据有变化，机器人会自动提交并触发网站重新部署，稍后刷新网页即可看到最新版本。

## 6. 本轮 V3 完成内容汇总

- 启用 `vite-plugin-pwa` 的 `prompt` 可控更新模式，增加底部悬浮刷新条与手动检查更新按钮。
- 新增 **使用指南与关于** 弹窗，覆盖四标签说明、iDroid、TrollStore、SideStore、AltStore、PlayCover 四类设备安装指引、进阶源管理说明、版本号与构建时间、以及真实开源仓库外链。
- 详情抽屉底部新增可折叠的 **快捷唤起安装** 区，包含经 `encodeURIComponent` 编码的巨魔直装、SideStore、AltStore 一键唤起链接。
- 通过本机 `gh` CLI 自动创建公开仓库 `Therenery/IPAFetch`、开启 Actions 读写权限、开启 GitHub Pages 工作流部署并完成公网实测。
