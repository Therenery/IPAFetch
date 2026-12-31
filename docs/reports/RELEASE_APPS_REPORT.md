# IPAFetch v0.5.0 多端安装包与自举使用报告

IPAFetch 已完成 **v0.5.0** 多端自动发版，并成功把自身无签名 `.ipa` 纳入目录索引，实现应用内直接下载更新的自举使用方式。

## 1. v0.5.0 官方下载直链

- **Release 总览页**：https://github.com/Therenery/IPAFetch/releases/tag/v0.5.0
- **安卓伴侣壳 APK，固定发布签名**：https://github.com/Therenery/IPAFetch/releases/download/v0.5.0/IPAFetch-android-v0.5.0.apk
  - 体积：2.62 MB，2,752,095 字节。后续新版本可直接在原 App 上覆盖安装。
- **iOS / iDroid 无签名壳 IPA**：https://github.com/Therenery/IPAFetch/releases/download/v0.5.0/IPAFetch-unsigned-v0.5.0.ipa
  - 体积：73.7 KB，75,448 字节。支持 iOS 15.0 及以上、iDroid 与巨魔环境。
- **Web 纯静态部署包 ZIP**：https://github.com/Therenery/IPAFetch/releases/download/v0.5.0/IPAFetch-web-v0.5.0.zip
  - 体积：168.4 KB，172,471 字节。解压即可放到任意静态网站托管。
- **在线网页版**：https://therenery.github.io/IPAFetch/

## 2. 安卓手机安装 `IPAFetch-android-v0.5.0.apk` 并联动 iDroid

1. 在安卓手机下载 `IPAFetch-android-v0.5.0.apk` 并点击安装，系统提示允许安装未知来源应用时点允许。
2. 打开 IPAFetch 后，页面会自动加载最新开源目录与软件源聚合流。
3. 找到想装的应用，点击卡片进入详情抽屉，此时主按钮会自动变为 **下载并交给 iDroid 安装**，普通开源应用与商业 App 碰撞直下卡片都会启用此按钮。
4. 点击下载后，按钮下方会出现实时百分比进度条；下载完成后会自动弹出安卓系统打开方式面板，选择 **iDroid** 即可直接进入导入安装流程。
5. 旧包自动清理：缓存超过 24 小时或保留超过 3 个旧包时会自动删除，避免占满手机空间。

### 如何在 App 内切换自定义服务器域名或指定直达包名
1. 点击屏幕右上角偏下的半透明 **齿轮按钮**。
2. 在弹窗中把 **服务器地址** 改为你自己的域名，例如 `https://【填你的域名，例如 ipa.example.com】`，点击 **保存并刷新**。
3. 可选：在 **指定目标包名** 栏填入 iDroid 的安卓包名，填写后下载完会直接唤起目标 App；留空则继续使用系统选择器。
4. 随时可以点击 **恢复默认** 切回 GitHub Pages 官方地址。

## 3. 在 iDroid 或巨魔商店安装 `IPAFetch-unsigned-v0.5.0.ipa` 自举更新

1. 打开 `iDroid`、TrollStore 巨魔商店或自签名侧载工具，导入 `IPAFetch-unsigned-v0.5.0.ipa` 安装。
2. 打开应用后，右上角偏下的齿轮按钮同样支持切换自定义服务器域名。
3. 以后每次发布新版本，直接在 IPAFetch 自身首页或搜索里搜 **IPAFetch**，就能看到最新版无签名 IPA 直链；点击下载后会拉起系统分享面板，直接转交 iDroid 或巨魔覆盖更新。

## 4. 未来怎么发布新版本

例如以后想发布 `v0.6.0`，只需在电脑项目根目录执行下面几步：

```powershell
cd F:\__AI__\projects\iDroidHub
git tag v0.6.0
git push origin v0.6.0
```

推送标签后，GitHub Actions 会自动在云端同时编译：
- Web 纯静态 ZIP 包
- 使用固定密钥签名的安卓 APK
- 使用 XcodeGen 无签名编译的 iOS IPA

大约 2 到 3 分钟后，GitHub Releases 页面就会自动挂出 `v0.6.0` 三份安装包，每天的定时抓取也会自动把新版 IPAFetch 同步到目录里。

## 5. 云端构建与验证摘要

- `release-apps.yml` 工作流 `50578435596` 全部 5 个任务一次跑绿：`meta` 5 秒、`build-web` 17 秒、`build-ios` 45 秒、`build-android` 1 分 56 秒、`publish-release` 8 秒。
- 固定安卓发布签名已通过 `gh secret set` 写入仓库 4 个加密 Secrets，临时密钥文件已立即销毁，未写入 Git。
- 碰撞排序已升级为高版本优先，实测 `Delta` 首位自动选中 `GitHub 精选 v1.6`，排在 `AltStore 1.4.2` 之前。
- 已将 `Therenery/IPAFetch` 写入 `data/sources.json`，本地刷新索引确认 16 个开源项目全部抓取成功，且已收录 `IPAFetch-unsigned-v0.5.0.ipa` 下载直链。
