import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const INITIAL_INFO_FORM = (defaultDate) => ({
  id: null,
  target_date: defaultDate,
  title: '',
  content: '',
  category: 'umum',
  schedule_mode: 'normal', // 'normal' | 'custom' | 'daring' | 'holiday'
  override_jam_masuk: '',
  override_jam_pulang: '',
  is_pinned: false,
});

function formatDateIndo(isoDate) {
  if (!isoDate) return '-';
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(y, m - 1, d));
}

function buildWhatsAppText(item) {
  const appUrl = `${window.location.origin}${window.location.pathname}`;
  const tanggal = formatDateIndo(item.target_date);
  const kategori = String(item.category || 'umum').toUpperCase();

  let statusLine = '';
  if (item.is_holiday) {
    statusLine = '\n*Status:* HARI LIBUR / TIDAK ADA KBM';
  } else if (item.is_daring) {
    statusLine = '\n*Status:* PEMBELAJARAN DARING (Belajar dari Rumah)';
  } else if (item.override_jam_masuk || item.override_jam_pulang) {
    const masuk = item.override_jam_masuk ? item.override_jam_masuk.slice(0, 5) : 'Jadwal rutin';
    const pulang = item.override_jam_pulang ? item.override_jam_pulang.slice(0, 5) : 'Jadwal rutin';
    statusLine = `\n*Jadwal Khusus:* Masuk ${masuk} - Pulang ${pulang} WIB`;
  }

  return [
    `*INFO HARIAN SMP NEGERI 05 LUMAJANG [${kategori}]*`,
    `Hari/Tanggal: ${tanggal}${statusLine}`,
    '',
    `*${item.title}*`,
    item.content,
    '',
    `Disampaikan oleh: ${item.author_name} (${item.author_bidang})`,
    '',
    `Cek jadwal & info lengkap di aplikasi:`,
    appUrl,
  ].join('\n');
}

