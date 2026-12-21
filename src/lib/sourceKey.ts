import type { TelegramBotConfig } from '../types/app';
import type { ConfigPackTemplateItem } from './configPack';
import { validateTemplateInput } from './templates';

export type SourceKeyFormat =
  | 'ipafetch-key'
  | 'esign'
  | 'base64-list'
  | 'ipafetch-pack'
  | 'url-list';

export interface DecodedSourceKey {
  format: SourceKeyFormat;
  label: string;
  repos: string[];
  templates: ConfigPackTemplateItem[];
  bots: TelegramBotConfig[];
  name?: string;
  description?: string;
}

const IPAFETCH_PREFIX = 'IPAFETCH:';
const HTTP_URL_REGEX = /https?:\/\/[^\s"'<>\]\)[,;]+/gi;
const ESIGN_WRAPPER_REGEX = /^\s*source\[([\s\S]+)\]\s*$/i;
const PURE_BASE64_REGEX = /^[A-Za-z0-9+/=_-]{12,}$/;

// 常见公开 ESign 源口令混淆 XOR 候选密钥（按开源社区常见实现顺序尝试）
const ESIGN_XOR_CANDIDATES: string[] = [
  'esign',
  'ESign',
  'yyy',
  '123456',
  'source',
  'altstore',
  'ipa',
];

function isValidHttpUrl(raw: string): boolean {
  if (!/^https?:\/\//i.test(raw)) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function extractUniqueUrls(text: string): string[] {
  const normalized = text.replace(/\[F\$\]/gi, '\n');
  const matches = normalized.match(HTTP_URL_REGEX) || [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const raw of matches) {
    const cleaned = raw.trim().replace(/[.,;:!?]+$/, '');
    if (!isValidHttpUrl(cleaned)) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    urls.push(cleaned);
  }
  return urls;
}

function bytesToUrlSafeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64ToBytes(raw: string): Uint8Array {
  const cleaned = raw.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (cleaned.length % 4)) % 4;
  const padded = cleaned + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function xorBytesWithKey(bytes: Uint8Array, key: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    out[i] = bytes[i] ^ key[i % key.length];
  }
  return out;
}

function sanitizeBotItem(raw: unknown): TelegramBotConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Partial<TelegramBotConfig>;
  const username = String(rec.username || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/^https?:\/\/t\.me\//i, '')
    .split(/[/?#]/)[0]
    .trim();
  if (!/^[A-Za-z0-9_]{3,64}$/.test(username)) {
    return null;
  }
  const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : username;
  const payloadTemplate =
    typeof rec.payloadTemplate === 'string' && rec.payloadTemplate.trim()
      ? rec.payloadTemplate.trim()
      : '{url}';
  const id =
    typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim()
      : `bot-${username.toLowerCase()}`;
  return {
    id,
    name,
    username,
    payloadTemplate,
    note: typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim() : undefined,
    dailyCount: 0,
    dailyCountDate: '',
  };
}

function normalizeTemplatesList(raw: unknown): ConfigPackTemplateItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ConfigPackTemplateItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const urlTemplate = typeof rec.urlTemplate === 'string' ? rec.urlTemplate.trim() : '';
    if (!validateTemplateInput(name, urlTemplate).valid) continue;
    const key = urlTemplate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, urlTemplate });
  }
  return out;
}

function normalizeBotsList(raw: unknown): TelegramBotConfig[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TelegramBotConfig[] = [];
  for (const item of raw) {
    const bot = sanitizeBotItem(item);
    if (!bot) continue;
    const key = bot.username.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(bot);
  }
  return out;
}

