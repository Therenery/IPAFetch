import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, X } from 'lucide-react';

interface DisclaimerQuizModalProps {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const Q1_OPTIONS = [
  { id: 'app', label: '由 IPAFetch 官方审核并托管全部第三方安装包' },
  {
    id: 'third-party',
    label: '由第三方提供方独立维护，IPAFetch 仅作本地工具不托管亦不背书',
  },
  { id: 'device', label: '由手机操作系统自动担保其安全性' },
] as const;

const Q2_OPTIONS = [
  { id: 'yes', label: '可以，任意从 App Store 导出的加密包都能直接运行' },
  { id: 'no', label: '不能，仅未加密明文包可正常运行' },
] as const;

export function DisclaimerQuizModal({
  open,
  onConfirm,
  onCancel,
}: DisclaimerQuizModalProps) {
  const [q1, setQ1] = useState<string | null>(null);
  const [q2, setQ2] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQ1(null);
    setQ2(null);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onCancel]);

  if (!open) return null;

  const q1Correct = q1 === 'third-party';
  const q2Correct = q2 === 'no';
  const allCorrect = q1Correct && q2Correct;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="外部源与合规确认"
        data-disclaimer-quiz-modal="true"
        style={{ paddingBottom: 'max(1.25rem, var(--safe-bottom))' }}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4.5 w-4.5 shrink-0 text-amber-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-50">
              首次添加外部源与模板确认
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="取消并关闭"
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
          仅首次使用自定义外部源、配置包或跳转模板时需要确认以下 2 题，完成后本机永久不再弹出。
        </p>

        <div className="mt-4 space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
              1. 第三方软件源与外部跳转页面的内容安全及版权合规由谁负责？
            </legend>
            <div className="space-y-1.5">
              {Q1_OPTIONS.map((opt) => {
                const selected = q1 === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-quiz-q1={opt.id}
                    onClick={() => setQ1(opt.id)}
                    className={`w-full rounded-xl border px-3 py-2 text-left text-xs leading-relaxed transition ${
                      selected
                        ? opt.id === 'third-party'
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-500/15 dark:text-emerald-200'
                          : 'border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-500 dark:bg-rose-500/15 dark:text-rose-200'
                        : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-200 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {q1 && !q1Correct && (
              <p data-quiz-q1-error="true" className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                提示：IPAFetch 仅作本地客户端工具，不托管任何第三方安装包内容。
              </p>
            )}
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
              2. 带有苹果官方 FairPlay 加密的商业 IPA 能否直接安装到 iDroid 运行？
            </legend>
            <div className="space-y-1.5">
              {Q2_OPTIONS.map((opt) => {
                const selected = q2 === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-quiz-q2={opt.id}
                    onClick={() => setQ2(opt.id)}
                    className={`w-full rounded-xl border px-3 py-2 text-left text-xs leading-relaxed transition ${
                      selected
                        ? opt.id === 'no'
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-500/15 dark:text-emerald-200'
                          : 'border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-500 dark:bg-rose-500/15 dark:text-rose-200'
                        : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-200 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {q2 && !q2Correct && (
              <p data-quiz-q2-error="true" className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                提示：含 FairPlay DRM 加密的包无法直接运行，仅未加密明文包可正常使用。
              </p>
            )}
          </fieldset>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
          >
            暂不操作
          </button>
          <button
            type="button"
            disabled={!allCorrect}
            data-quiz-confirm="true"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-blue-500 dark:hover:bg-blue-400"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>我已知晓并继续</span>
          </button>
        </div>
      </div>
    </div>
  );
}
