import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveVersionActionUi } from '../versionUi.ts';

test('same version renders neutral latest badge and redownload copy without redundant arrow', () => {
  const ui = resolveVersionActionUi({
    currentVersion: 'v0.6.5',
    remoteVersion: '0.6.5',
    hasUpdateFlag: true,
  });
  assert.equal(ui.isUpToDate, true);
  assert.equal(ui.statusBadgeText, '已是最新 v0.6.5');
  assert.ok(!ui.statusBadgeText.includes('→'));
  assert.equal(ui.apkActionLabel, '重新下载安装包 APK');
  assert.equal(ui.ipaActionLabel, '重新下载安装包');
});

test('newer remote version shows transition arrow and update action copy', () => {
  const ui = resolveVersionActionUi({
    currentVersion: 'v0.6.4',
    remoteVersion: 'v0.6.5',
    hasUpdateFlag: true,
  });
  assert.equal(ui.isUpToDate, false);
  assert.equal(ui.statusBadgeText, 'v0.6.4 → v0.6.5');
  assert.equal(ui.apkActionLabel, '下载并更新安卓版 APK');
});
