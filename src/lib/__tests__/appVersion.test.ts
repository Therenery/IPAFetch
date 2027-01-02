import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SHARE_ATTRIBUTION_LINE,
  appendShareAttributionFooter,
  isNewerAppVersion,
  stripShareAttributionFooter,
} from '../appVersion.ts';
import { parseConfigPackJson } from '../configPack.ts';
import { decodeSourceInput, encodeIPAFetchKey } from '../sourceKey.ts';

test('isNewerAppVersion compares release tags accurately', () => {
  assert.equal(isNewerAppVersion('0.6.6', 'v0.6.7'), true);
  assert.equal(isNewerAppVersion('v0.6.6', '0.6.6'), false);
  assert.equal(isNewerAppVersion('0.6.6', 'v0.6.5'), false);
  assert.equal(isNewerAppVersion('0.6.6-beta.1', '0.6.6'), true);
  assert.equal(isNewerAppVersion('0.6.6', '0.6.6-beta.1'), false);
});

test('share attribution footer is stripped cleanly and does not pollute repos', () => {
  const repoUrl = 'https://example.com/altstore.json';
  const compactKey = encodeIPAFetchKey({
    name: 'Demo Pack',
    repos: [repoUrl],
  });
  const sharedKey = appendShareAttributionFooter(compactKey);
  assert.ok(sharedKey.endsWith(SHARE_ATTRIBUTION_LINE));
  assert.equal(stripShareAttributionFooter(sharedKey), compactKey);

  const decodedKey = decodeSourceInput(sharedKey);
  assert.equal(decodedKey.format, 'ipafetch-key');
  assert.deepEqual(decodedKey.repos, [repoUrl]);

  const jsonPack = JSON.stringify({
    format: 'ipafetch-pack',
    version: 1,
    name: 'Demo JSON Pack',
    repos: [repoUrl],
    templates: [],
  });
  const sharedJson = appendShareAttributionFooter(jsonPack);
  const parsedPack = parseConfigPackJson(sharedJson);
  assert.deepEqual(parsedPack.repos, [repoUrl]);

  const decodedJson = decodeSourceInput(sharedJson);
  assert.equal(decodedJson.format, 'ipafetch-pack');
  assert.deepEqual(decodedJson.repos, [repoUrl]);

  // Ensure mixed free-text sharing also ignores official attribution URL
  const mixed = `${repoUrl}\n${SHARE_ATTRIBUTION_LINE}`;
  const decodedMixed = decodeSourceInput(mixed);
  assert.deepEqual(decodedMixed.repos, [repoUrl]);
});
