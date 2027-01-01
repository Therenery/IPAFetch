import { useEffect, useState } from 'react';
import {
  Check,
  ChevronRight,
  Compass,
  Gamepad2,
  Globe,
  ShieldCheck,
  Smartphone,
  Tv,
  Wrench,
  X,
} from 'lucide-react';
import type { DeviceProfile, OpenSourceChannelId } from '../lib/storage';
import { OPEN_SOURCE_CHANNELS } from '../lib/storage';
import { isAndroidCompanion, isIOSNativeShell } from '../lib/nativeBridge';

interface OnboardingModalProps {
  open: boolean;
  initialProfile?: DeviceProfile;
  initialChannels?: OpenSourceChannelId[];
  onComplete: (profile: DeviceProfile, channels: OpenSourceChannelId[]) => void;
  onSkip: () => void;
}

const PROFILE_OPTIONS: Array<{
  id: DeviceProfile;
  title: string;
  description: string;
  icon: typeof Smartphone;
}> = [
  {
    id: 'idroid',
    title: 'iDroid 运行 iOS',
    description: '覆盖容器内 iDroid Assistant 分享安装与安卓伴侣直传引导。',
    icon: Smartphone,
  },
  {
    id: 'ios',
    title: 'iPhone 与 iPad 巨魔与侧载',
    description: '面向真机 TrollStore、SideStore 与 AltStore 用户。',
    icon: Compass,
  },
  {
    id: 'browser',
    title: '仅追踪更新与浏览',
    description: '轻量查阅开源发行版与多源更新状态。',
    icon: Globe,
  },
];

const CHANNEL_ICONS: Record<OpenSourceChannelId, typeof Gamepad2> = {
  'emulators-games': Gamepad2,
  'media-reading': Tv,
  'tools-dev': Wrench,
};

function detectDefaultProfile(): DeviceProfile {
  if (isAndroidCompanion()) return 'idroid';
  if (isIOSNativeShell()) return 'ios';
  return 'browser';
}

