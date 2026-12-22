#!/usr/bin/env node
/**
 * 定时从 GitHub 仓库 raw 地址同步最新双索引到 DATA_DIR，无需重打 Docker 镜像。
 * 用法：node scripts/sync_indexes.mjs [--once] [--out ./data-cache]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const DATA_DIR = path.resolve(
  (outIdx >= 0 && args[outIdx + 1]) || process.env.DATA_DIR || './data-cache'
);
const SOURCE_BASE = (
  process.env.INDEX_SOURCE_BASE ||
  'https://raw.githubusercontent.com/Therenery/IPAFetch/main/public/data'
).replace(/\/+$/, '');

const FILES = ['apps.json', 'repo_apps.json', 'discovered_apps.json'];

async function syncFile(filename) {
  const url = `${SOURCE_BASE}/${filename}`;
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'IPAFetch-IndexSync/0.4' },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await res.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('返回的 JSON 结构无效');
      }
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = path.join(DATA_DIR, `.${filename}.tmp`);
      const destPath = path.join(DATA_DIR, filename);
      await fs.writeFile(tmpPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf-8');
      await fs.rename(tmpPath, destPath);
      console.log(`[SYNC OK] ${filename} -> ${destPath}`);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function main() {
  for (const f of FILES) {
    try {
      await syncFile(f);
    } catch (err) {
      console.error(`[SYNC WARN] ${f} 同步失败:`, err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  }
  try {
    await execFileAsync(process.execPath, [path.join(SCRIPT_DIR, 'generate_self_source.mjs')]);
    console.log('[SYNC OK] public/source.json refreshed');
  } catch (err) {
    console.error('[SYNC WARN] generate_self_source.mjs 执行失败:', err instanceof Error ? err.message : String(err));
  }
}

main();
