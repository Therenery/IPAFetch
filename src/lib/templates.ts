import type { ExternalAppTemplate } from '../types/app';

export const DEFAULT_APP_TEMPLATES: ExternalAppTemplate[] = [
  {
    id: 'preset-appstore',
    name: 'App Store 官方页面',
    urlTemplate: 'https://apps.apple.com/{country}/app/id{id}',
    isPreset: true,
  },
  {
    id: 'preset-github-ipa',
    name: 'GitHub 搜索相关 IPA / 插件',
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

const HTTP_SCHEME_PREFIX = /^https?:\/\//i;

function isAllowedHttpProtocol(protocol: string): boolean {
  return protocol === 'http:' || protocol === 'https:';
}

function replacePlaceholders(urlTemplate: string, ctx: AppTemplateContext): string {
  const values: Record<string, string> = {
    id: ctx.id ?? '',
    bundleId: ctx.bundleId ?? '',
    name: ctx.name ?? '',
    country: ctx.country ?? '',
    query: ctx.query ?? '',
  };

  return urlTemplate.replace(/\{(id|bundleId|name|country|query)\}/g, (_, key: string) =>
    encodeURIComponent(values[key] ?? '')
  );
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
    return { valid: false, error: '请输入链接模板' };
  }

  if (!HTTP_SCHEME_PREFIX.test(trimmedUrl)) {
    return { valid: false, error: '链接模板必须以 http:// 或 https:// 开头' };
  }

  const rendered = renderAppTemplateUrl(trimmedUrl, {
    id: '123456',
    bundleId: 'com.example.app',
    name: 'Example',
    country: 'cn',
    query: 'example',
  });

  if (!rendered) {
    return { valid: false, error: '链接模板格式无效，请检查占位符与域名拼写' };
  }

  return { valid: true };
}

export function renderAppTemplateUrl(
  urlTemplate: string,
  ctx: AppTemplateContext
): string | null {
  if (typeof urlTemplate !== 'string') {
    return null;
  }
  const trimmed = urlTemplate.trim();
  if (!trimmed || !HTTP_SCHEME_PREFIX.test(trimmed)) {
    return null;
  }

  const candidate = replacePlaceholders(trimmed, ctx);
  try {
    const parsed = new URL(candidate);
    if (!isAllowedHttpProtocol(parsed.protocol)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
