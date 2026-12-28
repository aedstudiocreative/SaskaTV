import { useEffect, useMemo, useState } from 'react';
import { Radio, Tv } from 'lucide-react';

interface ChannelLogoProps {
  name: string;
  logo?: string;
  isAudio?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const FALLBACK_BG = [
  'from-rose-950 to-slate-900 text-rose-200',
  'from-slate-800 to-slate-950 text-slate-200',
  'from-amber-950 to-slate-900 text-amber-200',
  'from-emerald-950 to-slate-900 text-emerald-200',
  'from-sky-950 to-slate-900 text-sky-200',
  'from-zinc-800 to-zinc-950 text-zinc-200',
];

function getInitials(name: string): string {
  const cleaned = name
    .replace(/\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'TV';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function getColorIndex(name: string): number {
  let sum = 0;
  for (let i = 0; i < name.length; i++) {
    sum = (sum + name.charCodeAt(i)) % FALLBACK_BG.length;
  }
  return sum;
}

export function ChannelLogo({
  name,
  logo,
  isAudio = false,
  size = 'md',
  className = '',
}: ChannelLogoProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logo]);

  const sizeClasses =
    size === 'sm'
      ? 'h-9 w-9 text-[10px] rounded-md'
      : size === 'lg'
        ? 'h-14 w-14 text-sm rounded-lg'
        : 'h-10 w-10 text-[11px] rounded-md';

  const initials = useMemo(() => getInitials(name), [name]);
  const palette = FALLBACK_BG[getColorIndex(name)];

  const safeLogo =
    logo && (logo.startsWith('https://') || logo.startsWith('http://'))
      ? logo
      : undefined;

  if (safeLogo && !failed) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden bg-[#171C26] border border-white/8 flex items-center justify-center p-1 ${sizeClasses} ${className}`}
      >
        <img
          src={safeLogo}
          alt={name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-gradient-to-br border border-white/8 flex items-center justify-center font-display font-bold tracking-tight ${palette} ${sizeClasses} ${className}`}
      aria-hidden="true"
    >
      {isAudio ? (
        <Radio className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
      ) : initials ? (
        <span>{initials}</span>
      ) : (
        <Tv className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
      )}
    </div>
  );
}
