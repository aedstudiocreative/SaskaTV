import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Heart, Loader2, Play, Radio, Search, X } from 'lucide-react';
import type { CategorySummary, Channel, StreamType } from '../types/tv';
import { ChannelLogo } from './ChannelLogo';

interface ChannelSidebarProps {
  channels: Channel[];
  categories: CategorySummary[];
  activeChannelId: string | null;
  favorites: Set<string>;
  selectedCategory: string;
  searchQuery: string;
  streamFilter: 'all' | StreamType;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  onCategoryChange: (category: string) => void;
  onSearchChange: (q: string) => void;
  onStreamFilterChange: (filter: 'all' | StreamType) => void;
  onScanRadio?: () => void;
  isScanningRadio?: boolean;
  radioScanMessage?: string | null;
  className?: string;
}

const PAGE_STEP = 60;

export function ChannelSidebar({
  channels,
  categories,
  activeChannelId,
  favorites,
  selectedCategory,
  searchQuery,
  streamFilter,
  onSelectChannel,
  onToggleFavorite,
  onCategoryChange,
  onSearchChange,
  onStreamFilterChange,
  onScanRadio,
  isScanningRadio = false,
  radioScanMessage = null,
  className = '',
}: ChannelSidebarProps) {
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);

  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [selectedCategory, searchQuery, streamFilter]);

  const visibleChannels = useMemo(
    () => channels.slice(0, visibleCount),
    [channels, visibleCount]
  );

  const hasMore = channels.length > visibleCount;

  return (
    <aside
      className={`flex flex-col rounded-xl bg-[#11151D] border border-white/8 overflow-hidden ${className}`}
    >
      {/* Search + Category Controls */}
      <div className="p-4 border-b border-white/8 bg-[#0E1219] space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 className="font-display text-sm font-semibold text-white truncate">Daftar Saluran</h2>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
              {channels.length.toLocaleString('id-ID')}
            </span>
          </div>
          {onScanRadio && (
            <button
              type="button"
              onClick={onScanRadio}
              disabled={isScanningRadio}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#171C26] hover:bg-[#1E2634] disabled:opacity-60 border border-white/10 text-[11px] font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Pindai otomatis stasiun radio online aktif wilayah Indonesia"
            >
              {isScanningRadio ? (
                <Loader2 className="h-3.5 w-3.5 text-rose-400 animate-spin" />
              ) : (
                <Radio className="h-3.5 w-3.5 text-rose-400" />
              )}
              {isScanningRadio ? 'Memindai...' : 'Scan Radio ID'}
            </button>
          )}
        </div>

        {radioScanMessage && (
          <p className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-1.5">
            {radioScanMessage}
          </p>
        )}

        <div className="relative">
          <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari saluran atau nomor..."
            aria-label="Cari saluran"
            className="w-full rounded-lg bg-[#090B0F] border border-white/8 pl-9 pr-9 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E11D48] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Bersihkan pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white p-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="relative">
          <select
            value={selectedCategory}
            onChange={(e) => onCategoryChange(e.target.value)}
            aria-label="Pilih kategori saluran"
            className="w-full appearance-none rounded-lg bg-[#090B0F] border border-white/8 pl-3 pr-8 py-2 text-xs text-slate-200 focus:outline-none focus:border-[#E11D48] transition-colors cursor-pointer"
          >
            <option value="ALL">Semua Kategori</option>
            <option value="FAVORITES">Favorit Saya ({favorites.size})</option>
            {categories.map((cat) => (
              <option key={cat.name} value={cat.name}>
                {cat.name} ({cat.count})
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none h-4 w-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#090B0F] border border-white/6">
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
              className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                streamFilter === item.key
                  ? 'bg-[#1B2230] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Channel List */}
      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
        {visibleChannels.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-200">Tidak ada saluran ditemukan</p>
            <p className="text-xs text-slate-500">
              Ubah kata kunci pencarian atau pilih kategori lain.
            </p>
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onCategoryChange('ALL');
                onStreamFilterChange('all');
              }}
              className="mt-2 px-3.5 py-2 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              Tampilkan Semua
            </button>
          </div>
        ) : (
          <>
            {visibleChannels.map((ch) => {
              const isActive = ch.id === activeChannelId;
              const isFav = favorites.has(ch.id);
              return (
                <div
                  key={ch.id}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 transition-colors ${
                    isActive
                      ? 'bg-[#E11D48]/10'
                      : 'hover:bg-white/[0.035]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectChannel(ch)}
                    className="flex flex-1 items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <span
                      className={`w-7 shrink-0 font-mono text-[11px] tabular-nums text-right ${
                        isActive ? 'text-rose-400 font-semibold' : 'text-slate-500'
                      }`}
                    >
                      {isActive ? (
                        <Play className="h-3.5 w-3.5 ml-auto fill-current" />
                      ) : (
                        String(ch.number).padStart(3, '0')
                      )}
                    </span>

                    <ChannelLogo
                      name={ch.name}
                      logo={ch.logo}
                      isAudio={ch.streamType === 'audio'}
                      size="sm"
                    />

                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-[13px] font-medium leading-tight truncate ${
                          isActive ? 'text-white' : 'text-slate-200'
                        }`}
                      >
                        {ch.name}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-1">
                        {ch.group}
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
                        : 'text-slate-600 hover:text-slate-300 hover:bg-white/6'
                    }`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              );
            })}

            {hasMore && (
              <div className="p-3.5">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_STEP)}
                  className="w-full py-2.5 rounded-lg bg-[#090B0F] hover:bg-[#171C26] border border-white/8 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer tabular-nums"
                >
                  Muat lebih banyak ({(channels.length - visibleCount).toLocaleString('id-ID')} tersisa)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
