import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkTrackedRepoUpdate,
  fetchWithTimeoutAndRetry,
  isRateLimitResponse,
  parseGitHubRepo,
} from '../github.ts';

function ensureLocalStorageStub() {
  const store = new Map<string, string>();
  const stub = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: stub, location: { hostname: 'therenery.github.io', protocol: 'https:' } },
  });
  return stub;
}

test('parseGitHubRepo normalizes owner/repo slugs and full URLs', () => {
  assert.equal(parseGitHubRepo('SideStore/SideStore'), 'SideStore/SideStore');
  assert.equal(parseGitHubRepo('https://github.com/utmapp/UTM.git'), 'utmapp/UTM');
  assert.equal(parseGitHubRepo('not a repo'), null);
});

test('isRateLimitResponse distinguishes 403 rate limit from 403 permission denial', () => {
  assert.equal(isRateLimitResponse(new Response('', { status: 429 })), true);
  assert.equal(
    isRateLimitResponse(new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })),
    true
  );
  assert.equal(
    isRateLimitResponse(new Response('', { status: 403, headers: { 'retry-after': '60' } })),
    true
  );
  assert.equal(
    isRateLimitResponse(new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '42' } })),
    false
  );
});

test('fetchWithTimeoutAndRetry retries transient 502 once and reports clear timeout message', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response('bad gateway', { status: 502 });
    }
    return new Response('ok', { status: 200 });
  };

  try {
    const res = await fetchWithTimeoutAndRetry('https://api.github.com/test', {}, 2000, 1);
    assert.equal(res.status, 200);
    assert.equal(calls, 2);

    globalThis.fetch = async (_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    };

    await assert.rejects(
      () => fetchWithTimeoutAndRetry('https://api.github.com/slow', {}, 30, 0),
      /请求超时/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('checkTrackedRepoUpdate honors ETag 304 and filters IPA/TIPA assets on update', async () => {
  ensureLocalStorageStub();
  const originalFetch = globalThis.fetch;
  const baseRepo = {
    id: 'demo/app',
    repo: 'demo/app',
    name: 'App',
    repoUrl: 'https://github.com/demo/app',
    description: 'desc',
    stars: 5,
    iconUrl: '',
    version: 'v1.0.0',
    releaseName: 'v1.0.0',
    publishedAt: null,
    releaseUrl: 'https://github.com/demo/app/releases/tag/v1.0.0',
    releaseNotes: '',
    assets: [],
    addedAt: '2026-01-01T00:00:00Z',
    lastCheckedAt: '2026-01-01T00:00:00Z',
    releasesEtag: '"etag-v1"',
  };

  try {
    // 1. 304 Not Modified
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('/api/health')) {
        return new Response('', { status: 404 });
      }
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('If-None-Match'), '"etag-v1"');
      return new Response(null, { status: 304 });
    };
    const notMod = await checkTrackedRepoUpdate(baseRepo);
    assert.equal(notMod.status, 'not-modified');

    // 2. 200 with newer release containing .ipa, .zip (ignored), and .apk (ignored when preferApk=false)
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/releases')) {
        return new Response(
          JSON.stringify([
            {
              tag_name: 'v2.0.0',
              name: 'Release 2',
              draft: false,
              published_at: '2026-12-01T00:00:00Z',
              html_url: 'https://github.com/demo/app/releases/tag/v2.0.0',
              body: 'notes',
              assets: [
                { name: 'source.zip', browser_download_url: 'https://example.org/s.zip', size: 10, content_type: 'application/zip' },
                { name: 'app.apk', browser_download_url: 'https://example.org/a.apk', size: 20, content_type: 'application/vnd.android.package-archive' },
                { name: 'app.ipa', browser_download_url: 'https://example.org/a.ipa', size: 30, content_type: 'application/octet-stream' },
              ],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"etag-v2"' } }
        );
      }
      return new Response(
        JSON.stringify({ stargazers_count: 19 }),
        { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"repo-etag"' } }
      );
    };

    const updated = await checkTrackedRepoUpdate(baseRepo, { preferApk: false });
    assert.equal(updated.status, 'updated');
    assert.equal(updated.repo.version, 'v2.0.0');
    assert.equal(updated.repo.stars, 19);
    assert.equal(updated.repo.assets.length, 1);
    assert.equal(updated.repo.assets[0].name, 'app.ipa');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
