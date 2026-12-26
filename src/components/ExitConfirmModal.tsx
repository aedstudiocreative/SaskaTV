import { LogOut } from 'lucide-react';

interface ExitConfirmModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ExitConfirmModal({
  isOpen,
  onCancel,
  onConfirm,
}: ExitConfirmModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="exit-dialog-title"
      aria-describedby="exit-dialog-desc"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-[#11151D] border border-white/10 p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <div className="h-10 w-10 shrink-0 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center text-rose-400">
            <LogOut className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2
              id="exit-dialog-title"
              className="font-display text-base font-semibold text-white"
            >
              Keluar dari SaskaTV?
            </h2>
            <p
              id="exit-dialog-desc"
              className="text-xs text-slate-400 leading-relaxed"
            >
              Siaran yang sedang diputar akan dihentikan dan aplikasi akan ditutup.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-lg bg-[#171C26] hover:bg-[#1E2634] border border-white/10 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 sm:flex-none px-5 py-2.5 rounded-lg bg-[#E11D48] hover:bg-[#F43F5E] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            Keluar
          </button>
        </div>
      </div>
    </div>
  );
}