export function OnboardingModal({
  open,
  initialProfile,
  initialChannels,
  onComplete,
  onSkip,
}: OnboardingModalProps) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [profile, setProfile] = useState<DeviceProfile>(() => initialProfile ?? detectDefaultProfile());
  const [channels, setChannels] = useState<OpenSourceChannelId[]>(
    () =>
      initialChannels && initialChannels.length > 0
        ? initialChannels
        : OPEN_SOURCE_CHANNELS.map((c) => c.id)
  );

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setProfile(initialProfile ?? detectDefaultProfile());
    setChannels(
      initialChannels && initialChannels.length > 0
        ? initialChannels
        : OPEN_SOURCE_CHANNELS.map((c) => c.id)
    );
  }, [open, initialProfile, initialChannels]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const toggleChannel = (id: OpenSourceChannelId) => {
    setChannels((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) {
          return prev;
        }
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const handleFinish = () => {
    onComplete(
      profile,
      channels.length > 0 ? channels : OPEN_SOURCE_CHANNELS.map((c) => c.id)
    );
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="欢迎使用 IPAFetch"
      data-onboarding-modal="true"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-[3px]"
        aria-hidden="true"
      />

      <div
        className="relative z-10 flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl ring-1 ring-slate-900/10 dark:bg-zinc-900 dark:ring-white/10 sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <img
              src="./logo.svg"
              alt="IPAFetch"
              className="h-7 w-7 rounded-lg ring-1 ring-black/5 dark:ring-white/10"
            />
            <div>
              <h2 className="text-sm font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                欢迎使用 IPAFetch
              </h2>
              <p className="text-[10px] font-medium text-slate-400 dark:text-zinc-500">
                步骤 {step + 1} / 3
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onSkip}
            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
          >
            <span>跳过</span>
            <X className="h-3 w-3" />
          </button>
        </div>

        <div className="flex shrink-0 gap-1.5 px-5 pt-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className={`h-1 flex-1 rounded-full transition-colors ${
                idx <= step
                  ? 'bg-blue-600 dark:bg-blue-500'
                  : 'bg-slate-200 dark:bg-zinc-800'
              }`}
            />
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {step === 0 && (
            <div>
              <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                选择主要使用环境
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                我们会据此调整详情页的安装操作与兼容性提醒，后续可在指南中重新运行。
              </p>

              <div className="mt-4 space-y-2.5">
                {PROFILE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = profile === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setProfile(opt.id)}
                      className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${
                        active
                          ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-500/15 dark:ring-blue-400/20'
                          : 'border-slate-200/90 bg-white hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-800/40 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          active
                            ? 'bg-blue-600 text-white dark:bg-blue-500'
                            : 'bg-slate-100 text-slate-500 dark:bg-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900 dark:text-zinc-50">
                          {opt.title}
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                          {opt.description}
                        </p>
                      </div>
                      <span
                        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          active
                            ? 'border-blue-500 bg-blue-500 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-zinc-950'
                            : 'border-slate-300 dark:border-zinc-600'
                        }`}
                      >
                        {active && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                勾选开源精选频道
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                所有预置频道均来自公开合规的开源项目，不包含商业盗版或代理工具。
              </p>

              <div className="mt-4 space-y-2.5">
                {OPEN_SOURCE_CHANNELS.map((channel) => {
                  const Icon = CHANNEL_ICONS[channel.id];
                  const active = channels.includes(channel.id);
                  return (
                    <button
                      key={channel.id}
                      type="button"
                      onClick={() => toggleChannel(channel.id)}
                      className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${
                        active
                          ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/20 dark:border-emerald-400 dark:bg-emerald-500/15 dark:ring-emerald-400/20'
                          : 'border-slate-200/90 bg-white hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-800/40 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          active
                            ? 'bg-emerald-600 text-white dark:bg-emerald-500'
                            : 'bg-slate-100 text-slate-500 dark:bg-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900 dark:text-zinc-50">
                          {channel.label}
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                          {channel.description}
                        </p>
                      </div>
                      <span
                        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          active
                            ? 'border-emerald-500 bg-emerald-500 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-zinc-950'
                            : 'border-slate-300 dark:border-zinc-600'
                        }`}
                      >
                        {active && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                能力边界与合规说明
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                开始前请了解以下三点说明。
              </p>

              <div className="mt-4 space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-4 text-xs leading-relaxed text-slate-700 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-200">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  <p>仅索引与处理未加密的明文 IPA 或 TIPA 安装包直链，不托管任何商业安装包文件。</p>
                </div>
                <div className="flex items-start gap-2.5 border-t border-slate-200/70 pt-2.5 dark:border-zinc-700/70">
                  <Compass className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <p>内置目录仅收录开源合规项目，不包含任何商业砸壳源、盗版源或网络代理工具。</p>
                </div>
                <div className="flex items-start gap-2.5 border-t border-slate-200/70 pt-2.5 dark:border-zinc-700/70">
                  <Globe className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <p>第三方软件源、配置包口令与外部检索模板均由你按需主动导入，所有深链操作前都会再次确认。</p>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 pb-[calc(0.875rem+var(--safe-bottom))] dark:border-zinc-800 dark:bg-zinc-900/90 sm:pb-3.5">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((prev) => (prev === 2 ? 1 : 0))}
              className="rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.98] dark:bg-zinc-800 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-700"
            >
              上一步
            </button>
          ) : (
            <span />
          )}

          {step < 2 ? (
            <button
              type="button"
              onClick={() => setStep((prev) => (prev === 0 ? 1 : 2))}
              className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.98] dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              <span>下一步</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.98] dark:bg-emerald-500 dark:hover:bg-emerald-400"
            >
              <Check className="h-3.5 w-3.5" />
              <span>开始使用</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