export function encodeIPAFetchKey(pack: {
  name?: string;
  description?: string;
  repos: string[];
  templates?: ConfigPackTemplateItem[];
  bots?: TelegramBotConfig[];
}): string {
  const cleanRepos = Array.from(
    new Set(pack.repos.map((u) => u.trim()).filter((u) => isValidHttpUrl(u)))
  );
  const cleanTemplates = normalizeTemplatesList(pack.templates ?? []);
  const cleanBots = (pack.bots ?? []).map((b) => ({
    name: b.name,
    username: b.username,
    payloadTemplate: b.payloadTemplate || '{url}',
    ...(b.note ? { note: b.note } : {}),
  }));

  const payload = {
    v: 1,
    ...(pack.name ? { name: pack.name } : {}),
    repos: cleanRepos,
    ...(cleanTemplates.length > 0 ? { templates: cleanTemplates } : {}),
    ...(cleanBots.length > 0 ? { bots: cleanBots } : {}),
  };

  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return `${IPAFETCH_PREFIX}${bytesToUrlSafeBase64(bytes)}`;
}

export function decodeIPAFetchKey(raw: string): DecodedSourceKey {
  const trimmed = raw.trim();
  if (!trimmed.toUpperCase().startsWith(IPAFETCH_PREFIX)) {
    throw new Error('口令缺少 IPAFETCH: 前缀');
  }
  const encoded = trimmed.slice(IPAFETCH_PREFIX.length).trim();
  if (!encoded) {
    throw new Error('IPAFetch 紧凑口令内容为空');
  }
  let parsed: unknown;
  try {
    const bytes = decodeBase64ToBytes(encoded);
    parsed = JSON.parse(bytesToUtf8(bytes));
  } catch {
    throw new Error('IPAFetch 紧凑口令解码失败，请确认内容完整未被截断');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('IPAFetch 紧凑口令结构无效');
  }
  const obj = parsed as Record<string, unknown>;
  const repos = Array.isArray(obj.repos)
    ? Array.from(
        new Set(
          obj.repos
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim())
            .filter((x) => isValidHttpUrl(x))
        )
      )
    : [];
  const templates = normalizeTemplatesList(obj.templates);
  const bots = normalizeBotsList(obj.bots);

  if (repos.length === 0 && templates.length === 0 && bots.length === 0) {
    throw new Error('IPAFetch 紧凑口令中未包含有效的软件源、模板或机器人配置');
  }

  return {
    format: 'ipafetch-key',
    label: 'IPAFetch 紧凑口令',
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined,
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : undefined,
    repos,
    templates,
    bots,
  };
}

function tryDecodeEsignBytes(bytes: Uint8Array): string[] {
  // 1. 直接 UTF-8 明文或 [F$] 分隔
  const plainText = bytesToUtf8(bytes);
  const directUrls = extractUniqueUrls(plainText);
  if (directUrls.length > 0) {
    return directUrls;
  }

  // 2. 尝试常见重复 XOR 密钥
  const encoder = new TextEncoder();
  for (const keyText of ESIGN_XOR_CANDIDATES) {
    const decoded = bytesToUtf8(xorBytesWithKey(bytes, encoder.encode(keyText)));
    const urls = extractUniqueUrls(decoded);
    if (urls.length > 0) {
      return urls;
    }
  }

  // 3. 尝试单字节 XOR 推导（目标前缀 "http"）
  const httpPrefix = [0x68, 0x74, 0x74, 0x70];
  if (bytes.length >= 8) {
    const candidateKey = bytes[0] ^ httpPrefix[0];
    const looksLikeHttp = httpPrefix.every((b, idx) => (bytes[idx] ^ candidateKey) === b);
    if (looksLikeHttp) {
      const decoded = bytesToUtf8(xorBytesWithKey(bytes, new Uint8Array([candidateKey])));
      const urls = extractUniqueUrls(decoded);
      if (urls.length > 0) {
        return urls;
      }
    }
  }

  return [];
}

