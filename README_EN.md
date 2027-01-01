[中文](README.md) | English

# IPAFetch

> Cross-platform IPA discovery, version tracker, and multi-source aggregator (PWA + lightweight Android/iOS native shells), unrelated to the older `drewg233/ipafetch` project.

Client-side IPA discovery, release tracking, and multi-source aggregation tool (PWA + lightweight Android/iOS native shells) for iDroid, TrollStore, SideStore, AltStore, and PlayCover users. Zero paid backend required, and no third-party installer packages are hosted.

## Live URLs & Downloads

- Landing page & download center: `https://ipafetch.zhangxz.cn/`
- Web app (GitHub Pages mirror): `https://therenery.github.io/IPAFetch/`
- Latest Release: `https://github.com/Therenery/IPAFetch/releases/latest`
- Android companion shell: `https://github.com/Therenery/IPAFetch/releases/download/v0.6.6/IPAFetch-android-v0.6.6.apk`
- iOS & iPadOS unsigned shell: `https://github.com/Therenery/IPAFetch/releases/download/v0.6.6/IPAFetch-unsigned-v0.6.6.ipa`
- Web static bundle: `https://github.com/Therenery/IPAFetch/releases/download/v0.6.6/IPAFetch-web-v0.6.6.zip`

The Android and iOS native shells load `https://therenery.github.io/IPAFetch/` by default; users can switch to a self-hosted site or gateway inside app settings.

### Platform Installation Guide

- **Inside iDroid container (all-in-one)**: Install the official `iDroid Assistant` in iDroid first, then install the **IPAFetch iOS build**. After downloading a package, IPAFetch runs streaming inspection and opens the system share sheet—select `iDroid` to install and sync the version back to Tracker.
- **Android desktop companion**: Install the **Android APK**. It automatically detects `dev.idroid.panel`, aggregates sources, runs streaming Mach-O inspection, and hands off packages in one tap.
- **iOS & iPadOS devices**: Download the unsigned **IPA** and install it via TrollStore, SideStore, AltStore, LiveContainer, or Feather.

### Screenshots

| Discover | Cross-Source Search | App Details & Guard | Repository Manager |
| :---: | :---: | :---: | :---: |
| ![Discover](landing/assets/screenshots/discover.png) | ![Search](landing/assets/screenshots/search.png) | ![App Details](landing/assets/screenshots/detail.png) | ![Sources](landing/assets/screenshots/repos.png) |

## Features

### Four Main Views

1. **Discover**: Aggregates curated GitHub open-source repositories, preset repositories, and an auto-discovered open-source index, with category browsing, shuffle refresh, and a blocklist.
2. **Search**: Searches across subscribed repositories alongside official App Store lookups (iTunes API). Supports user-defined `https://` external URL templates (empty by default, with `{trackId}`, `{bundleId}`, `{name}`, and `{country}` placeholders). On Android, it detects and can prioritize launching Firefox.
3. **Repos**: Parses multiple source formats (AltStore / SideStore / TrollApps / Feather / ESign / KSign / GBox / Scarlet / PlayCover), extracts sources from free-form text (scheme links, bare GitHub repos, `source[...]`, Base64, `IPAFETCH:` codes, and `ipafetch-pack` bundles), and handles `ipafetch://` deep links and query parameters. Every import requires user confirmation before saving.
4. **Tracker**: Obtainium-style GitHub Releases tracking (`ETag` 304 conditional requests, 15-minute cooldown queue, optional local GitHub token) plus official App Store version tracking. Exports tracked items as a standard AltStore repository JSON and syncs to a personal GitHub Gist.

### Core Mechanisms

- **Two-layer pre-install guard**: Frontend three-state badges (`Open Source / Plaintext`, `Third-party Source`, `Official Encrypted`) plus iDroid sandbox privilege warnings for tools like Filza, TrollFools, TrollDecrypt, and Bootstrap. Both Android and iOS native shells stream-read `Info.plist` (XML and `bplist00`) and the main Mach-O header without extracting the full archive, verify `cryptid` in `LC_ENCRYPTION_INFO`/`LC_ENCRYPTION_INFO_64` and `ARM64` architecture, and write `bundleId` and version back to Tracker when allowed.
- **iDroid & OS integration**: The Android shell handles system `.ipa`/`.tipa` intents (`ACTION_VIEW` / `ACTION_SEND`), prefers direct handoff to `dev.idroid.panel`, falls back to system sharing, and offers saving to `Downloads/IPAFetch/`. The unsigned iOS shell opens the system share sheet after inspection for `iDroid` or sideloading tools.
- **Controllable networking & privacy**: First-run scenario onboarding and disclaimer check, optional local GitHub download acceleration prefix (rewriting only Releases/Raw URLs), and automatic PWA updates.

### Runtime & Deployment Modes

- **Web PWA**: Pure static single-page app deployable to GitHub Pages or any static host, with offline caching and automatic updates.
- **Lightweight Android & iOS native shells**: Kotlin + WebView and SwiftUI + WKWebView wrappers providing origin-restricted `fetchText` native requests, streaming package inspection, deep links, and OS install handoff.
- **Optional `server/` gateway**: Lightweight Node.js server offering static hosting, a hardened `/api/proxy` CORS proxy, and cached `/api/github` and `/api/itunes` endpoints for self-hosting.

## Project Structure

- `src/`: React + TypeScript + Tailwind CSS frontend application.
- `server/`: Optional self-hosted Node.js gateway with static hosting, hardened CORS proxy, and GitHub/iTunes caching.
- `android/`: Kotlin + Gradle Android companion shell with deep links, origin-checked native bridge, layered back navigation, and dual-channel saving.
- `ios/`: SwiftUI + XcodeGen unsigned iOS/iPadOS shell with launch screen, deep links, origin-checked native bridge, and Swift unit tests.
- `scripts/`: Index fetchers, open-source IPA discovery crawler, `public/source.json` generator, and version sync/check script.
- `landing/`: Standalone static landing site with SEO metadata, Nginx configuration, and Docker setup.

## Local Development & Build

```bash
npm install
npm run check:version
npm run test:unit
npm run dev
npm run build
npm run test:server
node scripts/generate_self_source.mjs
```

See [landing/DEPLOY.md](landing/DEPLOY.md) for landing page deployment and [DEPLOY_SERVER.md](DEPLOY_SERVER.md) for self-hosted gateway deployment.

## Compliance & Boundaries

- Indexes and processes unencrypted `.ipa` and `.tipa` direct links only; no commercial installer packages are hosted.
- Built-in catalogs and the landing page contain only public open-source projects, with no preset cracked/decrypted sources or proxy tools.
- Third-party repositories, pack codes, and external search templates are imported explicitly by the user and stored locally.

## License

Released under the **GNU General Public License v3.0**. See [LICENSE](./LICENSE) for full terms.
