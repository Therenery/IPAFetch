# IPAFetch 自有服务器部署手册

这份手册适用于想把 IPAFetch 部署到自己云服务器并绑定独立域名的用户。项目采用单容器零数据库架构，同一个服务同时负责托管网页和提供安全网关接口。

同时，原有 GitHub Pages 纯静态站点 `https://therenery.github.io/IPAFetch/` 依然保持可用，两边互不干扰。

## 1. 域名 DNS 解析填写示例

部署前先去域名服务商控制台添加一条 A 记录，将域名指向你的服务器公网 IP：

| 记录类型 | 主机记录 | 记录值 | 说明 |
| --- | --- | --- | --- |
| A | `ipa` | `你的服务器公网 IP` | 最终访问地址为 `【填你的域名，例如 ipa.example.com】` |

如果是国内云服务器且使用 80 和 443 端口绑定域名，请确认域名已完成备案。

## 2. 方式 A：Docker + Caddy 全自动 HTTPS 推荐

适合全新 Linux 服务器，不需要手动申请或续期 SSL 证书。

### 步骤 1：拉取代码并准备配置文件
在服务器 SSH 终端执行：

```bash
git clone https://github.com/Therenery/IPAFetch.git
cd IPAFetch
cp .env.example .env
```

### 步骤 2：修改 `.env` 环境变量
用 `nano .env` 或面板文件管理器编辑 `.env`，重点改下面几项：

```env
DOMAIN=【填你的域名，例如 ipa.example.com】
ALLOWED_ORIGINS=https://【填你的域名，例如 ipa.example.com】,https://therenery.github.io
ALLOW_LOCALHOST=false
GITHUB_TOKEN=
SYNC_INTERVAL_HOURS=12
```

字段说明：
- `DOMAIN`：填你的真实域名，不要带 `https://` 前缀。
- `ALLOWED_ORIGINS`：允许调用网关的前端网址，多个来源用英文逗号隔开，必须包含你的 `https://` 域名。
- `ALLOW_LOCALHOST`：线上环境建议保持 `false`，防止其他本机脚本滥用。
- `TRUST_PROXY` 与 `TRUSTED_PROXIES`：`TRUST_PROXY` 默认为 `false`，直接暴露端口时忽略 `X-Forwarded-For` 以防伪造绕过限流。使用 Caddy profile 时请在 `.env` 中设置 `TRUST_PROXY=true` 与 `TRUSTED_PROXIES=127.0.0.1,::1,172.16.0.0/12`；使用宿主机 Nginx、1Panel 或宝塔反代时设置为 `TRUST_PROXY=true` 与 `TRUSTED_PROXIES=127.0.0.1,::1`（若反代与容器通过 Docker 网桥通信，同样追加 `172.16.0.0/12`）。
- `GITHUB_TOKEN`：可选。填入只有公开仓库只读权限的 GitHub Token 后，`/api/github` 缓存接口限额会从每小时 60 次提升到 5000 次。
- `SYNC_INTERVAL_HOURS`：后台自动从 GitHub 同步最新 `apps.json` 与 `repo_apps.json` 的小时数，填 `12` 表示每 12 小时自动更新一次，不用重新打包镜像。

### 步骤 3：一键启动服务与自动 HTTPS
确保服务器防火墙与云安全组已放行 `80` 和 `443` 端口，然后运行：

```bash
docker compose --profile caddy up -d --build
```

稍等约 1 分钟，Caddy 会自动申请并配置 HTTPS 证书。打开 `https://【填你的域名，例如 ipa.example.com】/api/health` 看到 `"status":"ok"` 就说明部署成功。

## 3. 方式 B：1Panel 或宝塔面板反代步骤

如果服务器已经运行 1Panel、宝塔或自有 Nginx，无需启动内置 Caddy，只跑主容器即可。

1. 同样执行 `git clone` 并编辑 `.env` 文件，参考方式 A 步骤 1 和步骤 2。
2. 只启动 IPAFetch 容器，它默认监听本机 `127.0.0.1:8080`：

```bash
docker compose up -d --build
```

3. 在 1Panel 或宝塔面板中新建站点，域名填写 `【填你的域名，例如 ipa.example.com】`，申请并开启 SSL 证书与强制 HTTPS。
4. 在站点配置中添加反向代理，目标地址填 `http://127.0.0.1:8080`。你也可以直接参考项目中的 `deploy/nginx.conf.example` 复制对应 Nginx 配置块。
5. 保存重载 Nginx 后，访问 `https://【填你的域名，例如 ipa.example.com】` 即可使用。

## 4. 免重建更新双索引与日常维护

- **自动更新**：默认每 `12` 小时由网关进程后台拉取最新 `apps.json` 与 `repo_apps.json` 到持久化数据卷 `/app/data-cache`，服务优先读取这里的新数据。
- **立即手动同步一次**：

```bash
docker compose exec ipafetch node scripts/sync_indexes.mjs --once
```

- **更新程序版本**：

```bash
cd IPAFetch
git pull
docker compose up -d --build
```

若启用了 Caddy profile，最后一条命令改为 `docker compose --profile caddy up -d --build`。

## 5. 内置安全防护清单

- **SSRF 防护**：`/api/proxy` 会解析目标域名全部 DNS 记录，拦截 `127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`::1`、`fc00::/7` 等内网与保留地址，并对每次 3xx 跳转重新校验。
- **严禁中转二进制安装包**：拒绝 `.ipa`、`.tipa`、`.zip`、`.apk`、`.exe` 等后缀，拦截 `application/octet-stream` 与 ZIP/GZIP/ELF/PE/Mach-O 文件头，单次响应体严格限制最大 `5MB`。
- **来源白名单与限流**：仅放行 `ALLOWED_ORIGINS` 中的来源，非法或缺失 `Origin/Referer` 一律返回 HTTP 403；单 IP 默认每分钟最多 60 次请求，内置 5 分钟代理缓存与 10 分钟 GitHub API 缓存。
- **无感双端切换**：前端打开时自动探测同源 `/api/health`。在自有域名下自动走 `/api/proxy` 与 `/api/github`；在 GitHub Pages 下自动回退为浏览器直连与公共代理。

## 6. 本地验证结果摘要

- 网关安全测试 `npm run test:server`：8 项全部通过（健康检查、合法代理与缓存命中、SSRF 拦截、`.ipa` 后缀拦截、非法与缺失 Origin 拦截、5MB 大小截断、GitHub 非白名单拦截、二进制 MIME 与魔数拦截）。
- 本地全栈端到端验收：无头 Chrome 390×844 访问 `http://127.0.0.1:8088/`，首页正常渲染，自定义导入外部源命中 `/api/proxy?url=` 返回 200，追踪嗅探命中 `/api/github/repos/SideStore/SideStore` 返回 200，全程 HTTP 错误 0、控制台报错 0、页面异常 0。
- 纯静态构建 `npm run build` 零报错通过，原有 GitHub Pages 部署流程保持兼容。
