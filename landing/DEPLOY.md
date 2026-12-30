# IPAFetch 宣传与高速下载站部署指南

本目录为独立纯静态官网，零海外慢速 CDN 依赖，改配置、放截图与换安装包均通过目录挂载完成，无需重建镜像。

## 1. 填写站点配置

编辑 `landing/site.config.json`：
- `domain`：正式域名，例如 `ipa.example.com`。
- `icpNumber` / `policeNumber`：备案号，留空时页脚自动隐藏。
- `webAppUrl`：在线网页版地址，默认指向 GitHub Pages，如有自建站可替换。
- `contactEmail` / `contactUrl`：可选联系方式，留空自动隐藏。
- `analytics.cloudflareToken`：可选 Cloudflare Web Analytics Token，留空不加载任何外部统计脚本。
- `analytics.umamiScriptUrl` / `analytics.umamiWebsiteId`：可选自建 Umami 统计地址与站点 ID（仅支持 `https://`），留空零外部请求。

同步将 `index.html` 内的 `canonical`、`og:url` 与 `robots.txt`、`sitemap.xml` 替换为正式域名。

## 2. 放入安装包或自动同步

自动拉取最新 Release 到 `downloads/` 并生成 `release.json` 校验信息：

```bash
cd landing
chmod +x scripts/sync-release.sh
./scripts/sync-release.sh
```

国内服务器如需走加速前缀，可通过环境变量传入：

```bash
GITHUB_PROXY=https://你的加速前缀/ ./scripts/sync-release.sh
```

实机截图可按 `assets/screenshots/README.txt` 说明放入 `01-discover.png` 至 `04-desktop.png`，未放图片时页面自动显示占位框。

## 3. 启动容器

```bash
cd landing
docker compose up -d --build
```

默认监听 `${PORT:-8080}:80`。如需指定端口：

```bash
PORT=8088 docker compose up -d --build
```

## 4. 反向代理与 HTTPS

推荐在宿主机 Nginx、1Panel、宝塔或 Caddy 中反代至 `http://127.0.0.1:8080` 并开启 HTTPS；若直接使用容器内 Nginx，参考 `nginx.conf` 底部已注释的 HTTPS 段落挂载证书并开放 443 端口。

## 5. 后续换包

```bash
cd landing
./scripts/sync-release.sh
```

`downloads/` 与 `release.json` 已直接挂载进容器，执行完成后刷新网页即刻生效，无需重启容器或重建镜像。
