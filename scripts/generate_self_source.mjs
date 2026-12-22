#!/usr/bin/env node
/**
 * 从 public/data/apps.json 自动生成符合 AltStore v2 / SideStore / TrollApps / Feather / ESign
 * 通用标准的自身软件源 public/source.json。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APPS_INDEX_PATH = path.join(ROOT_DIR, 'public', 'data', 'apps.json');
const OUTPUT_SOURCE_PATH = path.join(ROOT_DIR, 'public', 'source.json');
const PACKAGE_JSON_PATH = path.join(ROOT_DIR, 'package.json');

const REPO_FULL = 'Therenery/IPAFetch';
const SITE_URL = 'https://therenery.github.io/IPAFetch';
const ICON_URL = `${SITE_URL}/icons/icon-512.png`;
const SOURCE_URL = `${SITE_URL}/source.json`;

function stripLeadingV(raw) {
  return String(raw || '').trim().replace(/^v/i, '') || '0.6.1';
}

function pickIpaAsset(assets) {
  if (!Array.isArray(assets) || assets.length === 0) {
    return null;
  }
  const ipa = assets.find((a) => {
    const name = String(a?.name || '').toLowerCase();
    return a?.format === 'ipa' || a?.format === 'tipa' || name.endsWith('.ipa') || name.endsWith('.tipa');
  });
  return ipa || null;
}

async function readExistingVersions() {
  try {
    const raw = await fs.readFile(OUTPUT_SOURCE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    const app = parsed?.apps?.[0];
    if (Array.isArray(app?.versions)) {
      return app.versions;
    }
  } catch {
    // 首次生成时忽略不存在的旧文件
  }
  return [];
}

async function main() {
  const pkg = JSON.parse(await fs.readFile(PACKAGE_JSON_PATH, 'utf-8'));
  const fallbackVersion = String(pkg.version || '0.6.1');
  let entry = null;

  try {
    const indexData = JSON.parse(await fs.readFile(APPS_INDEX_PATH, 'utf-8'));
    if (Array.isArray(indexData?.apps)) {
      entry = indexData.apps.find(
        (a) => String(a?.repo || '').trim().toLowerCase() === REPO_FULL.toLowerCase()
      );
    }
  } catch {
    entry = null;
  }

  const ipaAsset = pickIpaAsset(entry?.assets);
  const rawTag = String(entry?.version || `v${fallbackVersion}`).trim();
  const cleanVersion = stripLeadingV(rawTag);
  const publishedAt = entry?.publishedAt || new Date().toISOString();
  const releaseNotes =
    typeof entry?.releaseNotes === 'string' && entry.releaseNotes.trim()
      ? entry.releaseNotes.trim()
      : 'IPAFetch 官方更新版本，支持全生态软件源免跨域直连、深链确认导入与双端返回栈优化。';

  const downloadURL =
    ipaAsset?.downloadUrl ||
    `https://github.com/${REPO_FULL}/releases/download/v${cleanVersion}/IPAFetch-unsigned-v${cleanVersion}.ipa`;
  const size =
    typeof ipaAsset?.size === 'number' && Number.isFinite(ipaAsset.size) && ipaAsset.size > 0
      ? ipaAsset.size
      : 0;

  const currentVersionObj = {
    version: cleanVersion,
    date: publishedAt,
    localizedDescription: releaseNotes,
    downloadURL,
    size,
    minOSVersion: '15.0',
  };

  const prevVersions = await readExistingVersions();
  const mergedVersions = [
    currentVersionObj,
    ...prevVersions.filter(
      (v) =>
        v &&
        typeof v === 'object' &&
        String(v.version || '').trim() !== cleanVersion &&
        String(v.downloadURL || '').trim()
    ),
  ].slice(0, 10);

  const sourcePayload = {
    name: 'IPAFetch Official Source',
    identifier: 'com.therenery.ipafetch.source',
    subtitle: '去中心化 IPA 追踪与软件源聚合器官方源',
    description:
      'IPAFetch 官方维护的标准 AltStore / SideStore / TrollApps / Feather / ESign 通用软件源，仅分发开源客户端本体。',
    iconURL: ICON_URL,
    website: `${SITE_URL}/`,
    sourceURL: SOURCE_URL,
    tintColor: '#3B82F6',
    apps: [
      {
        name: 'IPAFetch',
        bundleIdentifier: 'com.therenery.ipafetch',
        developerName: 'Therenery',
        subtitle: '去中心化 IPA 追踪与软件源聚合器',
        localizedDescription:
          '面向 iDroid、TrollStore、SideStore 与 PlayCover 用户的开源 IPA 追踪与多生态软件源聚合工具，支持原生免跨域直连、深链导入与详情下拉查新。',
        iconURL: ICON_URL,
        tintColor: '#3B82F6',
        category: 'utilities',
        version: cleanVersion,
        versionDate: publishedAt,
        versionDescription: releaseNotes,
        downloadURL,
        size,
        minOSVersion: '15.0',
        versions: mergedVersions,
        appPermissions: {
          entitlements: [],
          privacy: {},
        },
      },
    ],
    news: [
      {
        title: `IPAFetch v${cleanVersion} 已发布`,
        identifier: `ipafetch-release-${cleanVersion}`,
        caption: '点击升级即可体验最新改进与修复。',
        date: publishedAt,
        tintColor: '#3B82F6',
        notify: false,
        url: `https://github.com/${REPO_FULL}/releases/tag/v${cleanVersion}`,
      },
    ],
  };

  await fs.mkdir(path.dirname(OUTPUT_SOURCE_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_SOURCE_PATH, `${JSON.stringify(sourcePayload, null, 2)}\n`, 'utf-8');
  console.log(`[DONE] Generated ${OUTPUT_SOURCE_PATH} -> v${cleanVersion} (${downloadURL}, ${size} bytes)`);
}

main().catch((err) => {
  console.error('[ERROR] generate_self_source failed:', err);
  process.exit(1);
});
