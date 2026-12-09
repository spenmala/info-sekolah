import { useEffect, useState } from 'react';
import { isIOSDevice, isStandalonePWA } from '../utils/pushUtils';

const DISMISS_KEY = 'ios_pwa_banner_dismissed_until';

export default function IOSInstallBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isIOSDevice() || isStandalonePWA()) return;

    const dismissedUntil = Number(localStorage.getItem(DISMISS_KEY) || 0);
    if (Date.now() < dismissedUntil) return;

    setVisible(true);
  }, []);

  const handleDismiss = () => {
    const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    localStorage.setItem(DISMISS_KEY, String(Date.now() + threeDaysMs));
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <img
  src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
  alt="Ikon Aplikasi Sekolah"
  className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700"
/>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Pasang di Layar Utama iPhone
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Wajib agar notifikasi jadwal &amp; pengumuman bisa masuk.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Tutup panduan"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <ol className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
        <li className="flex items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[11px] font-bold text-white">
            1
          </span>
          <span className="flex flex-wrap items-center gap-1">
            Pastikan dibuka lewat <strong>Safari</strong>, lalu ketuk ikon <strong>Bagikan</strong>
            <svg
              className="inline h-4 w-4 text-sky-600 dark:text-sky-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 8.25H7.5a2.25 2.25 0 00-2.25 2.25v9a2.25 2.25 0 002.25 2.25h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25H15m0-3l-3-3m0 0l-3 3m3-3v11.25"
              />
            </svg>
            di bagian bawah layar.
          </span>
        </li>
        <li className="flex items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[11px] font-bold text-white">
            2
          </span>
          <span>
            Geser ke bawah dan pilih <strong>Tambahkan ke Layar Utama</strong> (<em>Add to Home Screen</em>).
          </span>
        </li>
        <li className="flex items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[11px] font-bold text-white">
            3
          </span>
          <span>
            Buka aplikasi dari ikon di Layar Utama, lalu ketuk <strong>Aktifkan Notifikasi</strong>.
          </span>
        </li>
      </ol>
    </div>
  );
}