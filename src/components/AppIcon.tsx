import { useEffect, useState } from 'react';

type IconSize = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<IconSize, string> = {
  sm: 'h-10 w-10 text-base',
  md: 'h-14 w-14 text-xl',
  lg: 'h-20 w-20 text-3xl',
};

const GRADIENT_PRESETS = [
  'from-sky-500 to-indigo-600',
  'from-emerald-500 to-teal-600',
  'from-amber-400 to-orange-600',
  'from-rose-500 to-pink-600',
  'from-violet-500 to-purple-600',
  'from-cyan-500 to-blue-600',
  'from-fuchsia-500 to-rose-500',
  'from-lime-500 to-emerald-600',
];

function hashName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function AppIcon({
  src,
  name,
  size = 'md',
}: {
  src?: string;
  name: string;
  size?: IconSize;
}) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const showImage = Boolean(src && src.trim()) && !hasError;
  const trimmedName = name.trim();
  const initial = trimmedName ? Array.from(trimmedName)[0].toUpperCase() : 'A';
  const gradient = GRADIENT_PRESETS[hashName(trimmedName || 'app') % GRADIENT_PRESETS.length];

  return (
    <div
      className={`${SIZE_CLASSES[size]} relative shrink-0 overflow-hidden rounded-2xl shadow-sm ring-1 ring-black/5 dark:ring-white/10`}
    >
      {showImage ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
          className="h-full w-full bg-slate-100 object-cover dark:bg-zinc-800"
        />
      ) : (
        <div
          className={`flex h-full w-full select-none items-center justify-center bg-gradient-to-br font-semibold text-white ${gradient}`}
          aria-label={name}
        >
          {initial}
        </div>
      )}
    </div>
  );
}
