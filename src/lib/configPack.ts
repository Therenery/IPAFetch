import type { AltStoreRepoEntry, ExternalAppTemplate, TelegramBotConfig } from '../types/app';
import { DEFAULT_CORS_PROXIES } from './altstore';
import { stripShareAttributionFooter } from './appVersion';
import { validateExternalTemplate } from './externalTemplates';
import { buildGatewayProxyUrl } from './gateway';
import { hasNativeFetchBridge, nativeFetchText } from './nativeBridge';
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
  externalTemplates?: ConfigPackTemplateItem[];
  bots?: TelegramBotConfig[];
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
  const trimmed = stripShareAttributionFooter(rawText);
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

  const bots: TelegramBotConfig[] = [];
  const seenBots = new Set<string>();
  const rawBots = Array.isArray(obj.bots)
    ? obj.bots
    : Array.isArray(obj.telegramBots)
      ? obj.telegramBots
      : [];
  for (const item of rawBots) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<TelegramBotConfig>;
    const username = String(rec.username || '')
      .trim()
      .replace(/^@+/, '')
      .replace(/^https?:\/\/t\.me\//i, '')
      .split(/[/?#]/)[0]
      .trim();
    if (!/^[A-Za-z0-9_]{3,64}$/.test(username)) continue;
    const key = username.toLowerCase();
    if (seenBots.has(key)) continue;
    seenBots.add(key);
    bots.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `bot-${key}`,
      name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : username,
      username,
      payloadTemplate:
        typeof rec.payloadTemplate === 'string' && rec.payloadTemplate.trim()
          ? rec.payloadTemplate.trim()
          : '{url}',
      ...(typeof rec.note === 'string' && rec.note.trim() ? { note: rec.note.trim() } : {}),
      dailyCount: 0,
      dailyCountDate: '',
    });
  }

  const externalTemplates: ConfigPackTemplateItem[] = [];
  const seenExternalTemplates = new Set<string>();
  if (Array.isArray(obj.externalTemplates)) {
    for (const item of obj.externalTemplates) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const tName = typeof rec.name === 'string' ? rec.name.trim() : '';
      const tUrl = typeof rec.urlTemplate === 'string' ? rec.urlTemplate.trim() : '';
      if (!validateExternalTemplate(tName, tUrl).valid) continue;
      const key = tUrl.toLowerCase();
      if (seenExternalTemplates.has(key)) continue;
      seenExternalTemplates.add(key);
      externalTemplates.push({ name: tName, urlTemplate: tUrl });
    }
  }

  if (
    repos.length === 0 &&
    templates.length === 0 &&
    externalTemplates.length === 0 &&
    bots.length === 0
  ) {
    throw new Error('配置包中未包含有效的软件源、查询模板或机器人配置');
  }

  return {
    format: 'ipafetch-pack',
    version: 1,
    name,
    description,
    repos,
    templates,
    ...(externalTemplates.length > 0 ? { externalTemplates } : {}),
    ...(bots.length > 0 ? { bots } : {}),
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

  let lastReason = '无法拉取配置包';
  if (hasNativeFetchBridge()) {
    try {
      const text = await nativeFetchText(trimmed, FETCH_TIMEOUT_MS);
      return parseConfigPackJson(text);
    } catch (err) {
      lastReason = err instanceof Error ? err.message : String(err);
    }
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
  description = '包含自定义软件源、外部查询模板与机器人池，可在 IPAFetch 软件源页一键导入。',
  telegramBots?: TelegramBotConfig[],
  externalTemplates?: ConfigPackTemplateItem[]
): IPAFetchConfigPack {
  const repos = Array.from(
    new Set(customRepos.map((r) => r.sourceUrl.trim()).filter((u) => isValidHttpUrl(u)))
  );
  const templates = appTemplates
    .filter((t) => !t.isPreset && validateTemplateInput(t.name, t.urlTemplate).valid)
    .map((t) => ({ name: t.name.trim(), urlTemplate: t.urlTemplate.trim() }));
  const cleanExternalTemplates = Array.isArray(externalTemplates)
    ? externalTemplates
        .filter((t) => validateExternalTemplate(t.name, t.urlTemplate).valid)
        .map((t) => ({ name: t.name.trim(), urlTemplate: t.urlTemplate.trim() }))
    : [];
  const bots = Array.isArray(telegramBots)
    ? telegramBots.map((b) => ({
        id: b.id,
        name: b.name,
        username: b.username,
        payloadTemplate: b.payloadTemplate || '{url}',
        ...(b.note ? { note: b.note } : {}),
        dailyCount: 0,
        dailyCountDate: '',
      }))
    : undefined;

  return {
    format: 'ipafetch-pack',
    version: 1,
    name,
    description,
    repos,
    templates,
    ...(cleanExternalTemplates.length > 0 ? { externalTemplates: cleanExternalTemplates } : {}),
    ...(bots && bots.length > 0 ? { bots } : {}),
  };
}
