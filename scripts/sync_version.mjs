#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const checkMode = process.argv.includes('--check');

function readPackageVersion() {
  const pkgPath = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const version = String(pkg.version || '').trim();
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Invalid package.json version: "${version}"`);
  }
  return version;
}

function buildTargets(version) {
  const v = `v${version}`;
  return [
    {
      relPath: 'README.md',
      rules: [
        {
          label: 'Android APK release URL',
          pattern: /releases\/download\/v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\/IPAFetch-android-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.apk/g,
          replacement: `releases/download/${v}/IPAFetch-android-${v}.apk`,
        },
        {
          label: 'iOS IPA release URL',
          pattern: /releases\/download\/v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\/IPAFetch-unsigned-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.ipa/g,
          replacement: `releases/download/${v}/IPAFetch-unsigned-${v}.ipa`,
        },
        {
          label: 'Web zip release URL',
          pattern: /releases\/download\/v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\/IPAFetch-web-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.zip/g,
          replacement: `releases/download/${v}/IPAFetch-web-${v}.zip`,
        },
      ],
    },
    {
      relPath: 'README_EN.md',
      rules: [
        {
          label: 'Android APK release URL',
          pattern: /releases\/download\/v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\/IPAFetch-android-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.apk/g,
          replacement: `releases/download/${v}/IPAFetch-android-${v}.apk`,
        },
        {
          label: 'iOS IPA release URL',
          pattern: /releases\/download\/v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\/IPAFetch-unsigned-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.ipa/g,
          replacement: `releases/download/${v}/IPAFetch-unsigned-${v}.ipa`,
        },
        {
          label: 'Web zip release URL',
          pattern: /releases\/download\/v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\/IPAFetch-web-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.zip/g,
          replacement: `releases/download/${v}/IPAFetch-web-${v}.zip`,
        },
      ],
    },
    {
      relPath: 'landing/index.html',
      rules: [
        {
          label: 'JSON-LD softwareVersion',
          pattern: /"softwareVersion":\s*"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?"/g,
          replacement: `"softwareVersion": "${version}"`,
        },
        {
          label: 'hero-version',
          pattern: /(<span id="hero-version">)v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(<\/span>)/g,
          replacement: `$1${v}$2`,
        },
        {
          label: 'preview-version-label',
          pattern: /(<span class="device-title" id="preview-version-label">)IPAFetch v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(<\/span>)/g,
          replacement: `$1IPAFetch ${v}$2`,
        },
        {
          label: 'android-version',
          pattern: /(<span class="pkg-badge" id="android-version">)v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(<\/span>)/g,
          replacement: `$1${v}$2`,
        },
        {
          label: 'ios-version',
          pattern: /(<span class="pkg-badge" id="ios-version">)v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(<\/span>)/g,
          replacement: `$1${v}$2`,
        },
        {
          label: 'Android APK filename/href',
          pattern: /IPAFetch-android-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.apk/g,
          replacement: `IPAFetch-android-${v}.apk`,
        },
        {
          label: 'iOS IPA filename/href',
          pattern: /IPAFetch-unsigned-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.ipa/g,
          replacement: `IPAFetch-unsigned-${v}.ipa`,
        },
      ],
    },
    {
      relPath: 'android/app/build.gradle.kts',
      rules: [
        {
          label: 'versionName fallback',
          pattern: /(versionName\s*=\s*envVersionName\s*\?:\s*")\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(")/g,
          replacement: `$1${version}$2`,
        },
      ],
    },
    {
      relPath: 'ios/project.yml',
      rules: [
        {
          label: 'MARKETING_VERSION',
          pattern: /(MARKETING_VERSION:\s*")\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(")/g,
          replacement: `$1${version}$2`,
        },
      ],
    },
  ];
}

function main() {
  const version = readPackageVersion();
  const targets = buildTargets(version);
  const issues = [];
  const updatedFiles = [];

  for (const target of targets) {
    const absPath = path.join(ROOT, target.relPath);
    if (!fs.existsSync(absPath)) {
      issues.push(`${target.relPath}: file not found`);
      continue;
    }

    const original = fs.readFileSync(absPath, 'utf8');
    let next = original;

    for (const rule of target.rules) {
      const matches = [...next.matchAll(rule.pattern)];
      if (matches.length === 0) {
        issues.push(`${target.relPath}: anchor not found for "${rule.label}"`);
        continue;
      }

      const replaced = next.replace(rule.pattern, rule.replacement);
      if (replaced !== next) {
        if (checkMode) {
          const found = [...new Set(matches.map((m) => m[0]))].join(', ');
          issues.push(`${target.relPath}: version drift in "${rule.label}" (found: ${found})`);
        } else {
          next = replaced;
        }
      }
    }

    if (!checkMode && next !== original) {
      fs.writeFileSync(absPath, next, 'utf8');
      updatedFiles.push(target.relPath);
    }
  }

  if (issues.length > 0) {
    console.error(`[version] ${checkMode ? 'Check failed' : 'Sync completed with errors'} (target=${version}):`);
    for (const issue of issues) {
      console.error(`  - ${issue}`);
    }
    process.exit(1);
  }

  if (checkMode) {
    console.log(`[version] All ${targets.length} files match package.json version ${version}.`);
  } else if (updatedFiles.length > 0) {
    console.log(`[version] Synced version ${version} to: ${updatedFiles.join(', ')}`);
  } else {
    console.log(`[version] Already up to date at version ${version}.`);
  }
}

main();
