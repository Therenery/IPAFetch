import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, type AddressInfo, type IncomingMessage, type Server } from 'node:http';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseBoolean, type ServerConfig } from './config.js';
import { createAppServer } from './index.js';
import { buildITunesCacheKey } from './itunes.js';
import { requestPinnedTarget } from './proxy.js';
import {
  HttpError,
  MemoryCache,
  getClientIp,
  hasBinaryMagicBytes,
  isAllowedContentType,
  validateProxyTarget,
} from './security.js';

const SAMPLE_REPO_URL =
  'https://raw.githubusercontent.com/khcrysalis/Feather/main/app-repo.json';
const VALID_ORIGIN = 'http://localhost:5173';

async function startTestServer(
  t: TestContext,
  overrides: Partial<ServerConfig> = {}
): Promise<{ server: Server; baseUrl: string }> {
  const server = createAppServer({
    port: 0,
    host: '127.0.0.1',
    allowLocalhost: true,
    ...overrides,
  });

  await new Promise<void>((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });

  const addr = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

test('GET /api/health 返回 200 与 ok 状态', async (t) => {
  const pkgPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string };
  const { baseUrl } = await startTestServer(t);
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { status: string; gateway: string; version: string };
  assert.equal(body.status, 'ok');
  assert.equal(body.gateway, 'ipafetch');
  assert.equal(body.version, pkg.version);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('合法 Origin 代理拉取 JSON 并命中二次缓存', async (t) => {
  const { baseUrl } = await startTestServer(t);
  const endpoint = `${baseUrl}/api/proxy?url=${encodeURIComponent(SAMPLE_REPO_URL)}`;

  const first = await fetch(endpoint, { headers: { Origin: VALID_ORIGIN } });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('x-cache'), 'MISS');
  assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(first.headers.get('content-security-policy'), 'sandbox');
  assert.equal(first.headers.get('access-control-allow-origin'), VALID_ORIGIN);
  const firstText = await first.text();
  const parsed = JSON.parse(firstText) as Record<string, unknown>;
  assert.ok(parsed && typeof parsed === 'object');

  const second = await fetch(endpoint, { headers: { Origin: VALID_ORIGIN } });
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('x-cache'), 'HIT');
  const secondText = await second.text();
  assert.equal(secondText, firstText);
});

test('SSRF 拦截内网与本地保留地址', async (t) => {
  const { baseUrl } = await startTestServer(t);
  const targets = [
    'http://127.0.0.1:8080/api/health',
    'http://192.168.1.1/a.json',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/a.json',
  ];

  for (const target of targets) {
    const res = await fetch(
      `${baseUrl}/api/proxy?url=${encodeURIComponent(target)}`,
      { headers: { Origin: VALID_ORIGIN } }
    );
    assert.equal(res.status, 403, `期望拦截目标 ${target}`);
    await res.text();
  }
});

test('后缀拦截 .ipa 二进制资源链接', async (t) => {
  const { baseUrl } = await startTestServer(t);
  const res = await fetch(
    `${baseUrl}/api/proxy?url=${encodeURIComponent('https://example.com/app.ipa')}`,
    { headers: { Origin: VALID_ORIGIN } }
  );
  assert.equal(res.status, 403);
  await res.text();
});

