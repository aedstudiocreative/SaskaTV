import { useRef, useState } from 'react';
import { FileUp, Link2, Trash2, X } from 'lucide-react';
import type { StoredCustomPlaylist } from '../utils/storage';

interface PlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultChannelCount: number;
  customPlaylists: StoredCustomPlaylist[];
  onImportUrl: (url: string, name: string) => Promise<void>;
  onImportText: (content: string, name: string) => Promise<void>;
  onDeleteCustomPlaylist: (id: string) => void;
}

type TabKey = 'url' | 'file' | 'paste';

export function PlaylistModal({
  isOpen,
  onClose,
  defaultChannelCount,
  customPlaylists,
  onImportUrl,
  onImportText,
  onDeleteCustomPlaylist,
}: PlaylistModalProps) {
  const [tab, setTab] = useState<TabKey>('url');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [rawText, setRawText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleSubmitUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      setError('Masukkan URL playlist M3U terlebih dahulu.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await onImportUrl(url.trim(), name.trim() || 'Playlist Tambahan');
      setName('');
      setUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat playlist.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim()) {
      setError('Tempel isi file M3U terlebih dahulu.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await onImportText(rawText, name.trim() || 'Playlist Manual');
      setName('');
      setRawText('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Format M3U tidak valid.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      const text = await file.text();
      await onImportText(text, name.trim() || file.name.replace(/\.(m3u8?|txt)$/i, ''));
      setName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca file playlist.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="playlist-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-[#11151D] border border-white/10 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/8">
          <div>
            <h2 id="playlist-modal-title" className="font-display text-lg font-semibold text-white">
              Kelola Playlist
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
              Playlist bawaan SaskaTV memuat {defaultChannelCount.toLocaleString('id-ID')} saluran
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/8 transition-colors cursor-pointer"
            aria-label="Tutup dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090B0F] border border-white/6">
            {(
              [
                { key: 'url', label: 'Dari URL' },
                { key: 'file', label: 'Unggah File' },
                { key: 'paste', label: 'Tempel M3U' },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setTab(item.key);
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === item.key
                    ? 'bg-[#171C26] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="playlist-name" className="block text-xs font-medium text-slate-300">
              Nama Playlist (opsional)
            </label>
            <input
              id="playlist-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: TV Daerah Favorit"
              className="w-full rounded-lg bg-[#090B0F] border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E11D48]"
            />
          </div>

          {tab === 'url' && (
            <form onSubmit={handleSubmitUrl} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="playlist-url" className="block text-xs font-medium text-slate-300">
                  URL Playlist M3U / M3U8
                </label>
                <div className="relative">
                  <Link2 className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="playlist-url"
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://contoh.com/playlist.m3u"
                    className="w-full rounded-lg bg-[#090B0F] border border-white/10 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E11D48]"
                  />
                </div>
              </div>
              {error && <p className="text-xs text-rose-400">{error}</p>}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-[#E11D48] hover:bg-[#F43F5E] disabled:opacity-50 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                {loading ? 'Memuat playlist...' : 'Tambahkan Playlist'}
              </button>
            </form>
          )}

          {tab === 'file' && (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept=".m3u,.m3u8,.txt"
                onChange={handleFileChange}
                className="hidden"
                id="m3u-file-upload"
              />
              <label
                htmlFor="m3u-file-upload"
                className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 bg-[#090B0F] py-8 px-4 text-center hover:border-[#E11D48]/60 transition-colors cursor-pointer"
              >
                <FileUp className="h-6 w-6 text-slate-400" />
                <span className="text-sm font-medium text-white">
                  {loading ? 'Membaca file...' : 'Pilih file .m3u atau .m3u8'}
                </span>
                <span className="text-xs text-slate-500">
                  Saluran akan digabungkan ke daftar SaskaTV Anda
                </span>
              </label>
              {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>
          )}

          {tab === 'paste' && (
            <form onSubmit={handleSubmitText} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="playlist-raw" className="block text-xs font-medium text-slate-300">
                  Isi Playlist M3U
                </label>
                <textarea
                  id="playlist-raw"
                  rows={5}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={'#EXTM3U\n#EXTINF:-1 group-title="Indonesia",TV Contoh\nhttps://contoh.com/live.m3u8'}
                  className="w-full rounded-lg bg-[#090B0F] border border-white/10 px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-[#E11D48] resize-none"
                />
              </div>
              {error && <p className="text-xs text-rose-400">{error}</p>}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-[#E11D48] hover:bg-[#F43F5E] disabled:opacity-50 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                {loading ? 'Memproses...' : 'Impor Saluran'}
              </button>
            </form>
          )}

          {customPlaylists.length > 0 && (
            <div className="pt-4 border-t border-white/8 space-y-2.5">
              <h3 className="text-xs font-medium text-slate-400">Playlist Tambahan Tersimpan</h3>
              <ul className="space-y-2 max-h-32 overflow-y-auto">
                {customPlaylists.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#090B0F] border border-white/6"
                  >
                    <span className="text-xs text-slate-200 truncate">{item.name}</span>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomPlaylist(item.id)}
                      className="text-slate-500 hover:text-rose-400 transition-colors p-1 cursor-pointer"
                      aria-label={`Hapus playlist ${item.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