export function decodeEsignSourceKey(raw: string): DecodedSourceKey {
  const match = ESIGN_WRAPPER_REGEX.exec(raw.trim());
  if (!match) {
    throw new Error('不是有效的 ESign source[...] 口令');
  }
  const inner = match[1].trim();
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64ToBytes(inner);
  } catch {
    throw new Error('无法解析该 ESign 源口令，Base64 内容已损坏或不完整');
  }

  const urls = tryDecodeEsignBytes(bytes);
  if (urls.length === 0) {
    throw new Error('无法解析该 ESign 源口令，可能使用了未公开的加密变体');
  }

  return {
    format: 'esign',
    label: 'ESign 源口令',
    repos: urls,
    templates: [],
    bots: [],
  };
}

export function decodeSourceInput(raw: string): DecodedSourceKey {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('请输入软件源链接、源口令或配置包 JSON');
  }

  // 1. IPAFetch 紧凑口令
  if (trimmed.toUpperCase().startsWith(IPAFETCH_PREFIX)) {
    return decodeIPAFetchKey(trimmed);
  }

  // 2. ESign source[...] 口令
  if (ESIGN_WRAPPER_REGEX.test(trimmed)) {
    return decodeEsignSourceKey(trimmed);
  }

  // 3. JSON 配置包
  if (trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('JSON 格式无效，请检查内容是否完整');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('配置包 JSON 必须是对象结构');
    }
    const obj = parsed as Record<string, unknown>;
    const repos = Array.isArray(obj.repos)
      ? Array.from(
          new Set(
            obj.repos
              .filter((x): x is string => typeof x === 'string')
              .map((x) => x.trim())
              .filter((x) => isValidHttpUrl(x))
          )
        )
      : [];
    const templates = normalizeTemplatesList(obj.templates);
    const bots = normalizeBotsList(obj.bots ?? obj.telegramBots);
    if (repos.length === 0 && templates.length === 0 && bots.length === 0) {
      throw new Error('配置包 JSON 中未包含有效的软件源、模板或机器人配置');
    }
    return {
      format: 'ipafetch-pack',
      label: '配置包 JSON',
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined,
      description:
        typeof obj.description === 'string' && obj.description.trim()
          ? obj.description.trim()
          : undefined,
      repos,
      templates,
      bots,
    };
  }

  // 4. 明文 URL 或 [F$] 分隔列表
  const plainUrls = extractUniqueUrls(trimmed);
  if (plainUrls.length > 0) {
    return {
      format: 'url-list',
      label: plainUrls.length > 1 ? '多条源链接' : '软件源链接',
      repos: plainUrls,
      templates: [],
      bots: [],
    };
  }

  // 5. FlareStore / 通用 Base64 源列表
  const compact = trimmed.replace(/\s+/g, '');
  if (PURE_BASE64_REGEX.test(compact)) {
    try {
      const bytes = decodeBase64ToBytes(compact);
      const text = bytesToUtf8(bytes);
      const urls = extractUniqueUrls(text);
      if (urls.length > 0) {
        return {
          format: 'base64-list',
          label: 'Base64 源列表',
          repos: urls,
          templates: [],
          bots: [],
        };
      }
    } catch {
      // 交由下方统一错误提示
    }
  }

  throw new Error('未识别到有效的源链接、source[...]、IPAFETCH: 口令、Base64 列表或 JSON 配置包');
}

export function detectAndDecodeSourceInput(raw: string): DecodedSourceKey | null {
  if (!raw.trim()) return null;
  try {
    return decodeSourceInput(raw);
  } catch {
    return null;
  }
}

export function formatDecodedSummary(decoded: DecodedSourceKey): string {
  const parts: string[] = [];
  if (decoded.repos.length > 0) {
    parts.push(`${decoded.repos.length} 个软件源`);
  }
  if (decoded.templates.length > 0) {
    parts.push(`${decoded.templates.length} 个模板`);
  }
  if (decoded.bots.length > 0) {
    parts.push(`${decoded.bots.length} 个机器人`);
  }
  return `已识别为${decoded.label}，解析出 ${parts.join('、')}`;
}
