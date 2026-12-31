import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeEsignSourceKey,
  decodeIPAFetchKey,
  decodeSourceInput,
  encodeIPAFetchKey,
  extractGithubRepoSlug,
  extractSourceEntitiesFromText,
  extractUniqueUrls,
} from '../sourceKey.ts';

test('extractUniqueUrls deduplicates and splits [F$] tokens while dropping invalid links', () => {
  const input =
    'https://a.example.org/apps.json[F$]https://b.example.org/repo.json, https://A.example.org/apps.json ftp://bad.example.org/x';
  const urls = extractUniqueUrls(input);
  assert.deepEqual(urls, [
    'https://a.example.org/apps.json',
    'https://b.example.org/repo.json',
  ]);
});

test('encodeIPAFetchKey and decodeIPAFetchKey round-trip repos, templates, and bots', () => {
  const key = encodeIPAFetchKey({
    name: 'Test Pack',
    repos: ['https://example.org/source.json', 'https://example.org/source.json'],
    templates: [{ name: 'Search', urlTemplate: 'https://lookup.example.org/{id}' }],
    bots: [{ id: 'b1', name: 'Bot', username: 'samplebot', payloadTemplate: '{url}', dailyCount: 0, dailyCountDate: '' }],
  });
  assert.ok(key.startsWith('IPAFETCH:'));
  const decoded = decodeIPAFetchKey(key);
  assert.equal(decoded.format, 'ipafetch-key');
  assert.equal(decoded.name, 'Test Pack');
  assert.deepEqual(decoded.repos, ['https://example.org/source.json']);
  assert.equal(decoded.templates.length, 1);
  assert.equal(decoded.bots.length, 1);
});

test('decodeEsignSourceKey decodes plaintext and XOR-encoded source[...] payloads', () => {
  const plainB64 = Buffer.from('https://a.example.org/s.json[F$]https://b.example.org/s.json', 'utf8').toString('base64');
  const decodedPlain = decodeEsignSourceKey(`source[${plainB64}]`);
  assert.equal(decodedPlain.format, 'esign');
  assert.deepEqual(decodedPlain.repos, ['https://a.example.org/s.json', 'https://b.example.org/s.json']);

  const target = Buffer.from('https://xor.example.org/apps.json', 'utf8');
  const xorKey = Buffer.from('esign', 'utf8');
  const xored = Buffer.from(target.map((b, i) => b ^ xorKey[i % xorKey.length])).toString('base64');
  const decodedXor = decodeEsignSourceKey(`source[${xored}]`);
  assert.deepEqual(decodedXor.repos, ['https://xor.example.org/apps.json']);
});

test('extractGithubRepoSlug accepts repo homepages and rejects non-repo paths', () => {
  assert.equal(extractGithubRepoSlug('https://github.com/SideStore/SideStore'), 'SideStore/SideStore');
  assert.equal(extractGithubRepoSlug('https://github.com/SideStore/SideStore.git'), 'SideStore/SideStore');
  assert.equal(
    extractGithubRepoSlug('https://github.com/SideStore/SideStore/releases/tag/v1.0'),
    null
  );
  assert.equal(extractGithubRepoSlug('https://github.com/search?q=ipa'), null);
});

test('extractSourceEntitiesFromText parses mixed sharing text with scheme links and GitHub repos', () => {
  const text = `
    推荐源 altstore://source?url=https://repo1.example.org/apps.json
    以及开源项目 https://github.com/utmapp/UTM 和直链 https://cdn.example.org/demo.ipa
  `;
  const entities = extractSourceEntitiesFromText(text);
  assert.deepEqual(entities.repos, ['https://repo1.example.org/apps.json']);
  assert.deepEqual(entities.githubRepos, ['utmapp/UTM']);
});

test('decodeSourceInput throws clear errors on empty or invalid inputs', () => {
  assert.throws(() => decodeSourceInput('   '), /请输入/);
  assert.throws(() => decodeSourceInput('{broken json'), /JSON 格式无效/);
  assert.throws(() => decodeSourceInput('IPAFETCH:!!!'), /解码失败/);
  assert.throws(() => decodeSourceInput('hello world'), /未识别/);
});
