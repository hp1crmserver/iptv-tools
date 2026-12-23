import { useState } from 'react';

interface ChannelLogoProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

function getInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'TV';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function ChannelLogo({ src, name, size = 'sm' }: ChannelLogoProps) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'lg'
      ? 'w-12 h-12 text-sm'
      : size === 'md'
        ? 'w-9 h-9 text-xs'
        : 'w-7 h-7 text-[10px]';

  const validSrc =
    src && /^https?:\/\//i.test(src.trim()) && !failed ? src.trim() : null;

  if (!validSrc) {
    return (
      <div
        className={`${dims} shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono font-medium flex items-center justify-center select-none`}
        aria-hidden="true"
      >
        {getInitials(name)}
      </div>
    );
  }

  return (
    <div
      className={`${dims} shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden flex items-center justify-center`}
    >
      <img
        src={validSrc}
        alt={`Logo de ${name}`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain p-0.5"
      />
    </div>
  );
}
