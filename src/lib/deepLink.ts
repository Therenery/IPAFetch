import { detectAndDecodeSourceInput } from './sourceKey';
import type { DecodedSourceKey } from './sourceKey';

export type DeepLinkKind = 'subscribe' | 'import' | 'add-repo';
export type DeepLinkSource = 'deeplink' | 'query' | 'clipboard';

export interface ParsedDeepLink {
  kind: DeepLinkKind;
  rawUrl: string;
  source: DeepLinkSource;
  targetUrl?: string;
  sourceKey?: string;
  host?: string;
  decodedPreview?: DecodedSourceKey | null;
}

function parseHttpUrl(raw: string): { url: string; host: string } | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.host) {
      return null;
    }
    return { url: parsed.toString(), host: parsed.host };
  } catch {
    return null;
  }
}

function buildImportLink(
  rawKey: string,
  rawUrl: string,
  source: DeepLinkSource
): ParsedDeepLink | null {
  const trimmedKey = rawKey.trim();
  if (!trimmedKey) {
    return null;
  }
  const decoded = detectAndDecodeSourceInput(trimmedKey);
  if (!decoded) {
    return null;
  }
  const firstRepoHost = decoded.repos[0] ? parseHttpUrl(decoded.repos[0])?.host : undefined;
  return {
    kind: 'import',
    rawUrl,
    source,
    sourceKey: trimmedKey,
    host: firstRepoHost,
    decodedPreview: decoded,
  };
}

export function parseDeepLinkUrl(
  raw: string,
  source: DeepLinkSource = 'deeplink'
): ParsedDeepLink | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol.toLowerCase() !== 'ipafetch:') {
    return null;
  }

  // 兼容 ipafetch://subscribe?url=... 与 ipafetch:///subscribe?url=...
  const action = (parsed.hostname || parsed.pathname.replace(/^\/+/, '').split('/')[0] || '')
    .trim()
    .toLowerCase();

  if (action === 'subscribe' || action === 'add-repo') {
    const rawTarget = parsed.searchParams.get('url') || '';
    const httpInfo = parseHttpUrl(rawTarget);
    if (!httpInfo) {
      return null;
    }
    return {
      kind: action,
      rawUrl: trimmed,
      source,
      targetUrl: httpInfo.url,
      host: httpInfo.host,
      decodedPreview: null,
    };
  }

  if (action === 'import') {
    const rawKey = parsed.searchParams.get('key') || '';
    return buildImportLink(rawKey, trimmed, source);
  }

  return null;
}

export function extractWebQueryDeepLink(search: string): ParsedDeepLink | null {
  const normalized = search.startsWith('?') ? search.slice(1) : search;
  if (!normalized.trim()) {
    return null;
  }

  const params = new URLSearchParams(normalized);
  const subscribeVal = params.get('subscribe');
  if (subscribeVal) {
    const httpInfo = parseHttpUrl(subscribeVal);
    if (httpInfo) {
      return {
        kind: 'subscribe',
        rawUrl: `ipafetch://subscribe?url=${encodeURIComponent(httpInfo.url)}`,
        source: 'query',
        targetUrl: httpInfo.url,
        host: httpInfo.host,
        decodedPreview: null,
      };
    }
  }

  const addRepoVal = params.get('add-repo');
  if (addRepoVal) {
    const httpInfo = parseHttpUrl(addRepoVal);
    if (httpInfo) {
      return {
        kind: 'add-repo',
        rawUrl: `ipafetch://add-repo?url=${encodeURIComponent(httpInfo.url)}`,
        source: 'query',
        targetUrl: httpInfo.url,
        host: httpInfo.host,
        decodedPreview: null,
      };
    }
  }

  const importVal = params.get('import');
  if (importVal) {
    return buildImportLink(
      importVal,
      `ipafetch://import?key=${encodeURIComponent(importVal)}`,
      'query'
    );
  }

  return null;
}

export function stripDeepLinkQueryParams(href: string): string | null {
  try {
    const url = new URL(href);
    const keys = ['subscribe', 'import', 'add-repo'];
    let changed = false;
    for (const key of keys) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (!changed) {
      return null;
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export function parseClipboardSourceCandidate(text: string): ParsedDeepLink | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 50_000) {
    return null;
  }

  if (/^ipafetch:\/\//i.test(trimmed)) {
    return parseDeepLinkUrl(trimmed, 'clipboard');
  }

  if (/^IPAFETCH:/i.test(trimmed)) {
    return buildImportLink(trimmed, trimmed, 'clipboard');
  }

  if (/^source\[[\s\S]+\]$/i.test(trimmed)) {
    return buildImportLink(trimmed, trimmed, 'clipboard');
  }

  // 仅识别包含明显软件源 JSON 特征的纯链接，避免误提示普通网页链接
  if (!/\s/.test(trimmed) && /^https?:\/\//i.test(trimmed)) {
    const httpInfo = parseHttpUrl(trimmed);
    if (!httpInfo) {
      return null;
    }
    const lowerPath = httpInfo.url.split('?')[0].split('#')[0].toLowerCase();
    const looksLikeSource =
      lowerPath.endsWith('.json') ||
      /(?:^|\/)(?:altstore|sidestore|trollapps|playcover|apps\.json|source\.json|repo\.json|pack\.json)(?:$|[/?#])/i.test(
        httpInfo.url
      );
    if (!looksLikeSource) {
      return null;
    }
    return {
      kind: 'add-repo',
      rawUrl: httpInfo.url,
      source: 'clipboard',
      targetUrl: httpInfo.url,
      host: httpInfo.host,
      decodedPreview: null,
    };
  }

  // 完整 JSON 配置包文本
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const decoded = detectAndDecodeSourceInput(trimmed);
    if (decoded && decoded.format === 'ipafetch-pack') {
      return {
        kind: 'import',
        rawUrl: trimmed,
        source: 'clipboard',
        sourceKey: trimmed,
        host: decoded.repos[0] ? parseHttpUrl(decoded.repos[0])?.host : undefined,
        decodedPreview: decoded,
      };
    }
  }

  return null;
}

export function getDeepLinkFingerprint(link: ParsedDeepLink): string {
  if (link.kind === 'import') {
    return `import:${(link.sourceKey || link.rawUrl).trim()}`;
  }
  return `${link.kind}:${(link.targetUrl || link.rawUrl).trim().toLowerCase()}`;
}
