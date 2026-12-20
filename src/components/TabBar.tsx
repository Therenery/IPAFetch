import { BookmarkCheck, Compass, Layers, Search, type LucideIcon } from 'lucide-react';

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

export function TabBar({
  activeTab,
  onChange,
  hasUpdates = false,
}: {
  activeTab: TabId;
  onChange: (tab: TabId) => void;
  hasUpdates?: boolean;
}) {
  return (
    <nav
      aria-label="主导航"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/75 bg-white/80 backdrop-blur-xl pb-safe dark:border-zinc-800/80 dark:bg-zinc-950/80"
    >
      <div className="mx-auto grid h-16 max-w-xl grid-cols-4 items-center px-1.5">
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
  );
}
