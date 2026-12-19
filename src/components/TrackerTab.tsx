import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  ArrowUpCircle,
  Download,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { TrackedRepo } from '../types/app';
import { formatRelativeTime } from '../lib/format';
import { parseGitHubRepo, sniffGitHubRepo } from '../lib/github';
import { exportTrackedJson } from '../lib/storage';
import { AppIcon } from './AppIcon';

interface TrackerTabProps {
  tracked: TrackedRepo[];
  onAdd: (repo: TrackedRepo) => void;
  onRemove: (id: string) => void;
  onCheckUpdates: () => Promise<void>;
  checking: boolean;
  onSelectTracked: (item: TrackedRepo) => void;
  onImport: (rawJson: string) => void;
  onToast: (msg: string) => void;
}

const EXAMPLE_REPO = 'SideStore/SideStore';

export function TrackerTab({
  tracked,
  onAdd,
  onRemove,
  onCheckUpdates,
  checking,
  onSelectTracked,
  onImport,
  onToast,
}: TrackerTabProps) {
  const [repoInput, setRepoInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const raw = repoInput.trim();
    if (!raw) {
      setInputError('请输入 GitHub 仓库链接或 owner/repo');
      return;
    }

    const parsed = parseGitHubRepo(raw);
    if (!parsed) {
      setInputError('仓库格式无效，示例：SideStore/SideStore');
      return;
    }

    setInputError(null);
    setAdding(true);
    try {
      const repo = await sniffGitHubRepo(raw);
      onAdd(repo);
      setRepoInput('');
      onToast(`已添加 ${repo.name}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '嗅探仓库失败，请确认地址正确';
      setInputError(message);
      onToast(message);
    } finally {
      setAdding(false);
    }
  };

  const handleExport = () => {
    if (tracked.length === 0) {
      onToast('当前没有可导出的订阅');
      return;
    }
    const json = exportTrackedJson(tracked);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'idroidhub-subscriptions.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onToast('已导出订阅配置');
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      onImport(text);
    } catch {
      onToast('读取导入文件失败');
    }
  };

  const fillExample = () => {
    setRepoInput(EXAMPLE_REPO);
    setInputError(null);
    inputRef.current?.focus();
  };

  return (
    <div className="flex flex-col">
      <header className="px-4 pt-3 pb-2">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight text-slate-900 dark:text-zinc-50">
          追踪订阅
        </h1>
        <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
          Obtainium 模式，直连 GitHub Releases 检查更新与安装包
        </p>
      </header>

      <div className="space-y-4 px-4 pt-1 pb-6">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800"
        >
          <label
            htmlFor="tracker-repo-input"
            className="block text-xs font-semibold text-slate-700 dark:text-zinc-200"
          >
            添加 GitHub 仓库
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="tracker-repo-input"
              ref={inputRef}
              type="text"
              value={repoInput}
              onChange={(e) => {
                setRepoInput(e.target.value);
                if (inputError) setInputError(null);
              }}
              placeholder="owner/repo 或完整 GitHub 链接"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-xl border-0 bg-slate-100 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-blue-400"
            />
            <button
              type="submit"
              disabled={adding}
              className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              {adding ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>嗅探中</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  <span>嗅探添加</span>
                </>
              )}
            </button>
          </div>
          {inputError && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">{inputError}</p>
          )}
        </form>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onCheckUpdates()}
            disabled={checking || tracked.length === 0}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-800 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin text-blue-500' : ''}`} />
            <span>{checking ? '检查中...' : '检查更新'}</span>
          </button>

          <button
            type="button"
            onClick={handleExport}
            disabled={tracked.length === 0}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-[0.98] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>导入</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleImportFile(e)}
          />
        </div>

        {tracked.length === 0 ? (
          <div className="rounded-3xl bg-white px-6 py-8 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-zinc-800 dark:text-zinc-500">
              <Package className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-zinc-100">
              尚未添加追踪仓库
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              输入任意发布 IPA 或 TIPA 的开源 GitHub 仓库，即可在此统一检查更新并获取下载直链。
            </p>
            <button
              type="button"
              onClick={fillExample}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 active:scale-95 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
            >
              <span>一键填入示例 {EXAMPLE_REPO}</span>
            </button>
          </div>
        ) : (
          <section className="space-y-2.5">
            {tracked.map((item) => (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectTracked(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTracked(item);
                  }
                }}
                className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 transition hover:ring-blue-200 active:scale-[0.99] dark:bg-zinc-900 dark:ring-zinc-800 dark:hover:ring-blue-500/40"
              >
                <AppIcon src={item.iconUrl} name={item.name} size="md" />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-50">
                      {item.name}
                    </h3>
                    {item.hasUpdate && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                        <ArrowUpCircle className="h-3 w-3" />
                        有新版本
                      </span>
                    )}
                  </div>

                  <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                    {item.repo}
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-400 dark:text-zinc-500">
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                      {item.version || '未知版本'}
                    </span>
                    <span>上次检查 {formatRelativeTime(item.lastCheckedAt)}</span>
                    <span>
                      {item.assets.length > 0 ? `${item.assets.length} 个安装包` : '暂无安装包'}
                    </span>
                  </div>

                  {item.errorMessage && (
                    <p className="mt-1 truncate text-[11px] text-red-500 dark:text-red-400">
                      检查失败：{item.errorMessage}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(item.id);
                  }}
                  aria-label={`移除 ${item.name}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-red-50 hover:text-red-600 active:scale-95 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
