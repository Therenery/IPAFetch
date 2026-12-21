import type { ExternalAppTemplate, TelegramBotConfig } from '../types/app';

export const DEFAULT_TELEGRAM_BOTS: TelegramBotConfig[] = [
  {
    id: 'preset-eevee',
    name: 'Eevee Decrypter',
    username: 'eeveedecrypterbot',
    payloadTemplate: '{url}',
    note: '免费常用，单包约 500MB 上限',
    dailyCount: 0,
    dailyCountDate: '',
  },
];

export function renderBotPayload(
  template: string,
  ctx: { url?: string; id?: string; bundleId?: string; name?: string }
): string {
  const safeTemplate = template.trim() || '{url}';
  return safeTemplate
    .replace(/\{url\}/g, ctx.url ?? '')
    .replace(/\{id\}/g, ctx.id ?? '')
    .replace(/\{bundleId\}/g, ctx.bundleId ?? '')
    .replace(/\{name\}/g, ctx.name ?? '');
}

export const LEGACY_PRESET_TEMPLATE_IDS = new Set<string>([
  'preset-appstore',
  'preset-decrypt-day',
  'preset-decryptday',
]);

export const DEFAULT_APP_TEMPLATES: ExternalAppTemplate[] = [
  {
    id: 'preset-armconverter',
    name: 'ARMConverter 脱壳商店 · 需免费注册',
    urlTemplate: 'https://armconverter.com/decryptedappstore/{country}/{name}',
    isPreset: true,
  },
  {
    id: 'preset-bing-ipa',
    name: '全网搜未加密 IPA',
    urlTemplate: 'https://www.bing.com/search?q={name}+{bundleId}+decrypted+ipa',
    isPreset: true,
  },
  {
    id: 'preset-github-ipa',
    name: 'GitHub 搜开源版或插件',
    urlTemplate: 'https://github.com/search?q={name}+ipa&type=repositories',
    isPreset: true,
  },
];

export interface AppTemplateContext {
  id?: string;
  bundleId?: string;
  name?: string;
  country?: string;
  query?: string;
}

const HTTP_PROTOCOL_PATTERN = /^https?:\/\//i;
const PLACEHOLDER_SAMPLE_VALUES: Record<string, string> = {
  id: '414478124',
  bundleId: 'com.example.app',
  name: 'App',
  country: 'cn',
  query: 'App',
};

function hasValidHttpProtocol(urlText: string): boolean {
  if (!HTTP_PROTOCOL_PATTERN.test(urlText)) {
    return false;
  }
  try {
    const parsed = new URL(urlText);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateTemplateInput(
  name: string,
  urlTemplate: string
): { valid: boolean; error?: string } {
  const trimmedName = name.trim();
  if (!trimmedName) {
    return { valid: false, error: '请输入模板名称' };
  }

  const trimmedUrl = urlTemplate.trim();
  if (!trimmedUrl) {
    return { valid: false, error: '请输入 URL 模板' };
  }

  if (!HTTP_PROTOCOL_PATTERN.test(trimmedUrl)) {
    return { valid: false, error: 'URL 模板必须以 http:// 或 https:// 开头' };
  }

  const replaced = trimmedUrl.replace(
    /\{(id|bundleId|name|country|query)\}/g,
    (_, key: string) => encodeURIComponent(PLACEHOLDER_SAMPLE_VALUES[key] ?? 'sample')
  );

  if (!hasValidHttpProtocol(replaced)) {
    return { valid: false, error: 'URL 模板格式无效，请检查占位符与域名' };
  }

  return { valid: true };
}

export function renderAppTemplateUrl(
  urlTemplate: string,
  ctx: AppTemplateContext
): string | null {
  const trimmedUrl = urlTemplate.trim();
  if (!trimmedUrl || !HTTP_PROTOCOL_PATTERN.test(trimmedUrl)) {
    return null;
  }

  const values: Record<string, string> = {
    id: ctx.id ?? '',
    bundleId: ctx.bundleId ?? '',
    name: ctx.name ?? '',
    country: ctx.country ?? '',
    query: ctx.query ?? '',
  };

  const replaced = trimmedUrl.replace(
    /\{(id|bundleId|name|country|query)\}/g,
    (_, key: string) => encodeURIComponent(values[key] ?? '')
  );

  if (!hasValidHttpProtocol(replaced)) {
    return null;
  }

  return replaced;
}
