import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareAppVersions,
  hasNewerOfficialVersion,
  normalizeVersionTag,
} from '../versionCompare.ts';

test('normalizeVersionTag strips leading v before digit', () => {
  assert.equal(normalizeVersionTag('v0.6.5'), '0.6.5');
  assert.equal(normalizeVersionTag('V2.1.0'), '2.1.0');
  assert.equal(normalizeVersionTag('1.2.3'), '1.2.3');
});

test('compareAppVersions handles numeric segments and prerelease tags', () => {
  assert.equal(compareAppVersions('1.2.0', '1.2'), 0);
  assert.equal(compareAppVersions('v1.10.0', '1.2.9'), 1);
  assert.equal(compareAppVersions('1.2.0-beta.1', '1.2.0'), -1);
  assert.equal(compareAppVersions('2.0.0', '2.0.0'), 0);
});

test('hasNewerOfficialVersion detects updates accurately', () => {
  assert.equal(hasNewerOfficialVersion('1.2.0', '1.3.0'), true);
  assert.equal(hasNewerOfficialVersion('1.3.0', '1.3.0'), false);
  assert.equal(hasNewerOfficialVersion('2.0.0', '1.9.9'), false);
  assert.equal(hasNewerOfficialVersion('', '1.3.0'), false);
});
