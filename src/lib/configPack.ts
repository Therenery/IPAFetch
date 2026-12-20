import type { AltStoreRepoEntry, ExternalAppTemplate } from '../types/app';
import { DEFAULT_CORS_PROXIES } from './altstore';
import { buildGatewayProxyUrl } from './gateway';
import { validateTemplateInput } from './templates';

export interface ConfigPackTemplateItem {
  name: string;
  urlTemplate: string;
}

export interface IPAFetchConfigPack {
  format: 'ipafetch-pack';
  version: 1;
  name: string;
  description?: string;
  repos: string[];
  templates: ConfigPackTemplateItem[];
}

const HTTP_URL_PATTERN = /^https?:\/\//i;
const FETCH_TIMEOUT_MS = 12_000;

function isValidHttpUrl(raw: string): boolean {
  if (!HTTP_URL_PATTERN.test(raw)) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function parseConfigPackJson(rawText: string): IPAFetchConfigPack {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('请填写配置包 JSON 内容或 URL');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('配置包 JSON 解析失败，请检查格式');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('配置包必须是 JSON 对象');
  }

  const obj = parsed as Record<string, unknown>;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '社区配置包';
  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim()
      : undefined;

  const repos: string[] = [];
  const seenRepos = new Set<string>();
  if (Array.isArray(obj.repos)) {
    for (const item of obj.repos) {
      if (typeof item !== 'string') continue;
      const url = item.trim();
      if (!isValidHttpUrl(url)) continue;
      const key = url.toLowerCase();
      if (seenRepos.has(key)) continue;
      seenRepos.add(key);
      repos.push(url);
    }
  }

  const templates: ConfigPackTemplateItem[] = [];
  const seenTemplates = new Set<string>();
  if (Array.isArray(obj.templates)) {
    for (const item of obj.templates) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const tName = typeof rec.name === 'string' ? rec.name.trim() : '';
      const tUrl = typeof rec.urlTemplate === 'string' ? rec.urlTemplate.trim() : '';
      if (!validateTemplateInput(tName, tUrl).valid) {
        continue;
      }
      const key = tUrl.toLowerCase();
      if (seenTemplates.has(key)) continue;
      seenTemplates.add(key);
      templates.push({ name: tName, urlTemplate: tUrl });
    }
  }

  if (repos.length === 0 && templates.length === 0) {
    throw new Error('配置包中未包含有效的软件源或查询模板');
  }

  return {
    format: 'ipafetch-pack',
    version: 1,
    name,
    description,
    repos,
    templates,
  };
}

async function fetchTextWithTimeout(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function loadConfigPackFromInput(input: string): Promise<IPAFetchConfigPack> {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('请输入配置包链接或粘贴 JSON 文本');
  }

  if (trimmed.startsWith('{')) {
    return parseConfigPackJson(trimmed);
  }

  if (!isValidHttpUrl(trimmed)) {
    throw new Error('请输入有效的 http/https 链接，或以 { 开头的 JSON 文本');
  }

  const candidates: string[] = [];
  const gatewayUrl = await buildGatewayProxyUrl(trimmed);
  if (gatewayUrl) {
    candidates.push(gatewayUrl.startsWith('/api/') ? `.${gatewayUrl}` : gatewayUrl);
  }
  candidates.push(trimmed);
  for (const proxy of DEFAULT_CORS_PROXIES) {
    candidates.push(`${proxy}${encodeURIComponent(trimmed)}`);
  }

  let lastReason = '无法拉取配置包';
  for (const target of candidates) {
    try {
      const text = await fetchTextWithTimeout(target);
      return parseConfigPackJson(text);
    } catch (err) {
      lastReason = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(`拉取配置包失败：${lastReason}`);
}

export function buildShareableConfigPack(
  customRepos: AltStoreRepoEntry[],
  appTemplates: ExternalAppTemplate[],
  name = '我的 IPAFetch 配置包',
  description = '包含自定义软件源与外部查询模板，可在 IPAFetch 软件源页一键导入。'
): IPAFetchConfigPack {
  const repos = Array.from(
    new Set(customRepos.map((r) => r.sourceUrl.trim()).filter((u) => isValidHttpUrl(u)))
  );
  const templates = appTemplates
    .filter((t) => !t.isPreset && validateTemplateInput(t.name, t.urlTemplate).valid)
    .map((t) => ({ name: t.name.trim(), urlTemplate: t.urlTemplate.trim() }));

  return {
    format: 'ipafetch-pack',
    version: 1,
    name,
    description,
    repos,
    templates,
  };
}
