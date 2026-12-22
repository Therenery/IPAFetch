import { useEffect, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Compass,
  Copy,
  ExternalLink,
  GitBranch,
  Layers,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';

const OFFICIAL_SOURCE_URL = 'https://therenery.github.io/IPAFetch/source.json';

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
  onCheckUpdate: () => Promise<void>;
  checkingUpdate: boolean;
  onOpenOnboarding?: () => void;
}

const TAB_GUIDES = [
  {
    title: '发现',
    description: '浏览精选开源 iOS 应用索引，按兼容性、更新时间和分类快速筛选。',
    icon: Compass,
  },
  {
    title: '搜索',
    description: '同时检索本地索引、已加载软件源和追踪列表，也支持外部检索模板跳转。',
    icon: Search,
  },
  {
    title: '软件源',
    description: '查看预置 AltStore JSON 源，或添加第三方源地址，集中管理多源应用版本。',
    icon: Layers,
  },
  {
    title: '追踪',
    description: '订阅 GitHub 仓库的 Release 更新，一键检查新版本，支持备份导入导出。',
    icon: BookmarkCheck,
  },
] as const;

const INSTALL_GUIDES = [
  {
    device: 'iDroid',
    steps: [
      '在应用详情页点击主下载按钮，获取 IPA 文件。',
      '打开 iDroid，进入安装包导入或安装入口。',
      '选中刚下载的 IPA 文件并等待部署完成。',
    ],
  },
  {
    device: 'TrollStore 巨魔商店',
    steps: [
      '下载 IPA 或 TIPA 文件，也可展开快捷唤起安装直接点击巨魔直装。',
      '若走文件导入，在系统分享菜单中将安装包发送至 TrollStore。',
      '确认应用信息后点击安装，完成后即可从桌面打开。',
    ],
  },
  {
    device: 'SideStore 与 AltStore',
    steps: [
      '确保设备上已配置 SideStore 或 AltStore，且处于可用签名状态。',
      '展开详情页的快捷唤起安装，按需点击 SideStore 或 AltStore 按钮。',
      '跳转后等待签名与安装完成，首次启动按提示完成信任或刷新。',
    ],
  },
  {
    device: 'PlayCover Mac',
    steps: [
      '在应用详情页点击主下载按钮，把 IPA 保存到 Mac 本地目录。',
      '打开 PlayCover，点击加号导入该 IPA 文件。',
      '按应用需要调整键位或分辨率设置，双击图标启动运行。',
    ],
  },
] as const;

function formatBuildTime(raw: string): string {
  if (!raw) return '未知';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }
  try {
    return parsed.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return parsed.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function GuideModal({
  open,
  onClose,
  onCheckUpdate,
  checkingUpdate,
  onOpenOnboarding,
}: GuideModalProps) {
  const [copiedSource, setCopiedSource] = useState(false);

  const handleCopyOfficialSource = async () => {
    let ok = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(OFFICIAL_SOURCE_URL);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = OFFICIAL_SOURCE_URL;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedSource(true);
      window.setTimeout(() => setCopiedSource(false), 1800);
    }
  };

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

  const formattedBuildTime = formatBuildTime(__BUILD_TIME__);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="使用指南与关于"
    >
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        className="relative z-10 flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl ring-1 ring-slate-900/5 sm:rounded-[28px] dark:bg-zinc-900 dark:ring-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 flex-col items-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-zinc-800">
          <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-50">
            使用指南与关于
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭使用指南"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-700 active:scale-95 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <section>
            <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-slate-500 dark:text-zinc-400">
              四个标签页怎么用
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {TAB_GUIDES.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-800"
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                        {item.title}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 dark:text-zinc-400">
              <Smartphone className="h-3.5 w-3.5" />
              不同设备拿到 IPA 怎么装
            </h3>
            <div className="space-y-2.5">
              {INSTALL_GUIDES.map((guide) => (
                <div
                  key={guide.device}
                  className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-800"
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    {guide.device}
                  </div>
                  <ol className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                    {guide.steps.map((step, index) => (
                      <li key={step} className="flex items-start gap-2">
                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200/90 text-[10px] font-semibold text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                          {index + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 dark:text-zinc-400">
              <Sparkles className="h-3.5 w-3.5" />
              进阶玩法
            </h3>
            <div className="space-y-2.5 rounded-2xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:text-zinc-300 dark:ring-zinc-800">
              <div>
                <p className="font-semibold text-slate-900 dark:text-zinc-100">
                  添加第三方 AltStore JSON 源
                </p>
                <p className="mt-1">
                  切换到软件源标签页，点击添加源，粘贴公开的 AltStore JSON 源地址即可解析收录。之后可在源卡片内单独刷新，也可一键刷新全部自定义源。
                </p>
              </div>
              <div className="border-t border-slate-200/80 pt-2.5 dark:border-zinc-700/80">
                <p className="font-semibold text-slate-900 dark:text-zinc-100">
                  粘贴 GitHub 仓库链接开启 Obtainium 追踪
                </p>
                <p className="mt-1">
                  切换到追踪标签页，粘贴 GitHub 仓库链接或所有者加仓库名格式，应用会自动抓取最新 Release 并记录版本状态。之后点一次检查更新就能获知哪些项目发布了新包，数据保存在本地浏览器，可随时导出 JSON 备份。
                </p>
              </div>
            </div>
          </section>

          <section>
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 dark:text-zinc-400">
              <Layers className="h-3.5 w-3.5" />
              订阅 IPAFetch 官方软件源
            </h3>
            <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-800">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                在 TrollApps、AltStore、SideStore、Feather 或 ESign 中粘贴以下地址，即可自动接收 IPAFetch 更新。
              </p>
              <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200/90 dark:bg-zinc-900 dark:ring-zinc-700">
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-700 dark:text-zinc-200">
                  {OFFICIAL_SOURCE_URL}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyOfficialSource()}
                  data-copy-official-source="true"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  {copiedSource ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制源地址</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          <section>
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 dark:text-zinc-400">
              <GitBranch className="h-3.5 w-3.5" />
              版本与开源仓库
            </h3>
            <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-800">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-500 dark:text-zinc-400">当前版本</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                  v{__APP_VERSION__}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-500 dark:text-zinc-400">构建时间</span>
                <span className="font-mono text-slate-700 dark:text-zinc-200">
                  {formattedBuildTime}
                </span>
              </div>

              <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void onCheckUpdate()}
                  disabled={checkingUpdate}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  <span>{checkingUpdate ? '正在检查...' : '手动检查更新'}</span>
                </button>

                <a
                  href={__REPO_URL__}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.98] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>关于与开源仓库</span>
                </a>
              </div>

              {onOpenOnboarding && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOnboarding();
                  }}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.98] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                >
                  <Compass className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400" />
                  <span>重新运行环境向导</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
