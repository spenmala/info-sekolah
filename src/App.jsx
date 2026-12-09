import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import NotificationButton from './components/NotificationButton';
import IOSInstallBanner from './components/IOSInstallBanner';
import StaffDashboard from './components/StaffDashboard';
import InstallAppButton from './components/InstallAppButton';

const CATEGORIES = [
  { id: 'semua', label: 'Semua' },
  { id: 'jadwal', label: 'Jadwal' },
  { id: 'kegiatan', label: 'Kegiatan' },
  { id: 'pramuka', label: 'Pramuka' },
  { id: 'ekskul', label: 'Ekskul' },
  { id: 'umum', label: 'Umum' },
];

const CATEGORY_STYLES = {
  jadwal: 'bg-sky-100 text-sky-800 border-sky-200',
  kegiatan: 'bg-violet-100 text-violet-800 border-violet-200',
  pramuka: 'bg-amber-100 text-amber-900 border-amber-200',
  ekskul: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  umum: 'bg-slate-100 text-slate-700 border-slate-200',
};

const PREFETCH_PAST_DAYS = 3;
const PREFETCH_FUTURE_DAYS = 14;
const AUTO_SYNC_INTERVAL_MS = 30 * 1000; // Sinkronisasi ulang maksimal tiap 30 detik saat buka ulang tab

function toLocalISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date, amount) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function getPrefetchRange() {
  const today = new Date();
  return {
    today,
    startStr: toLocalISODate(addDays(today, -PREFETCH_PAST_DAYS)),
    endStr: toLocalISODate(addDays(today, PREFETCH_FUTURE_DAYS)),
  };
}

function formatTime(timeStr) {
  if (!timeStr) return '--:--';
  return timeStr.slice(0, 5);
}

