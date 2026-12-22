# IPAFetch 纯静态宣传官网部署说明

本目录为独立纯静态宣传页，零外部 CDN 依赖，可托管在任意国内静态服务器、Nginx、宝塔面板、1Panel 或 Docker 容器中。

## 上线前替换占位信息

编辑 `index.html`：
1. 将页脚中的 `example.com`、ICP 备案号与公安备案号替换为真实备案信息。
2. 将 `<link rel="canonical">`、`og:url` 及 JSON-LD 中的 URL 替换为正式域名。
3. 如需替换实机截图，将图片放在本目录并在 `.hero-preview` 内替换占位卡片。
4. 同步修改 `robots.txt` 与 `sitemap.xml` 中的域名地址。

## Docker 部署

```bash
cd landing
docker compose up -d --build
```

默认监听 `http://服务器IP:8088/`，外层挂载 Nginx 或 Caddy 配置 HTTPS 反向代理即可正式对外服务。

## 纯静态托管

直接将 `index.html`、`styles.css`、`app.js`、`robots.txt`、`sitemap.xml`、`logo.svg`、`icon-512.png` 上传至网站根目录。
