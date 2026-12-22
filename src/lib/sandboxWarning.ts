export interface SandboxRiskInput {
  name?: string;
  description?: string;
  tags?: string[];
  bundleId?: string;
  repo?: string;
  assets?: Array<{ name?: string; format?: string }>;
}

export interface SandboxRiskResult {
  risky: boolean;
  reason?: string;
  matchedKeywords: string[];
}

interface RiskRule {
  label: string;
  pattern: RegExp;
}

const SANDBOX_RISK_RULES: RiskRule[] = [
  { label: 'TrollFools', pattern: /trollfools/i },
  { label: 'TrollDecrypt', pattern: /trolldecrypt/i },
  { label: 'Filza', pattern: /\bfilza\b|filzaescaped/i },
  { label: 'Bootstrap', pattern: /\bbootstrap\b/i },
  { label: 'Serotonin', pattern: /\bserotonin\b/i },
  { label: 'Cowabunga', pattern: /cowabunga/i },
  { label: 'Misaka', pattern: /\bmisaka\b|misakax/i },
  { label: 'MDC', pattern: /\bmdc\b|macdirtycow/i },
  { label: 'KFD', pattern: /\bkfd\b|kernel\s*file\s*descriptor/i },
  { label: 'SpringBoard', pattern: /springboard/i },
  { label: 'unsandboxed', pattern: /unsandboxed|no\s*sandbox|escape\s*sandbox/i },
  { label: 'entitlement', pattern: /\bentitlements?\b/i },
  { label: 'root', pattern: /\broot\s*(?:access|shell|helper|privilege|browser|manager|fs|file)/i },
  { label: 'system exploit', pattern: /system\s*exploit|kernel\s*exploit/i },
  { label: 'dylib inject', pattern: /dylib\s*inject|tweak\s*inject|inject\s+dylib/i },
  { label: '系统注入', pattern: /系统注入|动态库注入|插件注入/ },
  { label: '沙盒逃逸', pattern: /沙盒逃逸|绕过沙盒|解除沙盒|突破沙盒/ },
  { label: '越权', pattern: /越权|系统级权限|root权限|提权工具/i },
];

// 明确无系统越权特征的常见普通开源应用名（避免仅因描述出现“根目录/bootstrap UI”误伤）
const SAFE_ALLOWLIST_PATTERN = /\b(spotube|delta|retroarch|ppsspp|utm|foli|play!|provenance|moonlight|jellyfin|vlc|aidoku|paperback|piliplus|biliyou|readest|kodi|mullvad)\b/i;

export function detectSandboxPrivilegeRisk(input: SandboxRiskInput): SandboxRiskResult {
  const name = (input.name || '').trim();
  const repo = (input.repo || '').trim();
  const bundleId = (input.bundleId || '').trim();
  const tags = Array.isArray(input.tags) ? input.tags.join(' ') : '';
  const description = (input.description || '').trim();

  const identityText = [name, repo, bundleId, tags].filter(Boolean).join(' ');
  const combinedText = [identityText, description].filter(Boolean).join(' ');

  if (!combinedText) {
    return { risky: false, matchedKeywords: [] };
  }

  // 若名称本身命中高置信特权工具名，优先预警
  const identityMatches: string[] = [];
  for (const rule of SANDBOX_RISK_RULES) {
    if (rule.pattern.test(identityText)) {
      identityMatches.push(rule.label);
    }
  }

  if (identityMatches.length > 0) {
    // 防止普通应用名因宽泛词误报
    if (
      SAFE_ALLOWLIST_PATTERN.test(name) &&
      !identityMatches.some((kw) =>
        ['TrollFools', 'TrollDecrypt', 'Filza', 'Serotonin', 'Cowabunga', 'Misaka'].includes(kw)
      )
    ) {
      return { risky: false, matchedKeywords: [] };
    }
    return {
      risky: true,
      reason: `该工具涉及 ${identityMatches.slice(0, 3).join('、')} 等系统级权限特性，在 iDroid 沙盒环境下可能无法生效，建议在支持巨魔的真机环境使用。`,
      matchedKeywords: identityMatches,
    };
  }

  // 普通知名应用不做宽泛描述扫描
  if (SAFE_ALLOWLIST_PATTERN.test(name)) {
    return { risky: false, matchedKeywords: [] };
  }

  const descMatches: string[] = [];
  for (const rule of SANDBOX_RISK_RULES) {
    if (rule.pattern.test(description)) {
      descMatches.push(rule.label);
    }
  }

  // 仅当描述命中明确的越权/沙盒逃逸/系统注入关键词时才触发预警
  const strongDescMatches = descMatches.filter((kw) => kw !== 'Bootstrap');
  if (strongDescMatches.length > 0) {
    return {
      risky: true,
      reason: `该应用描述包含 ${strongDescMatches.slice(0, 3).join('、')} 等特权依赖，在 iDroid 沙盒环境下可能受限或无法正常运行。`,
      matchedKeywords: strongDescMatches,
    };
  }

  return { risky: false, matchedKeywords: [] };
}