export default function StaffDashboard({
  staffProfile,
  selectedDateStr,
  onClose,
  onDataChanged,
  onLogout,
}) {
  const isAdmin = staffProfile.role === 'admin';
  const [activeTab, setActiveTab] = useState('info'); // 'info' | 'schedules' | 'users'
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [lastSavedInfo, setLastSavedInfo] = useState(null);

  // --- STATE TAB 1: KELOLA INFO HARIAN ---
  const [infoForm, setInfoForm] = useState(() => INITIAL_INFO_FORM(selectedDateStr));
  const [recentInfos, setRecentInfos] = useState([]);
  const [savingInfo, setSavingInfo] = useState(false);

  // --- STATE TAB 2: KELOLA JADWAL RUTIN (KHUSUS ADMIN) ---
  const [schedules, setSchedules] = useState([]);
  const [savingScheduleId, setSavingScheduleId] = useState(null);

  // --- STATE TAB 3: KELOLA GURU/PEMBINA (KHUSUS ADMIN) ---
  const [staffList, setStaffList] = useState([]);
  const [newStaff, setNewStaff] = useState({
    email: '',
    nama: '',
    role: 'guru',
    bidang: 'Kurikulum',
  });
  const [savingStaff, setSavingStaff] = useState(false);

  const showNotice = (type, text) => {
    setNotice({ type, text });
    setTimeout(() => setNotice({ type: '', text: '' }), 4500);
  };

  const handleShareWhatsApp = (item) => {
    const text = buildWhatsAppText(item);
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopyWhatsApp = async (item) => {
    const text = buildWhatsAppText(item);
    try {
      await navigator.clipboard.writeText(text);
      showNotice('success', 'Format pesan WhatsApp disalin. Tinggal tempel (paste) di grup WA.');
    } catch {
      showNotice('error', 'Browser tidak mengizinkan salin otomatis. Gunakan tombol Bagikan WA.');
    }
  };

  const fetchRecentInfos = async () => {
    const { data, error } = await supabase
      .from('daily_infos')
      .select('*')
      .order('target_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(25);

    if (!error) setRecentInfos(data || []);
  };

  const fetchSchedules = async () => {
    const { data, error } = await supabase
      .from('default_schedules')
      .select('*')
      .order('day_of_week', { ascending: true });

    if (!error) setSchedules(data || []);
  };

  const fetchStaffList = async () => {
    const { data, error } = await supabase
      .from('allowed_users')
      .select('*')
      .order('role', { ascending: true })
      .order('nama', { ascending: true });

    if (!error) setStaffList(data || []);
  };

  useEffect(() => {
    fetchRecentInfos();
    if (isAdmin) {
      fetchSchedules();
      fetchStaffList();
    }
  }, [isAdmin]);

  // --- AKSI TAB 1: SIMPAN / EDIT / HAPUS INFO ---
  const handleSaveInfo = async (e) => {
    e.preventDefault();
    setSavingInfo(true);

    const payload = {
      target_date: infoForm.target_date,
      title: infoForm.title.trim(),
      content: infoForm.content.trim(),
      category: infoForm.category,
      override_jam_masuk:
        infoForm.schedule_mode === 'custom' ? infoForm.override_jam_masuk || null : null,
      override_jam_pulang:
        infoForm.schedule_mode === 'custom' ? infoForm.override_jam_pulang || null : null,
      is_daring: infoForm.schedule_mode === 'daring',
      is_holiday: infoForm.schedule_mode === 'holiday',
      is_pinned: infoForm.is_pinned,
    };

    let error;
    if (infoForm.id) {
      const res = await supabase
        .from('daily_infos')
        .update(payload)
        .eq('id', infoForm.id);
      error = res.error;
    } else {
      const res = await supabase.from('daily_infos').insert([
        {
          ...payload,
          author_email: staffProfile.email,
          author_name: staffProfile.nama,
          author_bidang: staffProfile.bidang,
        },
      ]);
      error = res.error;
    }

    setSavingInfo(false);

    if (error) {
      console.error('Gagal menyimpan info:', error);
      showNotice('error', `Gagal menyimpan: ${error.message}`);
      return;
    }

    setLastSavedInfo({
      ...payload,
      author_name: staffProfile.nama,
      author_bidang: staffProfile.bidang,
    });
    showNotice(
      'success',
      infoForm.id ? 'Pengumuman berhasil diperbarui.' : 'Pengumuman baru berhasil diterbitkan!'
    );
    setInfoForm(INITIAL_INFO_FORM(selectedDateStr));
    fetchRecentInfos();
    onDataChanged();
  };

  const handleEditInfo = (item) => {
    let mode = 'normal';
    if (item.is_holiday) mode = 'holiday';
    else if (item.is_daring) mode = 'daring';
    else if (item.override_jam_masuk || item.override_jam_pulang) mode = 'custom';

    setInfoForm({
      id: item.id,
      target_date: item.target_date,
      title: item.title,
      content: item.content,
      category: item.category,
      schedule_mode: mode,
      override_jam_masuk: item.override_jam_masuk ? item.override_jam_masuk.slice(0, 5) : '',
      override_jam_pulang: item.override_jam_pulang ? item.override_jam_pulang.slice(0, 5) : '',
      is_pinned: Boolean(item.is_pinned),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteInfo = async (id, title) => {
    if (!window.confirm(`Hapus pengumuman "${title}"?`)) return;

    const { error } = await supabase.from('daily_infos').delete().eq('id', id);
    if (error) {
      showNotice('error', `Gagal menghapus: ${error.message}`);
      return;
    }

    showNotice('success', 'Pengumuman telah dihapus.');
    if (infoForm.id === id) setInfoForm(INITIAL_INFO_FORM(selectedDateStr));
    fetchRecentInfos();
    onDataChanged();
  };

  // --- AKSI TAB 2: UBAH JADWAL RUTIN (ADMIN) ---
  const handleScheduleFieldChange = (dayOfWeek, field, value) => {
    setSchedules((prev) =>
      prev.map((row) =>
        row.day_of_week === dayOfWeek ? { ...row, [field]: value } : row
      )
    );
  };

  const handleSaveSchedule = async (row) => {
    setSavingScheduleId(row.day_of_week);
    const { error } = await supabase
      .from('default_schedules')
      .update({
        is_school_day: row.is_school_day,
        jam_masuk: row.is_school_day ? row.jam_masuk || null : null,
        jam_pulang: row.is_school_day ? row.jam_pulang || null : null,
        keterangan: row.keterangan || '',
      })
      .eq('day_of_week', row.day_of_week);

    setSavingScheduleId(null);

    if (error) {
      showNotice('error', `Gagal memperbarui jadwal ${row.day_name}: ${error.message}`);
      return;
    }

    showNotice('success', `Jadwal rutin hari ${row.day_name} disimpan.`);
    onDataChanged();
  };

  // --- AKSI TAB 3: KELOLA GURU/PEMBINA (ADMIN) ---
  const handleAddStaff = async (e) => {
    e.preventDefault();
    setSavingStaff(true);

    const { error } = await supabase.from('allowed_users').insert([
      {
        email: newStaff.email.trim().toLowerCase(),
        nama: newStaff.nama.trim(),
        role: newStaff.role,
        bidang: newStaff.bidang.trim() || 'Umum',
        is_active: true,
      },
    ]);

    setSavingStaff(false);

    if (error) {
      showNotice('error', `Gagal menambah akun: ${error.message}`);
      return;
    }

    showNotice('success', 'Akun guru/pembina berhasil ditambahkan.');
    setNewStaff({ email: '', nama: '', role: 'guru', bidang: '' });
    fetchStaffList();
  };

  const handleToggleStaffActive = async (staff) => {
    if (staff.email.toLowerCase() === staffProfile.email.toLowerCase()) {
      showNotice('error', 'Anda tidak bisa menonaktifkan akun Anda sendiri.');
      return;
    }

    const { error } = await supabase
      .from('allowed_users')
      .update({ is_active: !staff.is_active })
      .eq('email', staff.email);

    if (error) {
      showNotice('error', `Gagal memperbarui status: ${error.message}`);
      return;
    }
    fetchStaffList();
  };

  const handleDeleteStaff = async (staff) => {
    if (staff.email.toLowerCase() === staffProfile.email.toLowerCase()) {
      showNotice('error', 'Anda tidak bisa menghapus akun Anda sendiri.');
      return;
    }
    if (!window.confirm(`Hapus akses untuk ${staff.nama} (${staff.email})?`)) return;

    const { error } = await supabase
      .from('allowed_users')
      .delete()
      .eq('email', staff.email);

    if (error) {
      showNotice('error', `Gagal menghapus akun: ${error.message}`);
      return;
    }

    showNotice('success', 'Akses akun berhasil dihapus.');
    fetchStaffList();
  };

  return (
    <div className="min-h-screen bg-slate-100 pb-16 text-slate-900">
      {/* Header Dashboard */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white shadow-sm">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
              Panel {staffProfile.role} • {staffProfile.bidang}
            </p>
            <h1 className="text-base font-bold text-slate-900">{staffProfile.nama}</h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Lihat Halaman Publik
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              Keluar
            </button>
          </div>
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
              alt="Logo SMP Negeri 05 Lumajang"
              className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                Panel {staffProfile.role} • {staffProfile.bidang}
              </p>
              <h1 className="text-base font-bold text-slate-900">{staffProfile.nama}</h1>
            </div>
          </div>
        </div>

        {/* Navigasi Tab */}
        <div className="mx-auto flex max-w-3xl gap-1 px-4">
          <button
            type="button"
            onClick={() => setActiveTab('info')}
            className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${activeTab === 'info'
                ? 'border-teal-600 text-teal-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
          >
            Info Harian
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('schedules')}
                className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${activeTab === 'schedules'
                    ? 'border-teal-600 text-teal-700'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
              >
                Jadwal Rutin
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('users')}
                className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${activeTab === 'users'
                    ? 'border-teal-600 text-teal-700'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
              >
                Kelola Guru/Pembina
              </button>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 pt-5">
        {/* Notifikasi Status */}
        {notice.text && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs font-medium ${notice.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
          >
            {notice.text}
          </div>
        )}

        {/* Kotak Cepat Bagikan ke WhatsApp setelah simpan pengumuman */}
        {lastSavedInfo && activeTab === 'info' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-emerald-900">
                Siap dibagikan ke Grup WhatsApp:
              </p>
              <p className="truncate text-xs text-emerald-800">{lastSavedInfo.title}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleShareWhatsApp(lastSavedInfo)}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
              >
                Kirim ke WA
              </button>
              <button
                type="button"
                onClick={() => handleCopyWhatsApp(lastSavedInfo)}
                className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Salin Teks
              </button>
              <button
                type="button"
                onClick={() => setLastSavedInfo(null)}
                aria-label="Tutup banner bagikan"
                className="rounded-lg px-2 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* ==================== TAB 1: INFO HARIAN ==================== */}
        {activeTab === 'info' && (
          <>
            <form
              onSubmit={handleSaveInfo}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  {infoForm.id ? 'Edit Pengumuman' : 'Buat Pengumuman / Perubahan Jadwal Baru'}
                </h2>
                {infoForm.id && (
                  <button
                    type="button"
                    onClick={() => setInfoForm(INITIAL_INFO_FORM(selectedDateStr))}
                    className="text-xs font-semibold text-slate-500 underline hover:text-slate-700"
                  >
                    Batal Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tanggal Berlaku
                  </label>
                  <input
                    type="date"
                    required
                    value={infoForm.target_date}
                    onChange={(e) => setInfoForm({ ...infoForm, target_date: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kategori
                  </label>
                  <select
                    value={infoForm.category}
                    onChange={(e) => setInfoForm({ ...infoForm, category: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  >
                    <option value="jadwal">Jadwal</option>
                    <option value="kegiatan">Kegiatan</option>
                    <option value="pramuka">Pramuka</option>
                    <option value="ekskul">Ekskul</option>
                    <option value="umum">Umum</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Judul Pengumuman
                </label>
                <input
                  type="text"
                  required
                  placeholder="Misal: Pembelajaran Daring (Sekolah Dipakai Kegiatan Lomba)"
                  value={infoForm.title}
                  onChange={(e) => setInfoForm({ ...infoForm, title: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Isi Informasi Lengkap
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder="Tulis detail perlengkapan, lokasi, jadwal penjemputan, atau arahan tugas via WA..."
                  value={infoForm.content}
                  onChange={(e) => setInfoForm({ ...infoForm, content: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>

              {/* Opsi Mode Kehadiran & Jam Khusus */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Status Kehadiran &amp; Jam Sekolah pada Tanggal Ini
                  </label>
                  <select
                    value={infoForm.schedule_mode}
                    onChange={(e) => setInfoForm({ ...infoForm, schedule_mode: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  >
                    <option value="normal">Normal (Ikuti Jadwal Rutin Sekolah)</option>
                    <option value="custom">Ubah Jam Masuk / Jam Pulang Khusus</option>
                    <option value="daring">
                      Pembelajaran Daring / Belajar dari Rumah (Tugas via WA)
                    </option>
                    <option value="holiday">Hari Libur / Tidak Ada KBM</option>
                  </select>
                </div>

                {infoForm.schedule_mode === 'daring' && (
                  <p className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800">
                    Jam berangkat dan jam pulang tatap muka akan otomatis dikosongkan dan diganti
                    kartu informasi <strong>Pembelajaran Daring (Di Rumah)</strong>.
                  </p>
                )}

                {infoForm.schedule_mode === 'custom' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Ubah Jam Masuk
                      </label>
                      <input
                        type="time"
                        value={infoForm.override_jam_masuk}
                        onChange={(e) =>
                          setInfoForm({ ...infoForm, override_jam_masuk: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Ubah Jam Pulang
                      </label>
                      <input
                        type="time"
                        value={infoForm.override_jam_pulang}
                        onChange={(e) =>
                          setInfoForm({ ...infoForm, override_jam_pulang: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={infoForm.is_pinned}
                    onChange={(e) => setInfoForm({ ...infoForm, is_pinned: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-teal-600"
                  />
                  Sematkan di paling atas (Penting)
                </label>
              </div>

              <button
                type="submit"
                disabled={savingInfo}
                className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-60"
              >
                {savingInfo
                  ? 'Menyimpan...'
                  : infoForm.id
                    ? 'Simpan Perubahan'
                    : 'Terbitkan Informasi'}
              </button>
            </form>

            {/* Daftar Pengumuman Tersimpan */}
            <section className="space-y-3">
              <h3 className="text-sm font-bold text-slate-800">
                Daftar Pengumuman Terbaru ({recentInfos.length})
              </h3>

              {recentInfos.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                  Belum ada pengumuman yang dibuat.
                </div>
              ) : (
                recentInfos.map((item) => {
                  const canModify =
                    isAdmin ||
                    item.author_email.toLowerCase() === staffProfile.email.toLowerCase();

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {item.target_date}
                          </span>
                          <span className="ml-1.5 rounded bg-teal-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-teal-800">
                            {item.category}
                          </span>
                          {item.is_daring && (
                            <span className="ml-1.5 rounded bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                              DARING
                            </span>
                          )}
                          {item.is_holiday && (
                            <span className="ml-1.5 rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                              LIBUR
                            </span>
                          )}
                          <h4 className="mt-1.5 text-sm font-bold text-slate-900">{item.title}</h4>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleShareWhatsApp(item)}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            Bagikan WA
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyWhatsApp(item)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                          >
                            Salin
                          </button>
                          {canModify && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleEditInfo(item)}
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteInfo(item.id, item.title)}
                                className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                              >
                                Hapus
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs text-slate-600">{item.content}</p>
                      <p className="mt-2 text-[11px] text-slate-400">
                        Oleh: {item.author_name} ({item.author_bidang})
                      </p>
                    </div>
                  );
                })
              )}
            </section>
          </>
        )}

        {/* ==================== TAB 2: JADWAL RUTIN (ADMIN) ==================== */}
        {activeTab === 'schedules' && isAdmin && (
          <section className="space-y-3">
            <p className="text-xs text-slate-600">
              Jadwal ini otomatis tampil setiap hari jika tidak ada perubahan jam khusus di Info
              Harian.
            </p>
            {schedules.map((row) => (
              <div
                key={row.day_of_week}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">{row.day_name}</h3>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={row.is_school_day}
                      onChange={(e) =>
                        handleScheduleFieldChange(row.day_of_week, 'is_school_day', e.target.checked)
                      }
                      className="h-4 w-4 rounded border-slate-300 text-teal-600"
                    />
                    Hari Masuk Sekolah
                  </label>
                </div>

                {row.is_school_day && (
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Jam Masuk
                      </label>
                      <input
                        type="time"
                        value={row.jam_masuk ? row.jam_masuk.slice(0, 5) : ''}
                        onChange={(e) =>
                          handleScheduleFieldChange(row.day_of_week, 'jam_masuk', e.target.value)
                        }
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Jam Pulang
                      </label>
                      <input
                        type="time"
                        value={row.jam_pulang ? row.jam_pulang.slice(0, 5) : ''}
                        onChange={(e) =>
                          handleScheduleFieldChange(row.day_of_week, 'jam_pulang', e.target.value)
                        }
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                )}

                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    placeholder="Keterangan singkat (misal: Upacara & KBM Normal)"
                    value={row.keterangan || ''}
                    onChange={(e) =>
                      handleScheduleFieldChange(row.day_of_week, 'keterangan', e.target.value)
                    }
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={savingScheduleId === row.day_of_week}
                    onClick={() => handleSaveSchedule(row)}
                    className="rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                  >
                    {savingScheduleId === row.day_of_week ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* ==================== TAB 3: KELOLA GURU/PEMBINA (ADMIN) ==================== */}
        {activeTab === 'users' && isAdmin && (
          <>
            <form
              onSubmit={handleAddStaff}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h2 className="text-sm font-bold text-slate-900">
                Tambah Email Guru / Pembina (Whitelist OAuth)
              </h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="email"
                  required
                  placeholder="Email Google (misal: pembina@gmail.com)"
                  value={newStaff.email}
                  onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Nama Lengkap & Gelar"
                  value={newStaff.nama}
                  onChange={(e) => setNewStaff({ ...newStaff, nama: e.target.value })}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={newStaff.role}
                  onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="guru">Guru</option>
                  <option value="pembina">Pembina Ekskul/Pramuka</option>
                  <option value="admin">Admin Sekolah</option>
                </select>
                <input
                  type="text"
                  placeholder="Bidang (misal: Pramuka, Kesiswaan)"
                  value={newStaff.bidang}
                  onChange={(e) => setNewStaff({ ...newStaff, bidang: e.target.value })}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={savingStaff}
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {savingStaff ? 'Menambahkan...' : '+ Tambah ke Daftar Pengelola'}
              </button>
            </form>

            <section className="space-y-2.5">
              {staffList.map((staff) => (
                <div
                  key={staff.email}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{staff.nama}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                        {staff.role}
                      </span>
                      {!staff.is_active && (
                        <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                          Nonaktif
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {staff.email} • {staff.bidang}
                    </p>
                  </div>

                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleStaffActive(staff)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {staff.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStaff(staff)}
                      className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}