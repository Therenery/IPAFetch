export interface ExternalJumpTemplate {
  id: string;
  name: string;
  urlTemplate: string;
}

export interface ExternalTemplateContext {
  trackId?: string;
  id?: string;
  bundleId?: string;
  name?: string;
  country?: string;
}

/**
 * 默认外部跳转模板严格保持为空，不硬编码任何第三方商业站或砸壳站域名。
 */
export const DEFAULT_EXTERNAL_TEMPLATES: ExternalJumpTemplate[] = [];

const HTTPS_ONLY_RE = /^https:\/\//i;
const PLACEHOLDER_RE = /\{(trackId|id|bundleId|name|country)\}/g;

const SAMPLE_VALUES: Record<string, string> = {
  trackId: '414478124',
  id: '414478124',
  bundleId: 'com.example.app',
  name: 'SampleApp',
  country: 'cn',
};

function isValidHttpsUrl(raw: string): boolean {
  if (!HTTPS_ONLY_RE.test(raw)) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateExternalTemplate(
  name: string,
  urlTemplate: string
): { valid: boolean; error?: string } {
  const cleanName = (name || '').trim();
  if (!cleanName) {
    return { valid: false, error: '请输入模板名称' };
  }

  const cleanUrl = (urlTemplate || '').trim();
  if (!cleanUrl) {
    return { valid: false, error: '请输入 URL 模板' };
  }

  if (!HTTPS_ONLY_RE.test(cleanUrl)) {
    return { valid: false, error: '仅支持 https:// 开头的安全链接模板' };
  }

  const sampleRendered = cleanUrl.replace(PLACEHOLDER_RE, (_, key: string) =>
    encodeURIComponent(SAMPLE_VALUES[key] ?? 'sample')
  );
  if (!isValidHttpsUrl(sampleRendered)) {
    return { valid: false, error: 'URL 模板格式无效，请检查域名与占位符' };
  }

  return { valid: true };
}

export function renderExternalTemplateUrl(
  urlTemplate: string,
  ctx: ExternalTemplateContext
): string | null {
  const cleanUrl = (urlTemplate || '').trim();
  if (!cleanUrl || !HTTPS_ONLY_RE.test(cleanUrl)) {
    return null;
  }

  const resolvedTrackId = ctx.trackId ?? ctx.id ?? '';
  const values: Record<string, string> = {
    trackId: resolvedTrackId,
    id: resolvedTrackId,
    bundleId: ctx.bundleId ?? '',
    name: ctx.name ?? '',
    country: ctx.country ?? '',
  };

  const rendered = cleanUrl.replace(PLACEHOLDER_RE, (_, key: string) =>
    encodeURIComponent(values[key] ?? '')
  );

  return isValidHttpsUrl(rendered) ? rendered : null;
}

export function normalizeExternalTemplate(raw: unknown): ExternalJumpTemplate | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Partial<ExternalJumpTemplate>;
  const name = typeof rec.name === 'string' ? rec.name.trim() : '';
  const urlTemplate = typeof rec.urlTemplate === 'string' ? rec.urlTemplate.trim() : '';
  if (!validateExternalTemplate(name, urlTemplate).valid) {
    return null;
  }
  const id =
    typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim()
      : `ext-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return { id, name, urlTemplate };
}
