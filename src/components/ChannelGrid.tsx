import { useEffect, useMemo, useState } from 'react';
import { Clock, Heart, Loader2, Play, Radio, Search, Trash2, X } from 'lucide-react';
import type { CategorySummary, Channel, StreamType } from '../types/tv';
import { ChannelLogo } from './ChannelLogo';

interface ChannelGridProps {
  mode: 'browse' | 'favorites' | 'history';
  channels: Channel[];
  categories: CategorySummary[];
  activeChannelId: string | null;
  favorites: Set<string>;
  selectedCategory: string;
  searchQuery: string;
  streamFilter: 'all' | StreamType;
  historyTimestamps?: Map<string, number>;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  onCategoryChange: (cat: string) => void;
  onSearchChange: (q: string) => void;
  onStreamFilterChange: (f: 'all' | StreamType) => void;
  onClearHistory?: () => void;
  onGoToBrowse?: () => void;
  onScanRadio?: () => void;
  isScanningRadio?: boolean;
}

const GRID_STEP = 48;

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} menit lalu`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  const day = Math.floor(hr / 24);
  return `${day} hari lalu`;
}

export function ChannelGrid({
  mode,
  channels,
  categories,
  activeChannelId,
  favorites,
  selectedCategory,
  searchQuery,
  streamFilter,
  historyTimestamps,
  onSelectChannel,
  onToggleFavorite,
  onCategoryChange,
  onSearchChange,
  onStreamFilterChange,
  onClearHistory,
  onGoToBrowse,
  onScanRadio,
  isScanningRadio = false,
}: ChannelGridProps) {
  const [visibleCount, setVisibleCount] = useState(GRID_STEP);

  useEffect(() => {
    setVisibleCount(GRID_STEP);
  }, [mode, selectedCategory, searchQuery, streamFilter]);

  const title =
    mode === 'favorites'
      ? 'Saluran Favorit'
      : mode === 'history'
        ? 'Riwayat Tontonan'
        : 'Jelajahi Saluran';

  const subtitle =
    mode === 'favorites'
      ? 'Daftar saluran pilihan yang Anda simpan di perangkat ini.'
      : mode === 'history'
        ? 'Saluran yang terakhir kali Anda tonton di SaskaTV.'
        : 'Telusuri ribuan saluran TV live Indonesia, olahraga, berita, film, anak, dan radio.';

  const visibleChannels = useMemo(
    () => channels.slice(0, visibleCount),
    [channels, visibleCount]
  );

  const quickCategories = useMemo(() => categories.slice(0, 12), [categories]);

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/8 pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {title}
          </h1>
          <p className="text-sm text-slate-400 mt-1">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {channels.length.toLocaleString('id-ID')} saluran
          </span>
          {mode === 'history' && channels.length > 0 && onClearHistory && (
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#11151D] border border-white/10 hover:border-rose-500/40 text-xs font-medium text-slate-300 hover:text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Riwayat
            </button>
          )}
        </div>
      </div>

      {/* Filters for Browse view */}
      {mode === 'browse' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Cari nama saluran, kategori, atau nomor..."
                className="w-full rounded-lg bg-[#11151D] border border-white/10 pl-10 pr-10 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E11D48]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#11151D] border border-white/8 w-fit">
              {(
                [
                  { key: 'all', label: 'Semua' },
                  { key: 'hls', label: 'HLS' },
                  { key: 'dash', label: 'DASH' },
                  { key: 'audio', label: 'Radio' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onStreamFilterChange(item.key)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    streamFilter === item.key
                      ? 'bg-[#171C26] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {onScanRadio && (
              <button
                type="button"
                onClick={onScanRadio}
                disabled={isScanningRadio}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#11151D] hover:bg-[#171C26] disabled:opacity-60 border border-white/10 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer w-fit"
              >
                {isScanningRadio ? (
                  <Loader2 className="h-3.5 w-3.5 text-rose-400 animate-spin" />
                ) : (
                  <Radio className="h-3.5 w-3.5 text-rose-400" />
                )}
                {isScanningRadio ? 'Memindai Radio...' : 'Auto Scan Radio ID'}
              </button>
            )}
          </div>

          {/* Horizontal scrollable category filter tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => onCategoryChange('ALL')}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selectedCategory === 'ALL'
                  ? 'bg-[#E11D48] text-white'
                  : 'bg-[#11151D] text-slate-300 border border-white/8 hover:bg-[#171C26]'
              }`}
            >
              Semua
            </button>
            {quickCategories.map((cat) => (
              <button
                key={cat.name}
                type="button"
                onClick={() => onCategoryChange(cat.name)}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === cat.name
                    ? 'bg-[#E11D48] text-white'
                    : 'bg-[#11151D] text-slate-300 border border-white/8 hover:bg-[#171C26]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Channel Grid or Empty State */}
      {visibleChannels.length === 0 ? (
        <div className="rounded-xl bg-[#11151D] border border-white/8 px-6 py-16 text-center space-y-3">
          {mode === 'favorites' ? (
            <Heart className="h-8 w-8 text-slate-600 mx-auto" />
          ) : mode === 'history' ? (
            <Clock className="h-8 w-8 text-slate-600 mx-auto" />
          ) : (
            <Search className="h-8 w-8 text-slate-600 mx-auto" />
          )}
          <h3 className="font-display text-base font-semibold text-white">
            {mode === 'favorites'
              ? 'Belum ada saluran favorit'
              : mode === 'history'
                ? 'Riwayat tontonan masih kosong'
                : 'Saluran tidak ditemukan'}
          </h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            {mode === 'favorites'
              ? 'Tekan ikon hati pada saluran mana saja untuk menyimpannya di sini.'
              : mode === 'history'
                ? 'Mulai menonton salah satu saluran TV live untuk mencatat riwayat Anda.'
                : 'Coba ubah filter atau kata kunci pencarian Anda.'}
          </p>
          {(mode === 'favorites' || mode === 'history') && onGoToBrowse && (
            <button
              type="button"
              onClick={onGoToBrowse}
              className="mt-2 px-4 py-2 rounded-lg bg-[#E11D48] hover:bg-[#F43F5E] text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              Jelajahi Saluran
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {visibleChannels.map((ch) => {
              const isActive = ch.id === activeChannelId;
              const isFav = favorites.has(ch.id);
              const watchedAt = historyTimestamps?.get(ch.id);
              return (
                <div
                  key={ch.id}
                  className={`group flex items-center gap-3 p-3.5 rounded-xl border transition-colors ${
                    isActive
                      ? 'bg-[#E11D48]/10 border-rose-500/35'
                      : 'bg-[#11151D] border-white/8 hover:bg-[#171C26]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectChannel(ch)}
                    className="flex flex-1 items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <ChannelLogo
                      name={ch.name}
                      logo={ch.logo}
                      isAudio={ch.streamType === 'audio'}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white truncate flex items-center gap-1.5">
                        {isActive && <Play className="h-3 w-3 text-rose-400 fill-current shrink-0" />}
                        <span className="truncate">{ch.name}</span>
                      </p>
                      <p className="text-xs text-slate-400 truncate mt-0.5">
                        {mode === 'history' && watchedAt
                          ? formatRelativeTime(watchedAt)
                          : ch.group}
                        {ch.quality ? ` · ${ch.quality}` : ''}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavorite(ch.id)}
                    aria-label={
                      isFav
                        ? `Hapus ${ch.name} dari favorit`
                        : `Tambahkan ${ch.name} ke favorit`
                    }
                    className={`h-9 w-9 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                      isFav
                        ? 'text-rose-400 hover:bg-rose-500/15'
                        : 'text-slate-600 hover:text-slate-200 hover:bg-white/6'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              );
            })}
          </div>

          {channels.length > visibleCount && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + GRID_STEP)}
                className="px-6 py-2.5 rounded-lg bg-[#11151D] hover:bg-[#171C26] border border-white/10 text-xs font-medium text-slate-200 transition-colors cursor-pointer tabular-nums"
              >
                Tampilkan lebih banyak ({(channels.length - visibleCount).toLocaleString('id-ID')} tersisa)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
