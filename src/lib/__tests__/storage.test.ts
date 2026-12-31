import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_TEMPLATES_STORAGE_KEY,
  DISCLAIMER_ACCEPTED_KEY,
  EXTERNAL_TEMPLATES_STORAGE_KEY,
  GITHUB_MIRROR_STORAGE_KEY,
  PREFER_FIREFOX_STORAGE_KEY,
  TG_BOT_STORAGE_KEY,
  TRACKED_STORAGE_KEY,
  exportBackupJson,
  isDisclaimerAccepted,
  loadAppTemplates,
  loadExternalTemplates,
  loadGitHubMirrorConfig,
  loadPreferFirefox,
  loadTelegramBots,
  loadTrackedAppStore,
  loadTrackedRepos,
  markDisclaimerAccepted,
  parseAndMergeBackupJson,
  saveExternalTemplates,
  saveGitHubMirrorConfig,
  savePreferFirefox,
  saveTrackedAppStore,
} from '../storage.ts';

function setupMockWindow() {
  const store = new Map<string, string>();
  const localStorage = {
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
    value: { localStorage },
  });
  return { store, localStorage };
}

test('corrupted localStorage JSON falls back safely without throwing', () => {
  const { localStorage } = setupMockWindow();
  localStorage.setItem(TRACKED_STORAGE_KEY, '{not valid json');
  localStorage.setItem(GITHUB_MIRROR_STORAGE_KEY, 'broken');
  localStorage.setItem(EXTERNAL_TEMPLATES_STORAGE_KEY, 'null');

  assert.deepEqual(loadTrackedRepos(), []);
  assert.deepEqual(loadGitHubMirrorConfig(), { enabled: false, prefix: '' });
  assert.deepEqual(loadExternalTemplates(), []);
});

test('legacy single Telegram bot and obsolete preset templates migrate cleanly', () => {
  const { localStorage } = setupMockWindow();
  localStorage.setItem(TG_BOT_STORAGE_KEY, '@legacybot');
  const bots = loadTelegramBots('2026-12-31');
  assert.ok(bots.some((b) => b.username === 'legacybot'));

  localStorage.setItem(
    APP_TEMPLATES_STORAGE_KEY,
    JSON.stringify([
      { id: 'preset-armconverter', name: 'Old', urlTemplate: 'https://armconverter.com/x', isPreset: true },
      { id: 'custom-1', name: 'Mine', urlTemplate: 'https://mine.example.org/{id}', isPreset: false },
    ])
  );
  const migrated = loadAppTemplates();
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].id, 'custom-1');
});

test('persists mirror, externalTemplates, preferFirefox, disclaimer, and trackedAppStore across V2 backup', () => {
  setupMockWindow();
  assert.equal(isDisclaimerAccepted(), false);
  markDisclaimerAccepted();
  assert.equal(isDisclaimerAccepted(), true);

  savePreferFirefox(true);
  assert.equal(loadPreferFirefox(), true);

  saveGitHubMirrorConfig({ enabled: true, prefix: 'https://mirror.example.org' });
  assert.deepEqual(loadGitHubMirrorConfig(), {
    enabled: true,
    prefix: 'https://mirror.example.org/',
  });

  saveExternalTemplates([
    { id: 'ext-1', name: 'MyLookup', urlTemplate: 'https://lookup.example.org/{trackId}' },
    { id: 'ext-bad', name: 'Bad', urlTemplate: 'http://insecure.example.org/{trackId}' },
  ]);
  assert.equal(loadExternalTemplates().length, 1);

  saveTrackedAppStore([
    {
      id: 'cn:414478124',
      trackId: '414478124',
      bundleId: 'com.example.chat',
      country: 'cn',
      name: 'Chat',
      developer: 'Dev',
      iconUrl: '',
      storeUrl: 'https://apps.apple.com/cn/app/id414478124',
      installedVersion: '1.0.0',
      officialVersion: '2.0.0',
      addedAt: '2026-01-01T00:00:00Z',
      lastCheckedAt: '2026-01-01T00:00:00Z',
    },
  ]);

  const json = exportBackupJson(
    [],
    [],
    [],
    [],
    [],
    [],
    loadGitHubMirrorConfig(),
    {
      trackedAppStore: loadTrackedAppStore(),
      externalTemplates: loadExternalTemplates(),
      preferFirefox: loadPreferFirefox(),
    }
  );

  // Merge into empty state
  const merged = parseAndMergeBackupJson(json, [], [], []);
  assert.equal(merged.addedTrackedAppStore, 1);
  assert.equal(merged.addedExternalTemplates, 1);
  assert.equal(merged.updatedGithubMirror, true);
  assert.equal(merged.updatedPreferFirefox, true);
  assert.equal(merged.preferFirefox, true);
  assert.equal(merged.githubMirror.prefix, 'https://mirror.example.org/');
  assert.equal(window.localStorage.getItem(DISCLAIMER_ACCEPTED_KEY), '1');
  assert.equal(window.localStorage.getItem(PREFER_FIREFOX_STORAGE_KEY), '1');
});