function formatFullDateID(date) {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export default function App() {
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [defaultSchedules, setDefaultSchedules] = useState({});
  const [infosByDate, setInfosByDate] = useState({});
  const [selectedCategory, setSelectedCategory] = useState('semua');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Ref untuk melacak cache & jeda sinkronisasi latar belakang
  const fetchedDatesRef = useRef(new Set());
  const initialPrefetchDoneRef = useRef(false);
  const lastSyncedRef = useRef(0);

  // State Otentikasi Guru/Pembina/Admin
  const [staffProfile, setStaffProfile] = useState(null);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [showDashboard, setShowDashboard] = useState(false);

  const selectedDateStr = useMemo(() => toLocalISODate(selectedDate), [selectedDate]);
  const todayStr = useMemo(() => toLocalISODate(new Date()), []);
  const tomorrowStr = useMemo(() => toLocalISODate(addDays(new Date(), 1)), []);

  const quickDates = useMemo(() => {
    const start = new Date();
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, []);

  // Cek apakah email yang login terdaftar aktif di tabel allowed_users
  const verifyWhitelist = useCallback(async (user) => {
    if (!user?.email) {
      setStaffProfile(null);
      setShowDashboard(false);
      return;
    }

    const { data, error } = await supabase
      .from('allowed_users')
      .select('*')
      .ilike('email', user.email)
      .eq('is_active', true)
      .maybeSingle();

    if (error || !data) {
      await supabase.auth.signOut();
      setStaffProfile(null);
      setShowDashboard(false);
      setAuthError(
        `Akun Google (${user.email}) belum terdaftar sebagai pengelola. Hubungi Admin Sekolah.`
      );
      return;
    }

    setAuthError('');
    setStaffProfile(data);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        verifyWhitelist(session.user);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        verifyWhitelist(session.user);
      } else {
        setStaffProfile(null);
        setShowDashboard(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [verifyWhitelist]);

  const handleGoogleLogin = async () => {
    setAuthError('');
    setAuthLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${window.location.pathname}`,
      },
    });
    if (error) {
      setAuthError(`Gagal login Google: ${error.message}`);
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setStaffProfile(null);
    setShowDashboard(false);
  };

  const loadDefaultSchedules = useCallback(async () => {
    const { data, error } = await supabase.from('default_schedules').select('*');
    if (error) {
      console.error('Gagal memuat jadwal standar:', error);
      setErrorMsg('Gagal terhubung ke database sekolah.');
      return;
    }

    const mapped = {};
    (data || []).forEach((row) => {
      mapped[row.day_of_week] = row;
    });
    setDefaultSchedules(mapped);
  }, []);

  // Muat sekaligus pengumuman untuk rentang -3 hari s/d +14 hari ke depan
  const loadPrefetchedInfos = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setErrorMsg('');
    }

    const { today, startStr, endStr } = getPrefetchRange();
    const { data, error } = await supabase
      .from('daily_infos')
      .select('*')
      .gte('target_date', startStr)
      .lte('target_date', endStr)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Gagal memuat info harian:', error);
      if (!silent) {
        setErrorMsg('Gagal memuat informasi sekolah.');
        setLoading(false);
      }
      return;
    }

    const grouped = {};
    for (let offset = -PREFETCH_PAST_DAYS; offset <= PREFETCH_FUTURE_DAYS; offset += 1) {
      const iso = toLocalISODate(addDays(today, offset));
      grouped[iso] = [];
      fetchedDatesRef.current.add(iso);
    }

    (data || []).forEach((item) => {
      if (!grouped[item.target_date]) grouped[item.target_date] = [];
      grouped[item.target_date].push(item);
    });

    setInfosByDate((prev) => ({ ...prev, ...grouped }));
    initialPrefetchDoneRef.current = true;
    lastSyncedRef.current = Date.now();
    setErrorMsg('');
    if (!silent) setLoading(false);
  }, []);

  // Muat 1 tanggal khusus jika pengguna memilih tanggal di luar rentang 14 hari
  const loadSingleDateInfos = useCallback(async (dateStr, silent = false) => {
    if (!silent) {
      setLoading(true);
      setErrorMsg('');
    }

    const { data, error } = await supabase
      .from('daily_infos')
      .select('*')
      .eq('target_date', dateStr)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Gagal memuat info tanggal khusus:', error);
      if (!silent) {
        setErrorMsg('Gagal memuat informasi untuk tanggal ini.');
        setLoading(false);
      }
      return;
    }

    fetchedDatesRef.current.add(dateStr);
    setInfosByDate((prev) => ({ ...prev, [dateStr]: data || [] }));
    setErrorMsg('');
    if (!silent) setLoading(false);
  }, []);

  // Muat data awal secara paralel saat aplikasi dibuka
  useEffect(() => {
    Promise.all([loadDefaultSchedules(), loadPrefetchedInfos(false)]);
  }, [loadDefaultSchedules, loadPrefetchedInfos]);

  // Jika pengguna memilih tanggal di luar jendela 14 hari yang belum ada di cache, ambil dari server
  useEffect(() => {
    const { startStr, endStr } = getPrefetchRange();
    const isInPrefetchWindow = selectedDateStr >= startStr && selectedDateStr <= endStr;

    if (
      !fetchedDatesRef.current.has(selectedDateStr) &&
      (!isInPrefetchWindow || initialPrefetchDoneRef.current)
    ) {
      loadSingleDateInfos(selectedDateStr, false);
    }
  }, [selectedDateStr, loadSingleDateInfos]);

  // Sinkronisasi otomatis secara senyap saat pengguna membuka kembali aplikasi PWA di HP
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncedRef.current < AUTO_SYNC_INTERVAL_MS) return;

      loadDefaultSchedules();
      loadPrefetchedInfos(true);

      const { startStr, endStr } = getPrefetchRange();
      if (selectedDateStr < startStr || selectedDateStr > endStr) {
        loadSingleDateInfos(selectedDateStr, true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [selectedDateStr, loadDefaultSchedules, loadPrefetchedInfos, loadSingleDateInfos]);

  const handleDataChanged = () => {
    loadDefaultSchedules();
    loadPrefetchedInfos(true);

    const { startStr, endStr } = getPrefetchRange();
    if (selectedDateStr < startStr || selectedDateStr > endStr) {
      loadSingleDateInfos(selectedDateStr, true);
    }
  };

  const isSelectedDateCached = Object.prototype.hasOwnProperty.call(infosByDate, selectedDateStr);
  const dailyInfos = useMemo(
    () => (isSelectedDateCached ? infosByDate[selectedDateStr] : []),
    [infosByDate, selectedDateStr, isSelectedDateCached]
  );

  const activeSchedule = useMemo(() => {
    const base = defaultSchedules[selectedDate.getDay()];
    const holidayItem = dailyInfos.find((item) => item.is_holiday);
    const daringItem = dailyInfos.find((item) => item.is_daring);
    const overrideItem = dailyInfos.find(
      (item) => item.override_jam_masuk || item.override_jam_pulang
    );

    if (holidayItem) {
      return {
        isHoliday: true,
        isDaring: false,
        isOverridden: true,
        jamMasuk: null,
        jamPulang: null,
        keterangan: holidayItem.title,
      };
    }

    if (daringItem) {
      return {
        isHoliday: false,
        isDaring: true,
        isOverridden: true,
        jamMasuk: null,
        jamPulang: null,
        keterangan: daringItem.title,
      };
    }

    if (overrideItem) {
      return {
        isHoliday: false,
        isDaring: false,
        isOverridden: true,
        jamMasuk: overrideItem.override_jam_masuk || base?.jam_masuk,
        jamPulang: overrideItem.override_jam_pulang || base?.jam_pulang,
        keterangan: overrideItem.title,
      };
    }

    return {
      isHoliday: base ? !base.is_school_day : false,
      isDaring: false,
      isOverridden: false,
      jamMasuk: base?.jam_masuk || null,
      jamPulang: base?.jam_pulang || null,
      keterangan: base?.keterangan || 'Jadwal KBM Normal',
    };
  }, [defaultSchedules, dailyInfos, selectedDate]);

  const filteredInfos = useMemo(() => {
    if (selectedCategory === 'semua') return dailyInfos;
    return dailyInfos.filter((item) => item.category === selectedCategory);
  }, [dailyInfos, selectedCategory]);

  const handleDateInputChange = (e) => {
    if (!e.target.value) return;
    const [y, m, d] = e.target.value.split('-').map(Number);
    setSelectedDate(new Date(y, m - 1, d));
  };

  // Tampilkan Dashboard jika Guru/Admin membuka panel kelola
  if (showDashboard && staffProfile) {
    return (
      <StaffDashboard
        staffProfile={staffProfile}
        selectedDateStr={selectedDateStr}
        onClose={() => setShowDashboard(false)}
        onDataChanged={handleDataChanged}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-20 text-slate-900">
      {/* Header */}
      <header className="bg-teal-700 text-white shadow-sm">
        <div className="mx-auto max-w-2xl px-4 py-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
                alt="Logo SMP Negeri 05 Lumajang"
                className="h-11 w-11 shrink-0 rounded-xl bg-white/95 object-contain p-1 shadow-sm"
              />
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-teal-100">
                  Papan Informasi Harian
                </p>
                <h1 className="text-[15px] font-bold leading-snug sm:text-xl">
                  SMP NEGERI 05 LUMAJANG
                </h1>
              </div>
            </div>

            {staffProfile ? (
              <button
                type="button"
                onClick={() => setShowDashboard(true)}
                className="shrink-0 rounded-xl bg-white px-3 py-2 text-xs font-bold text-teal-800 shadow-sm hover:bg-teal-50"
              >
                Dashboard ({staffProfile.role})
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={authLoading}
                className="shrink-0 rounded-xl border border-teal-400/60 bg-teal-800/70 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {authLoading ? 'Mengarahkan...' : 'Login Guru'}
              </button>
            )}
          </div>

          <div className="mt-4 space-y-2.5">
            <NotificationButton />
            <InstallAppButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 pt-5">
        {authError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
            {authError}
          </div>
        )}

        {/* Navigasi Tanggal */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedDate(new Date())}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  selectedDateStr === todayStr
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(addDays(new Date(), 1))}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  selectedDateStr === tomorrowStr
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Besok
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedDate((prev) => addDays(prev, -1))}
                aria-label="Hari sebelumnya"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                &larr;
              </button>
              <input
                type="date"
                value={selectedDateStr}
                onChange={handleDateInputChange}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-teal-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSelectedDate((prev) => addDays(prev, 1))}
                aria-label="Hari berikutnya"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                &rarr;
              </button>
            </div>
          </div>

          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {quickDates.map((d) => {
              const iso = toLocalISODate(d);
              const isSelected = iso === selectedDateStr;
              const hasInfo = (infosByDate[iso]?.length || 0) > 0;
              const shortDay = new Intl.DateTimeFormat('id-ID', { weekday: 'short' }).format(d);
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDate(d)}
                  className={`flex min-w-[3.5rem] flex-col items-center rounded-xl border px-2 py-2 text-center transition ${
                    isSelected
                      ? 'border-teal-600 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-medium uppercase">{shortDay}</span>
                  <span className="text-base font-bold">{d.getDate()}</span>
                  <span
                    className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                      hasInfo ? (isSelected ? 'bg-teal-600' : 'bg-amber-500') : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </section>

        {/* Kartu Ringkasan Jadwal Masuk & Pulang */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-slate-500">Jadwal Tanggal Dipilih</p>
              <h2 className="text-base font-bold text-slate-900">
                {formatFullDateID(selectedDate)}
              </h2>
            </div>
            {activeSchedule.isDaring ? (
              <span className="rounded-full bg-indigo-100 px-2.5 py-1 text-[11px] font-semibold text-indigo-800">
                Pembelajaran Daring
              </span>
            ) : activeSchedule.isOverridden ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                Jadwal Khusus
              </span>
            ) : null}
          </div>

          {activeSchedule.isHoliday ? (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-center">
              <p className="text-sm font-bold text-rose-700">Tidak Ada KBM / Hari Libur</p>
              <p className="mt-0.5 text-xs text-rose-600">{activeSchedule.keterangan}</p>
            </div>
          ) : activeSchedule.isDaring ? (
            <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-center">
              <p className="text-sm font-bold text-indigo-900">
                Pembelajaran Daring (Belajar dari Rumah)
              </p>
              <p className="mt-1 text-xs text-indigo-800">
                Tidak ada jadwal berangkat dan pulang ke sekolah. Tugas dan arahan belajar
                disampaikan guru melalui grup WhatsApp.
              </p>
              <p className="mt-2 inline-block rounded-lg bg-white/80 px-3 py-1 text-xs font-semibold text-indigo-900">
                {activeSchedule.keterangan}
              </p>
            </div>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-teal-100 bg-teal-50/70 p-3 text-center">
                  <p className="text-xs font-medium text-teal-700">Jam Masuk</p>
                  <p className="mt-1 text-2xl font-extrabold text-teal-900">
                    {formatTime(activeSchedule.jamMasuk)}
                  </p>
                  <p className="text-[11px] text-teal-700">WIB</p>
                </div>
                <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-3 text-center">
                  <p className="text-xs font-medium text-sky-700">Jam Pulang</p>
                  <p className="mt-1 text-2xl font-extrabold text-sky-900">
                    {formatTime(activeSchedule.jamPulang)}
                  </p>
                  <p className="text-[11px] text-sky-700">WIB</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-600">
                <strong>Keterangan:</strong> {activeSchedule.keterangan}
              </p>
            </>
          )}
        </section>

        {/* Filter Kategori */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedCategory === cat.id
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Daftar Informasi & Kegiatan */}
        <section className="space-y-3">
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {errorMsg}
            </div>
          )}

          {!isSelectedDateCached && loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              Memuat informasi...
            </div>
          ) : filteredInfos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
              <p className="text-sm font-medium text-slate-700">
                Belum ada pengumuman tambahan pada tanggal ini.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Kegiatan belajar mengikuti jadwal rutin di atas.
              </p>
            </div>
          ) : (
            filteredInfos.map((info) => (
              <article
                key={info.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                      CATEGORY_STYLES[info.category] || CATEGORY_STYLES.umum
                    }`}
                  >
                    {info.category}
                  </span>
                  {info.is_pinned && (
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                      Penting
                    </span>
                  )}
                </div>

                <h3 className="mt-2 text-base font-bold text-slate-900">{info.title}</h3>
                <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                  {info.content}
                </p>

                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                  <span>
                    Oleh: <strong>{info.author_name}</strong> ({info.author_bidang})
                  </span>
                </div>
              </article>
            ))
          )}
        </section>
      </main>

      <IOSInstallBanner />
    </div>
  );
}