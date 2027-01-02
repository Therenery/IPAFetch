import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { DownloadCloud, ExternalLink, Globe, KeyRound, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import {
  OFFICIAL_REPO_URL,
  OFFICIAL_SITE_URL,
  getCurrentAppVersion,
} from '../lib/appVersion';
import type { GitHubMirrorConfig } from '../lib/downloadMirror';
import { normalizeMirrorPrefix } from '../lib/downloadMirror';
import { validateExternalTemplate } from '../lib/externalTemplates';
import type { ExternalJumpTemplate } from '../lib/externalTemplates';
import { openExternalUrlNative } from '../lib/nativeBridge';
import { clearGitHubPat, loadGitHubPat, saveGitHubPat } from '../lib/storage';
import type { GitHubRateLimitInfo } from '../types/app';

interface NetworkSettingsModalProps {
  open: boolean;
  onClose: () => void;
  mirror: GitHubMirrorConfig;
  onSaveMirror: (next: GitHubMirrorConfig) => void;
  preferFirefox?: boolean;
  onTogglePreferFirefox?: (next: boolean) => void;
  externalTemplates?: ExternalJumpTemplate[];
  onAddExternalTemplate?: (tpl: ExternalJumpTemplate) => void;
  onRemoveExternalTemplate?: (id: string) => void;
  requireDisclaimerThen?: (action: () => void) => void;
  latestRelease?: { version: string; url: string } | null;
  checkingAppRelease?: boolean;
  onCheckAppRelease?: () => void;
  onToast: (msg: string) => void;
  rateLimit?: GitHubRateLimitInfo | null;
}

export function NetworkSettingsModal({
  open,
  onClose,
  mirror,
  onSaveMirror,
  preferFirefox = false,
  onTogglePreferFirefox,
  externalTemplates = [],
  onAddExternalTemplate,
  onRemoveExternalTemplate,
  requireDisclaimerThen,
  latestRelease = null,
  checkingAppRelease = false,
  onCheckAppRelease,
  onToast,
  rateLimit = null,
}: NetworkSettingsModalProps) {
  const [mirrorEnabled, setMirrorEnabled] = useState(mirror.enabled);
  const [prefixDraft, setPrefixDraft] = useState(mirror.prefix);
  const [mirrorError, setMirrorError] = useState<string | null>(null);

  const [extTplName, setExtTplName] = useState('');
  const [extTplUrl, setExtTplUrl] = useState('');
  const [extTplError, setExtTplError] = useState<string | null>(null);

  const [hasPat, setHasPat] = useState<boolean>(() => Boolean(loadGitHubPat()));
  const [patDraft, setPatDraft] = useState('');

  useEffect(() => {
    if (!open) return;
    setMirrorEnabled(mirror.enabled);
    setPrefixDraft(mirror.prefix);
    setMirrorError(null);
    setHasPat(Boolean(loadGitHubPat()));
    setPatDraft('');
  }, [open, mirror]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleToggleMirror = () => {
    const nextEnabled = !mirrorEnabled;
    setMirrorEnabled(nextEnabled);
    setMirrorError(null);
    if (!nextEnabled) {
      onSaveMirror({ enabled: false, prefix: mirror.prefix });
      onToast('已关闭 GitHub 下载加速，恢复直连');
    }
  };

  const handleSaveMirror = (event: FormEvent) => {
    event.preventDefault();
    if (!mirrorEnabled) {
      const trimmed = prefixDraft.trim();
      if (trimmed) {
        const normalized = normalizeMirrorPrefix(trimmed);
        if (!normalized) {
          setMirrorError('加速前缀仅支持合法的 https:// 地址');
          return;
        }
        onSaveMirror({ enabled: false, prefix: normalized });
      } else {
        onSaveMirror({ enabled: false, prefix: '' });
      }
      setMirrorError(null);
      onToast('已保存设置（当前为直连模式）');
      return;
    }

    const normalized = normalizeMirrorPrefix(prefixDraft);
    if (!normalized) {
      setMirrorError('请输入合法的 https:// 加速前缀地址');
      return;
    }
    setMirrorError(null);
    setPrefixDraft(normalized);
    onSaveMirror({ enabled: true, prefix: normalized });
    onToast('已开启 GitHub 下载加速');
  };

  const handleSavePat = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = patDraft.trim();
    if (!cleaned) {
      onToast('请输入 GitHub Token');
      return;
    }
    saveGitHubPat(cleaned);
    setHasPat(true);
    setPatDraft('');
    onToast('已保存本地 Token');
  };

  const handleClearPat = () => {
    clearGitHubPat();
    setHasPat(false);
    setPatDraft('');
    onToast('已清除本地 Token');
  };

  const handleAddExtTemplate = (event: FormEvent) => {
    event.preventDefault();
    const check = validateExternalTemplate(extTplName, extTplUrl);
    if (!check.valid) {
      setExtTplError(check.error || '模板格式无效');
      return;
    }
    const commitAdd = () => {
      onAddExternalTemplate?.({
        id: `ext-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: extTplName.trim(),
        urlTemplate: extTplUrl.trim(),
      });
      setExtTplName('');
      setExtTplUrl('');
      setExtTplError(null);
      onToast('已添加外部跳转模板');
    };
    if (requireDisclaimerThen) {
      requireDisclaimerThen(commitAdd);
    } else {
      commitAdd();
    }
  };

  const resetMinutes =
    rateLimit?.resetAt && rateLimit.resetAt > Date.now()
      ? Math.max(1, Math.ceil((rateLimit.resetAt - Date.now()) / 60_000))
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="network-settings-title"
        data-network-settings-modal="true"
        style={{ paddingBottom: 'max(1.25rem, var(--safe-bottom))' }}
        className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2
            id="network-settings-title"
            className="text-base font-semibold text-slate-900 dark:text-zinc-50"
          >
            网络与下载设置
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭网络设置"
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <section className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/40">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <DownloadCloud className="h-4 w-4 shrink-0 text-blue-500 dark:text-blue-400" />
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">
                GitHub 下载加速（可选）
              </h3>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={mirrorEnabled}
              aria-label="启用 GitHub 下载加速"
              data-mirror-toggle="true"
              onClick={handleToggleMirror}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                mirrorEnabled ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  mirrorEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
            仅重写 GitHub Releases 与 Raw 直链，不影响第三方软件源；公共加速节点可能波动，失效时关闭即可恢复直连。
          </p>

          <form onSubmit={handleSaveMirror} className="mt-3 space-y-2">
            <input
              type="text"
              value={prefixDraft}
              onChange={(e) => {
                setPrefixDraft(e.target.value);
                if (mirrorError) setMirrorError(null);
              }}
              placeholder="例如 https://mirror.example.com/"
              data-mirror-input="true"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
            />
            {mirrorError && (
              <p className="text-[11px] font-medium text-red-600 dark:text-red-400" data-mirror-error="true">
                {mirrorError}
              </p>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                状态：{mirror.enabled && mirror.prefix ? '已开启加速' : '默认直连'}
              </span>
              <button
                type="submit"
                data-mirror-save="true"
                className="shrink-0 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                保存加速设置
              </button>
            </div>
          </form>
        </section>

        {onTogglePreferFirefox && (
          <section className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/40">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Globe className="h-4 w-4 shrink-0 text-orange-500" />
                <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  外部链接默认优先 Firefox
                </h3>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={preferFirefox}
                aria-label="外部链接默认优先 Firefox"
                data-prefer-firefox-toggle="true"
                onClick={() => {
                  const next = !preferFirefox;
                  onTogglePreferFirefox(next);
                  onToast(next ? '已开启优先使用 Firefox 外跳' : '已切换为每次弹窗选择浏览器');
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  preferFirefox ? 'bg-orange-500' : 'bg-slate-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    preferFirefox ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              独立内核浏览器可减少部分外部网页的人机验证循环；未安装 Firefox 时自动回退系统默认浏览器。
            </p>
          </section>
        )}

        {onAddExternalTemplate && (
          <section className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/40">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              自定义外部跳转模板（默认为空）
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
              仅支持 https:// 协议，可用占位符：{'{trackId}'}、{'{bundleId}'}、{'{name}'}。
            </p>
            {externalTemplates.length > 0 && (
              <div className="mt-2.5 space-y-1.5">
                {externalTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-700"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-800 dark:text-zinc-100">
                        {tpl.name}
                      </div>
                      <div className="truncate font-mono text-[10px] text-slate-400 dark:text-zinc-500">
                        {tpl.urlTemplate}
                      </div>
                    </div>
                    {onRemoveExternalTemplate && (
                      <button
                        type="button"
                        onClick={() => onRemoveExternalTemplate(tpl.id)}
                        aria-label={`删除外部模板 ${tpl.name}`}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={handleAddExtTemplate} className="mt-2.5 space-y-2">
              <input
                type="text"
                value={extTplName}
                onChange={(e) => {
                  setExtTplName(e.target.value);
                  if (extTplError) setExtTplError(null);
                }}
                placeholder="模板名称"
                className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
              />
              <input
                type="url"
                value={extTplUrl}
                onChange={(e) => {
                  setExtTplUrl(e.target.value);
                  if (extTplError) setExtTplError(null);
                }}
                placeholder="https://example.org/app/{trackId}?b={bundleId}"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
              />
              {extTplError && (
                <p className="text-[11px] font-medium text-red-600 dark:text-red-400">{extTplError}</p>
              )}
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-900 active:scale-[0.99] dark:bg-zinc-200 dark:text-zinc-900 dark:hover:bg-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>添加外部跳转模板</span>
              </button>
            </form>
          </section>
        )}

        <section className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/40">
          <div className="flex items-center gap-2">
            <KeyRound
              className={`h-4 w-4 shrink-0 ${
                hasPat
                  ? 'text-emerald-500 dark:text-emerald-400'
                  : 'text-slate-400 dark:text-zinc-500'
              }`}
            />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              GitHub API Token
            </h3>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 px-3 py-2 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200/70 dark:bg-zinc-900/70 dark:text-zinc-300 dark:ring-zinc-700/70">
            <span>
              {rateLimit
                ? `GitHub API 剩余 ${rateLimit.remaining}/${rateLimit.limit}`
                : hasPat
                  ? '已启用本地 Token 直连，限额 5000 次/小时'
                  : '剩余配额将在首次检查后显示'}
            </span>
            {resetMinutes !== null && (
              <span
                className={
                  rateLimit?.remaining === 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-400 dark:text-zinc-500'
                }
              >
                {resetMinutes} 分钟后重置
              </span>
            )}
          </div>

          <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
            填入只读 Personal Access Token 可提升限额至 5000 次/小时，仅保存在本机浏览器。
          </p>

          <form onSubmit={handleSavePat} className="mt-2.5 flex gap-2">
            <input
              type="password"
              value={patDraft}
              onChange={(e) => setPatDraft(e.target.value)}
              placeholder={hasPat ? '输入新 Token 可覆盖当前配置' : '粘贴 github_pat_ 或 ghp_ 开头令牌'}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
            />
            <button
              type="submit"
              className="shrink-0 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-900 active:scale-95 dark:bg-zinc-200 dark:text-zinc-900 dark:hover:bg-white"
            >
              保存
            </button>
          </form>

          {hasPat && (
            <div className="mt-2.5 flex items-center justify-between">
              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                当前已启用本地令牌直连模式
              </span>
              <button
                type="button"
                onClick={handleClearPat}
                className="text-[11px] font-medium text-red-600 hover:underline dark:text-red-400"
              >
                清除 Token
              </button>
            </div>
          )}
        </section>

        <section
          data-about-section="true"
          className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/40"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">关于 IPAFetch</h3>
              <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                v{getCurrentAppVersion()}
              </span>
            </div>
            {onCheckAppRelease && (
              <button
                type="button"
                onClick={onCheckAppRelease}
                disabled={checkingAppRelease}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200/80 transition hover:bg-slate-100 active:scale-95 disabled:opacity-60 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800"
              >
                <RefreshCw
                  className={`h-3 w-3 ${checkingAppRelease ? 'animate-spin text-blue-500' : ''}`}
                />
                <span>{checkingAppRelease ? '检查中' : '检查更新'}</span>
              </button>
            )}
          </div>

          {latestRelease && (
            <button
              type="button"
              onClick={() => openExternalUrlNative(latestRelease.url || OFFICIAL_SITE_URL, preferFirefox)}
              className="mt-2.5 flex w-full items-center justify-between rounded-xl bg-blue-50 px-3 py-2 text-left text-xs font-medium text-blue-700 ring-1 ring-blue-200/70 transition hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-500/25 dark:hover:bg-blue-500/20"
            >
              <span>发现新版本 {latestRelease.version}，前往官网获取</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}

          <div className="mt-2.5 divide-y divide-slate-200/70 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200/70 dark:divide-zinc-800 dark:bg-zinc-900 dark:ring-zinc-700/70">
            <a
              href={OFFICIAL_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternalUrlNative(OFFICIAL_SITE_URL, preferFirefox);
              }}
              className="flex items-center justify-between px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800/70"
            >
              <span>官方网站</span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-zinc-500">
                ipafetch.zhangxz.cn
                <ExternalLink className="h-3 w-3" />
              </span>
            </a>
            <a
              href={OFFICIAL_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternalUrlNative(OFFICIAL_REPO_URL, preferFirefox);
              }}
              className="flex items-center justify-between px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800/70"
            >
              <span>GitHub 开源仓库</span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-zinc-500">
                Therenery/IPAFetch
                <ExternalLink className="h-3 w-3" />
              </span>
            </a>
          </div>

          <p className="mt-2.5 text-[11px] text-slate-400 dark:text-zinc-500">
            免费开源，最新版请以官网为准，切勿付费购买。
          </p>
        </section>
      </div>
    </div>
  );
}
