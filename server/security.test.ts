import assert from 'node:assert/strict';
import type { AddressInfo, Server } from 'node:http';
import test, { type TestContext } from 'node:test';
import type { ServerConfig } from './config.js';
import { createAppServer } from './index.js';
import { hasBinaryMagicBytes, isAllowedContentType } from './security.js';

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
  const { baseUrl } = await startTestServer(t);
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { status: string; gateway: string };
  assert.equal(body.status, 'ok');
  assert.equal(body.gateway, 'ipafetch');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('合法 Origin 代理拉取 JSON 并命中二次缓存', async (t) => {
  const { baseUrl } = await startTestServer(t);
  const endpoint = `${baseUrl}/api/proxy?url=${encodeURIComponent(SAMPLE_REPO_URL)}`;

  const first = await fetch(endpoint, { headers: { Origin: VALID_ORIGIN } });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('x-cache'), 'MISS');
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
