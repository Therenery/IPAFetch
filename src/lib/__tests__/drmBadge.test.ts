import test from 'node:test';
import assert from 'node:assert/strict';
import { getDrmBadgeInfo, resolveSheetDrmKind } from '../drmBadge.ts';

test('open-source badge returns honest open-source plaintext label and detail', () => {
  const info = getDrmBadgeInfo('open-source');
  assert.equal(info.label, '开源明文');
  assert.equal(info.detail, '源码直编明文包，无 FairPlay 加密，可直接安装');
  assert.equal(resolveSheetDrmKind('catalog'), 'open-source');
  assert.equal(resolveSheetDrmKind('tracked'), 'open-source');
});

test('third-party badge returns honest external source label without guaranteeing decrypted', () => {
  const info = getDrmBadgeInfo('third-party');
  assert.equal(info.label, '第三方源');
  assert.equal(
    info.detail,
    '外部源分发（通常已脱壳），安卓伴侣壳将在移交前自动校验加密与架构'
  );
  assert.ok(!info.detail.includes('已保证未加密'));
  assert.equal(resolveSheetDrmKind('repoApp'), 'third-party');
});

test('official-encrypted badge warns about FairPlay DRM', () => {
  const info = getDrmBadgeInfo('official-encrypted');
  assert.equal(info.label, '官方加密');
  assert.equal(
    info.detail,
    '官方商店含 FairPlay DRM 加密壳，无法直接安装，请通过外部源或脱壳参考获取明文包'
  );
  assert.equal(resolveSheetDrmKind('appStore'), 'official-encrypted');
});