test('拒绝非法 Origin 以及缺失 Origin 与 Referer 的请求', async (t) => {
  const { baseUrl } = await startTestServer(t);
  const endpoint = `${baseUrl}/api/proxy?url=${encodeURIComponent(SAMPLE_REPO_URL)}`;

  const evilRes = await fetch(endpoint, {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(evilRes.status, 403);
  await evilRes.text();

  const emptyRes = await fetch(endpoint);
  assert.equal(emptyRes.status, 403);
  await emptyRes.text();
});

test('超过 proxyMaxBytes 上限时返回 413', async (t) => {
  const { baseUrl } = await startTestServer(t, { proxyMaxBytes: 1024 });
  const endpoint = `${baseUrl}/api/proxy?url=${encodeURIComponent(SAMPLE_REPO_URL)}`;

  const res = await fetch(endpoint, { headers: { Origin: VALID_ORIGIN } });
  assert.equal(res.status, 413);
  await res.text();
});

test('拒绝非白名单 GitHub 接口路径', async (t) => {
  const { baseUrl } = await startTestServer(t);
  const res = await fetch(`${baseUrl}/api/github/user`, {
    headers: { Origin: VALID_ORIGIN },
  });
  assert.equal(res.status, 403);
  await res.text();
});

test('拒绝 octet-stream 类型并识别 ZIP/IPA 二进制魔数', () => {
  assert.equal(isAllowedContentType('application/octet-stream'), false);
  assert.equal(hasBinaryMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
});

test('iTunes 路由校验地区白名单、ID 格式与 Origin', async (t) => {
  const { baseUrl } = await startTestServer(t);

  const badCountry = await fetch(`${baseUrl}/api/itunes/top?country=xx&limit=5`, {
    headers: { Origin: VALID_ORIGIN },
  });
  assert.equal(badCountry.status, 400);
  await badCountry.text();

  const badGenre = await fetch(`${baseUrl}/api/itunes/top?country=cn&limit=10&genre=9999`, {
    headers: { Origin: VALID_ORIGIN },
  });
  assert.equal(badGenre.status, 400);
  await badGenre.text();

  const badId = await fetch(`${baseUrl}/api/itunes/lookup?id=abc&country=cn`, {
    headers: { Origin: VALID_ORIGIN },
  });
  assert.equal(badId.status, 400);
  await badId.text();

  const evilOrigin = await fetch(`${baseUrl}/api/itunes/top?country=cn&limit=5`, {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(evilOrigin.status, 403);
  await evilOrigin.text();
});

test('iTunes 国区榜单与美区搜索返回清洗数据并命中缓存', async (t) => {
  const { baseUrl } = await startTestServer(t);

  const topUrl = `${baseUrl}/api/itunes/top?country=cn&limit=5`;
  const firstTop = await fetch(topUrl, { headers: { Origin: VALID_ORIGIN } });
  assert.equal(firstTop.status, 200);
  assert.equal(firstTop.headers.get('x-cache'), 'MISS');
  const topJson = (await firstTop.json()) as { country: string; apps: Array<{ id: string; name: string }> };
  assert.equal(topJson.country, 'cn');
  assert.equal(topJson.apps.length, 5);
  assert.ok(topJson.apps[0].id && topJson.apps[0].name);

  const secondTop = await fetch(topUrl, { headers: { Origin: VALID_ORIGIN } });
  assert.equal(secondTop.status, 200);
  assert.equal(secondTop.headers.get('x-cache'), 'HIT');
  await secondTop.text();

  const searchRes = await fetch(`${baseUrl}/api/itunes/search?term=Gemini&country=us&limit=3`, {
    headers: { Origin: VALID_ORIGIN },
  });
  assert.equal(searchRes.status, 200);
  const searchJson = (await searchRes.json()) as { country: string; apps: Array<{ id: string; bundleId: string }> };
  assert.equal(searchJson.country, 'us');
  assert.ok(searchJson.apps.length >= 1);
  assert.ok(searchJson.apps[0].bundleId.length > 0);

  const genreRes = await fetch(`${baseUrl}/api/itunes/top?country=cn&limit=10&genre=6014`, {
    headers: { Origin: VALID_ORIGIN },
  });
  assert.equal(genreRes.status, 200);
  const genreJson = (await genreRes.json()) as { genre: string; apps: Array<{ id: string }> };
  assert.equal(genreJson.genre, '6014');
  assert.equal(genreJson.apps.length, 10);
});

test('GitHub 网关透传 ETag、X-RateLimit 并正确响应 If-None-Match 304', async (t) => {
  const { baseUrl } = await startTestServer(t);
  const target = `${baseUrl}/api/github/repos/Therenery/IPAFetch/releases?per_page=1`;

  const first = await fetch(target, { headers: { Origin: VALID_ORIGIN } });
  if (first.status === 403 || first.status === 429) {
    // 若测试环境匿名配额已满，仅校验限流头已被透传
    assert.ok(first.headers.get('x-ratelimit-limit') !== null);
    await first.text();
    return;
  }
  assert.equal(first.status, 200);
  const etag = first.headers.get('etag');
  assert.ok(etag && etag.length > 0, 'expected ETag header from GitHub gateway');
  assert.ok(first.headers.get('x-ratelimit-remaining') !== null, 'expected X-RateLimit-Remaining header');
  assert.ok(
    (first.headers.get('access-control-expose-headers') || '').toLowerCase().includes('etag'),
    'expected ETag in Access-Control-Expose-Headers'
  );
  await first.text();

  const second = await fetch(target, {
    headers: { Origin: VALID_ORIGIN, 'If-None-Match': etag },
  });
  assert.equal(second.status, 304);
  assert.equal(second.headers.get('x-cache'), 'HIT');
  assert.equal(second.headers.get('etag'), etag);
});

function makeMockRequest(remoteAddress: string, headers: Record<string, string> = {}): IncomingMessage {
  return {
    headers,
    socket: { remoteAddress },
  } as unknown as IncomingMessage;
}

test('伪造 X-Forwarded-For 防护与可信代理链从右向左提取真实客户端 IP', async (t) => {
  // 1. trustProxy=false 时直接忽略转发头
  assert.equal(
    getClientIp(makeMockRequest('203.0.113.10', { 'x-forwarded-for': '8.8.8.8' }), false, ['127.0.0.1', '::1']),
    '203.0.113.10'
  );
  // 2. trustProxy=true 但直连来源不在可信代理列表时同样忽略转发头
  assert.equal(
    getClientIp(makeMockRequest('198.51.100.22', { 'x-forwarded-for': '8.8.8.8' }), true, ['127.0.0.1', '::1']),
    '198.51.100.22'
  );
  // 3. 可信代理链下从右向左过滤可信代理，禁止取最左侧伪造 IP
  assert.equal(
    getClientIp(
      makeMockRequest('::ffff:127.0.0.1', { 'x-forwarded-for': '1.1.1.1, 203.0.113.9, 10.0.0.5' }),
      true,
      ['127.0.0.1', '::1', '10.0.0.0/8']
    ),
    '203.0.113.9'
  );

  // 4. 默认配置（trustProxy=false）下轮换伪造 XFF 仍会触发 429 限流
  const { baseUrl: directBase } = await startTestServer(t, { rateLimitMax: 2 });
  const blockedTarget = `${directBase}/api/proxy?url=${encodeURIComponent('http://127.0.0.1/a.json')}`;
  const directStatuses: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    const res = await fetch(blockedTarget, {
      headers: { Origin: VALID_ORIGIN, 'X-Forwarded-For': `198.51.100.${i + 1}` },
    });
    directStatuses.push(res.status);
    await res.text();
  }
  assert.deepEqual(directStatuses, [403, 403, 429]);

  // 5. 启用可信代理链后，客户端仅伪造最左侧 IP 仍命中同一限流桶
  const { baseUrl: proxyBase } = await startTestServer(t, {
    trustProxy: true,
    trustedProxies: ['127.0.0.1', '::1', '10.0.0.0/8'],
    rateLimitMax: 2,
  });
  const proxyTarget = `${proxyBase}/api/proxy?url=${encodeURIComponent('http://127.0.0.1/a.json')}`;
  const proxyStatuses: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    const res = await fetch(proxyTarget, {
      headers: {
        Origin: VALID_ORIGIN,
        'X-Forwarded-For': `1.1.1.${i + 1}, 203.0.113.77, 10.0.0.2`,
      },
    });
    proxyStatuses.push(res.status);
    await res.text();
  }
  assert.deepEqual(proxyStatuses, [403, 403, 429]);
});

test('DNS Rebinding 防护拦截二次内网解析并将连接固定到已校验 IP', async (t) => {
  // 1. 模拟首次返回公网 IP，第二次切换为内网 IP 时被拦截
  let calls = 0;
  const flippingLookup = async () => {
    calls += 1;
    return calls === 1
      ? [{ address: '93.184.216.34', family: 4 }]
      : [{ address: '127.0.0.1', family: 4 }];
  };

  const first = await validateProxyTarget('https://rebind.example.test/repo.json', flippingLookup);
  assert.equal(first.address, '93.184.216.34');
  assert.equal(first.family, 4);

  await assert.rejects(
    () => validateProxyTarget('https://rebind.example.test/repo.json', flippingLookup),
    (err: unknown) => err instanceof HttpError && err.status === 403
  );

  // 2. 校验 requestPinnedTarget 固定连接目标 IP 且保留原始 Host 请求头
  let receivedHost = '';
  const mockUpstream = createHttpServer((req, res) => {
    const rawHost = req.headers.host;
    receivedHost = Array.isArray(rawHost) ? (rawHost[0] || '') : (rawHost || '');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve, reject) => {
    mockUpstream.on('error', reject);
    mockUpstream.listen(0, '127.0.0.1', () => resolve());
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      mockUpstream.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });

  const addr = mockUpstream.address() as AddressInfo;
  const pinnedRes = await requestPinnedTarget(
    {
      url: new URL(`http://rebind.example.test:${addr.port}/repo.json`),
      address: '127.0.0.1',
      family: 4,
    },
    { Accept: 'application/json' },
    5000
  );
  const chunks: Uint8Array[] = [];
  for await (const chunk of pinnedRes) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { ok: boolean };
  assert.equal(payload.ok, true);
  assert.equal(receivedHost, `rebind.example.test:${addr.port}`);
});

test('并发请求精确触发限流阈值并返回 429', async (t) => {
  const { baseUrl } = await startTestServer(t, { rateLimitMax: 5, rateLimitWindowMs: 60000 });
  const target = `${baseUrl}/api/proxy?url=${encodeURIComponent('http://127.0.0.1/a.json')}`;

  const statuses = await Promise.all(
    Array.from({ length: 12 }, async () => {
      const res = await fetch(target, { headers: { Origin: VALID_ORIGIN } });
      await res.text();
      return res.status;
    })
  );

  const allowedCount = statuses.filter((s) => s === 403).length;
  const rateLimitedCount = statuses.filter((s) => s === 429).length;
  assert.equal(allowedCount, 5);
  assert.equal(rateLimitedCount, 7);
});

test('parseBoolean 仅识别明确布尔值并对其余输入回退默认', () => {
  assert.equal(parseBoolean('true', false), true);
  assert.equal(parseBoolean('1', false), true);
  assert.equal(parseBoolean('YES', false), true);
  assert.equal(parseBoolean(' on ', false), true);

  assert.equal(parseBoolean('false', true), false);
  assert.equal(parseBoolean('0', true), false);
  assert.equal(parseBoolean('No', true), false);
  assert.equal(parseBoolean(' OFF ', true), false);

  assert.equal(parseBoolean('maybe', false), false);
  assert.equal(parseBoolean('maybe', true), true);
  assert.equal(parseBoolean('', true), true);
  assert.equal(parseBoolean(undefined, false), false);
});

test('MemoryCache 严格遵守 maxTotalBytes 总字节上限并按 LRU 淘汰', () => {
  const cache = new MemoryCache<{ body: Uint8Array }>(60_000, 10, 10, (v) => v.body.byteLength);
  cache.set('a', { body: new Uint8Array(4) });
  cache.set('b', { body: new Uint8Array(4) });
  assert.equal(cache.size, 2);
  assert.equal(cache.byteSize, 8);

  // 访问 a 刷新 LRU，随后写入 c 应淘汰 b
  assert.ok(cache.get('a'));
  cache.set('c', { body: new Uint8Array(4) });
  assert.equal(cache.get('b'), undefined);
  assert.ok(cache.get('a'));
  assert.ok(cache.get('c'));
  assert.equal(cache.byteSize, 8);

  // 单条超过总上限时不写入缓存
  cache.set('huge', { body: new Uint8Array(12) });
  assert.equal(cache.get('huge'), undefined);
  assert.equal(cache.byteSize, 8);
});

test('buildITunesCacheKey 仅保留白名单参数并忽略多余查询参数', () => {
  const paramsA = new URLSearchParams('term=Shadow&country=us&limit=10&rand=123&foo=bar');
  const paramsB = new URLSearchParams('limit=10&country=us&term=Shadow&utm=evil');
  assert.equal(buildITunesCacheKey('/search', paramsA), buildITunesCacheKey('/search', paramsB));
  assert.equal(buildITunesCacheKey('/search', paramsA), '/search:country=us&limit=10&term=Shadow');
});
