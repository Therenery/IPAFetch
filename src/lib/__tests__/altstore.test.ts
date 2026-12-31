import test from 'node:test';
import assert from 'node:assert/strict';
import {
  batchImportSources,
  extractUrlsFromText,
  normalizeAltStoreJson,
} from '../altstore.ts';

test('extractUrlsFromText extracts unique http/https URLs from mixed delimiters', () => {
  const urls = extractUrlsFromText(
    'https://one.example.org/a.json，https://two.example.org/b.json\nhttps://one.example.org/a.json invalid'
  );
  assert.deepEqual(urls, [
    'https://one.example.org/a.json',
    'https://two.example.org/b.json',
  ]);
});

test('normalizeAltStoreJson parses AltStore v2 and collapses duplicate bundleIdentifiers sorted by version desc', () => {
  const raw = {
    name: 'Demo AltStore',
    identifier: 'org.example.repo',
    apps: [
      {
        name: 'MyApp',
        bundleIdentifier: 'com.example.myapp',
        developerName: 'Dev',
        version: '1.2.0',
        versionDate: '2026-01-01T00:00:00Z',
        downloadURL: 'https://cdn.example.org/myapp-1.2.0.ipa',
        size: 1000,
      },
      {
        name: 'MyApp',
        bundleIdentifier: 'com.example.myapp',
        developerName: 'Dev',
        version: '2.0.0',
        versionDate: '2026-06-01T00:00:00Z',
        downloadURL: 'https://cdn.example.org/myapp-2.0.0.ipa',
        size: 2000,
      },
    ],
  };

  const repo = normalizeAltStoreJson(raw, 'https://example.org/apps.json');
  assert.equal(repo.name, 'Demo AltStore');
  assert.equal(repo.appsCount, 1);
  assert.equal(repo.apps[0].version, '2.0.0');
  assert.equal(repo.apps[0].versions.length, 2);
  assert.equal(repo.apps[0].versions[0].version, '2.0.0');
  assert.equal(repo.apps[0].versions[1].version, '1.2.0');
});

test('normalizeAltStoreJson parses Scarlet categorized format and PlayCover array format', () => {
  const scarlet = {
    META: { repoName: 'Scarlet Repo' },
    Emulators: [
      {
        name: 'EmuOne',
        bundleID: 'com.example.emu',
        version: '1.5',
        down: 'https://cdn.example.org/emu.ipa',
        dev: 'EmuDev',
      },
    ],
  };
  const scarletRepo = normalizeAltStoreJson(scarlet, 'https://scarlet.example.org/repo.json');
  assert.equal(scarletRepo.name, 'Scarlet Repo');
  assert.equal(scarletRepo.apps.length, 1);
  assert.equal(scarletRepo.apps[0].bundleIdentifier, 'com.example.emu');

  const playcover = [
    {
      name: 'GamePort',
      bundleID: 'com.example.game',
      link: 'https://cdn.example.org/game.ipa',
      version: '3.0.1',
    },
  ];
  const pcRepo = normalizeAltStoreJson(playcover, 'https://pc.example.org/list.json');
  assert.equal(pcRepo.apps.length, 1);
  assert.equal(pcRepo.apps[0].name, 'GamePort');
  assert.equal(pcRepo.apps[0].downloadURL, 'https://cdn.example.org/game.ipa');
});

test('normalizeAltStoreJson rejects malformed or non-object payloads gracefully', () => {
  assert.throws(() => normalizeAltStoreJson(null, 'https://example.org/bad.json'));
  assert.throws(() => normalizeAltStoreJson({ foo: 'bar' }, 'https://example.org/bad.json'));
});

test('batchImportSources respects concurrency limit and isolates partial failures', async () => {
  const originalFetch = globalThis.fetch;
  let active = 0;
  let peak = 0;

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/api/health')) {
      return new Response('', { status: 404 });
    }
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 25));
    active -= 1;

    if (url.includes('fail.example.org')) {
      return new Response('nope', { status: 500 });
    }
    const body = JSON.stringify({
      name: `Repo-${url.includes('r1') ? '1' : url.includes('r2') ? '2' : '3'}`,
      apps: [
        {
          name: 'App',
          bundleIdentifier: `com.ex.${Math.random()}`,
          version: '1.0',
          downloadURL: 'https://cdn.example.org/app.ipa',
          size: 100,
        },
      ],
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const input = [
      'https://r1.example.org/apps.json',
      'https://r2.example.org/apps.json',
      'https://r3.example.org/apps.json',
      'https://r4.example.org/apps.json',
      'https://r5.example.org/apps.json',
      'https://fail.example.org/apps.json',
    ].join('\n');
    const result = await batchImportSources(input, []);
    assert.equal(result.succeeded.length, 5);
    assert.equal(result.failed.length, 1);
    assert.ok(peak <= 4, `Expected peak concurrency <= 4, got ${peak}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
