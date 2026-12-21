import {
  BookmarkCheck,
  Compass,
  HelpCircle,
  Layers,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react';

export type TabId = 'discover' | 'search' | 'repos' | 'tracker';

interface TabItem {
  id: TabId;
  label: string;
  icon: LucideIcon;
}

const TABS: TabItem[] = [
  { id: 'discover', label: '发现', icon: Compass },
  { id: 'search', label: '搜索', icon: Search },
  { id: 'repos', label: '软件源', icon: Layers },
  { id: 'tracker', label: '追踪', icon: BookmarkCheck },
];

interface TabBarProps {
  activeTab: TabId;
  onChange: (tab: TabId) => void;
  hasUpdates?: boolean;
  onOpenGuide?: () => void;
  hasNativeSettings?: boolean;
  onOpenNativeSettings?: () => void;
  version?: string;
}

export function TabBar({
  activeTab,
  onChange,
  hasUpdates = false,
  onOpenGuide,
  hasNativeSettings = false,
  onOpenNativeSettings,
  version = __APP_VERSION__,
}: TabBarProps) {
  return (
    <>
      {/* iPad 竖屏与分屏：左侧精简导航轨 */}
      <aside
        data-nav-mode="rail"
        aria-label="侧边导航轨"
        style={{
          paddingTop: 'calc(0.75rem + var(--safe-top))',
          paddingBottom: 'calc(0.75rem + var(--safe-bottom))',
          paddingLeft: 'var(--safe-left)',
        }}
        className="order-first hidden w-20 shrink-0 flex-col items-center justify-between border-r border-slate-200/75 bg-white/90 px-2 backdrop-blur-xl dark:border-zinc-800/80 dark:bg-zinc-950/95 md:flex lg:hidden"
      >
        <div className="flex w-full flex-col items-center gap-4">
          <img
            src="./logo.svg"
            alt="IPAFetch"
            className="h-9 w-9 rounded-xl shadow-sm ring-1 ring-black/5 dark:ring-white/10"
          />

          <nav className="flex w-full flex-col items-center gap-1.5" aria-label="主导航">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const showDot = tab.id === 'tracker' && hasUpdates;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChange(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative flex w-full flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2.5 transition-colors active:scale-95 ${
                    isActive
                      ? 'bg-blue-500/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <span className="relative">
                    <Icon className="h-[21px] w-[21px]" strokeWidth={isActive ? 2.4 : 1.9} />
                    {showDot && (
                      <span
                        className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-zinc-950"
                        aria-label="有新版本更新"
                      />
                    )}
                  </span>
                  <span className={`text-[11px] leading-none ${isActive ? 'font-semibold' : 'font-medium'}`}>
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col items-center gap-2">
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              aria-label="使用指南"
              title="使用指南"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 active:scale-95 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            >
              <HelpCircle className="h-5 w-5" />
            </button>
          )}
          {hasNativeSettings && onOpenNativeSettings && (
            <button
              type="button"
              onClick={onOpenNativeSettings}
              aria-label="外壳设置"
              title="外壳设置"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 active:scale-95 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            >
              <Settings className="h-5 w-5" />
            </button>
          )}
        </div>
      </aside>

      {/* iPad 横屏与桌面端：左侧完整侧边栏 */}
      <aside
        data-nav-mode="sidebar"
        aria-label="侧边导航栏"
        style={{
          paddingTop: 'calc(1rem + var(--safe-top))',
          paddingBottom: 'calc(1rem + var(--safe-bottom))',
          paddingLeft: 'calc(0.75rem + var(--safe-left))',
        }}
        className="order-first hidden w-60 shrink-0 flex-col justify-between border-r border-slate-200/75 bg-white/90 pr-3 backdrop-blur-xl dark:border-zinc-800/80 dark:bg-zinc-950/95 lg:flex"
      >
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2.5">
            <img
              src="./logo.svg"
              alt="IPAFetch"
              className="h-8 w-8 shrink-0 rounded-xl shadow-sm ring-1 ring-black/5 dark:ring-white/10"
            />
            <div className="min-w-0">
              <div className="truncate text-base font-bold leading-tight tracking-tight text-slate-900 dark:text-zinc-50">
                IPAFetch
              </div>
              <div className="truncate text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                IPA 追踪与软件源聚合
              </div>
            </div>
          </div>

          <nav className="space-y-1" aria-label="主导航">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const showDot = tab.id === 'tracker' && hasUpdates;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChange(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors active:scale-[0.99] ${
                    isActive
                      ? 'bg-blue-500/10 font-semibold text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                      : 'font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <span className="relative shrink-0">
                    <Icon className="h-[19px] w-[19px]" strokeWidth={isActive ? 2.4 : 1.9} />
                    {showDot && (
                      <span
                        className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-zinc-950"
                        aria-label="有新版本更新"
                      />
                    )}
                  </span>
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-1.5 border-t border-slate-200/70 pt-3 dark:border-zinc-800/80">
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            >
              <HelpCircle className="h-4 w-4 shrink-0 text-blue-500 dark:text-blue-400" />
              <span>使用指南</span>
            </button>
          )}
          {hasNativeSettings && onOpenNativeSettings && (
            <button
              type="button"
              onClick={onOpenNativeSettings}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            >
              <Settings className="h-4 w-4 shrink-0 text-blue-500 dark:text-blue-400" />
              <span>外壳设置</span>
            </button>
          )}
          <div className="px-3 pt-1 font-mono text-[11px] text-slate-400 dark:text-zinc-500">
            v{version}
          </div>
        </div>
      </aside>

      {/* 手机竖屏：底部 4 标签 flex 子项，背景色延伸至物理最底边 */}
      <nav
        data-nav-mode="mobile"
        aria-label="主导航"
        style={{ paddingBottom: 'max(var(--safe-bottom), 8px)' }}
        className="order-last shrink-0 border-t border-slate-200/75 bg-white/95 backdrop-blur-xl dark:border-zinc-800/80 dark:bg-[#09090B]/95 md:hidden"
      >
        <div className="mx-auto grid h-14 max-w-xl grid-cols-4 items-center px-1.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const showDot = tab.id === 'tracker' && hasUpdates;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChange(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 rounded-2xl px-2 py-1.5 transition-colors duration-150 active:scale-95 ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <span className="relative">
                  <Icon className="h-[21px] w-[21px]" strokeWidth={isActive ? 2.4 : 1.9} />
                  {showDot && (
                    <span
                      className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-zinc-950"
                      aria-label="有新版本更新"
                    />
                  )}
                </span>
                <span className={`text-[11px] leading-none ${isActive ? 'font-semibold' : 'font-medium'}`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
