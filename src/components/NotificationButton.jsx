import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase'; // Sesuaikan path client Supabase Anda
import {
  isIOSDevice,
  isStandalonePWA,
  isWebPushSupported,
  urlBase64ToUint8Array,
} from '../utils/pushUtils';

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY;

export default function NotificationButton() {
  const [status, setStatus] = useState('checking');
  // Kemungkinan status: checking | unsupported | ios-needs-install | denied | subscribed | unsubscribed
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    async function checkSubscription() {
      // Di iOS, Push API baru tersedia setelah PWA dipasang ke Layar Utama
      if (isIOSDevice() && !isStandalonePWA()) {
        setStatus('ios-needs-install');
        return;
      }

      if (!isWebPushSupported()) {
        setStatus('unsupported');
        return;
      }

      if (Notification.permission === 'denied') {
        setStatus('denied');
        return;
      }

      try {
        const registration = await navigator.serviceWorker.ready;
        const existingSub = await registration.pushManager.getSubscription();
        setStatus(existingSub ? 'subscribed' : 'unsubscribed');
      } catch (err) {
        console.error('Gagal memeriksa status notifikasi:', err);
        setStatus('unsubscribed');
      }
    }

    checkSubscription();
  }, []);

  const handleSubscribe = async () => {
    setErrorMsg('');

    if (!VAPID_PUBLIC_KEY) {
      setErrorMsg('Kunci VAPID belum dikonfigurasi di sistem.');
      return;
    }

    setLoading(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus(permission === 'denied' ? 'denied' : 'unsubscribed');
        setLoading(false);
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });

      const subJson = subscription.toJSON();
      const p256dh = subJson.keys?.p256dh;
      const auth = subJson.keys?.auth;

      if (!subscription.endpoint || !p256dh || !auth) {
        throw new Error('Data langganan push dari browser tidak lengkap.');
      }

      const { error } = await supabase.rpc('register_push_subscription', {
        p_endpoint: subscription.endpoint,
        p_p256dh: p256dh,
        p_auth: auth,
        p_user_agent: navigator.userAgent,
      });

      if (error) throw error;

      setStatus('subscribed');
    } catch (err) {
      console.error('Gagal mengaktifkan notifikasi:', err);
      setErrorMsg('Gagal mengaktifkan notifikasi. Coba muat ulang halaman.');
    } finally {
      setLoading(false);
    }
  };

  const handleUnsubscribe = async () => {
    setErrorMsg('');
    setLoading(true);

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (subscription) {
        await supabase.rpc('unregister_push_subscription', {
          p_endpoint: subscription.endpoint,
        });
        await subscription.unsubscribe();
      }

      setStatus('unsubscribed');
    } catch (err) {
      console.error('Gagal menonaktifkan notifikasi:', err);
      setErrorMsg('Gagal mematikan notifikasi. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  if (status === 'checking' || status === 'unsupported') {
    return null;
  }

  if (status === 'ios-needs-install') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
        Pasang aplikasi ke <strong>Layar Utama</strong> iPhone terlebih dahulu untuk mengaktifkan notifikasi info sekolah.
      </div>
    );
  }

  if (status === 'denied') {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200">
        Izin notifikasi diblokir di browser. Aktifkan kembali melalui pengaturan situs pada ikon gembok di bilah alamat browser Anda.
      </div>
    );
  }

  const isSubscribed = status === 'subscribed';

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={isSubscribed ? handleUnsubscribe : handleSubscribe}
        disabled={loading}
        className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60 ${
          isSubscribed
            ? 'border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200 dark:hover:bg-teal-900/50'
            : 'bg-teal-600 text-white shadow-sm hover:bg-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400'
        }`}
      >
        <svg
          className="h-4 w-4 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          {isSubscribed ? (
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          ) : (
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
            />
          )}
        </svg>
        <span>
          {loading
            ? 'Memproses...'
            : isSubscribed
              ? 'Notifikasi Aktif (Ketuk untuk Matikan)'
              : 'Aktifkan Notifikasi Info Terbaru'}
        </span>
      </button>

      {errorMsg && (
        <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}
    </div>
  );
}