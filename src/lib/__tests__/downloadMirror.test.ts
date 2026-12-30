import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GITHUB_MIRROR_CONFIG,
  applyGitHubDownloadMirror,
  isAcceleratableGitHubUrl,
  normalizeMirrorPrefix,
} from '../downloadMirror.ts';

const RELEASE_URL =
  'https://github.com/Therenery/IPAFetch/releases/download/v0.6.4/IPAFetch-unsigned-v0.6.4.ipa';
const RAW_URL =
  'https://raw.githubusercontent.com/Therenery/IPAFetch/main/public/data/apps.json';
const THIRD_PARTY_URL = 'https://cdn.example.org/files/demo.ipa';

test('mirror disabled returns original GitHub URL directly', () => {
  assert.equal(
    applyGitHubDownloadMirror(RELEASE_URL, DEFAULT_GITHUB_MIRROR_CONFIG),
    RELEASE_URL
  );
  assert.equal(
    applyGitHubDownloadMirror(RELEASE_URL, {
      enabled: false,
      prefix: 'https://mirror.example.com',
    }),
    RELEASE_URL
  );
});

test('valid https prefix normalizes trailing slash and rewrites releases & raw URLs', () => {
  assert.equal(
    normalizeMirrorPrefix('https://mirror.example.com'),
    'https://mirror.example.com/'
  );
  assert.equal(
    normalizeMirrorPrefix('https://mirror.example.com/proxy///'),
    'https://mirror.example.com/proxy/'
  );
  const cfg = { enabled: true, prefix: 'https://mirror.example.com/gh' };
  assert.equal(
    applyGitHubDownloadMirror(RELEASE_URL, cfg),
    `https://mirror.example.com/gh/${RELEASE_URL}`
  );
  assert.equal(
    applyGitHubDownloadMirror(RAW_URL, cfg),
    `https://mirror.example.com/gh/${RAW_URL}`
  );
});

test('non-https or malformed prefixes are rejected and fall back to direct URL', () => {
  assert.equal(normalizeMirrorPrefix('http://insecure.example.com/'), null);
  assert.equal(normalizeMirrorPrefix('javascript:alert(1)'), null);
  assert.equal(normalizeMirrorPrefix('https://user:pass@mirror.example.com/'), null);
  assert.equal(normalizeMirrorPrefix('https://mirror.example.com/?a=1'), null);
  assert.equal(normalizeMirrorPrefix('not-a-url'), null);
  assert.equal(
    applyGitHubDownloadMirror(RELEASE_URL, {
      enabled: true,
      prefix: 'http://insecure.example.com/',
    }),
    RELEASE_URL
  );
});

test('non-GitHub or non-download GitHub URLs pass through untouched', () => {
  const cfg = { enabled: true, prefix: 'https://mirror.example.com/' };
  assert.equal(isAcceleratableGitHubUrl(THIRD_PARTY_URL), false);
  assert.equal(isAcceleratableGitHubUrl('https://github.com/Therenery/IPAFetch'), false);
  assert.equal(applyGitHubDownloadMirror(THIRD_PARTY_URL, cfg), THIRD_PARTY_URL);
  assert.equal(
    applyGitHubDownloadMirror('https://github.com/Therenery/IPAFetch', cfg),
    'https://github.com/Therenery/IPAFetch'
  );
});
