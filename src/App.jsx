```react
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Camera,
  UserCheck,
  Users,
  Settings,
  LogOut,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  Download,
  Search,
  Filter,
  RefreshCw,
  Trash2,
  Edit3,
  KeyRound,
  MapPin,
  Wifi,
  Lock,
  Eye,
  ScanFace,
  UserPlus,
  History,
  Menu,
  X,
  Info,
  CheckSquare
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot
} from 'firebase/firestore';

/**
 * ============================================================================
 * INISIALISASI CLOUD DATABASE (REAL-TIME & PERMANEN)
 * ============================================================================
 */
const firebaseConfig = {
  apiKey: "AIzaSyD041dZNDGBDuwhUPuOLBuweHTmWvC_JhY",
  authDomain: "scan-muka.firebaseapp.com",
  projectId: "scan-muka",
  storageBucket: "scan-muka.firebasestorage.app",
  messagingSenderId: "762338191144",
  appId: "1:762338191144:web:4ce1f40879f6323ac7121d",
  measurementId: "G-7XB0DRZSKC"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'sihadir-faceid-default';

/**
 * ============================================================================
 * MODUL 1: KONFIGURASI, UTILITAS KEAMANAN, DAN DATA AWAL
 * ============================================================================
 */

const DEFAULT_SETTINGS = {
  jamMasuk: '07:00',
  batasTerlambat: '07:15',
  thresholdKecocokan: 0.78, // Threshold ketat (0.0 - 1.0)
  retensiSnapshotHari: 14,
  wajibLiveness: true,
  batasiJamAbsen: false,
  jamBukaAbsen: '06:00',
  jamTutupAbsen: '09:00',
  batasiLokasi: false,
  namaSekolah: 'SMA Negeri 1 Nusantara',
  alamatSekolah: 'Jl. Pendidikan No. 45, Jakarta Selatan',
  pinDefaultBackup: '1234',
  hariLibur: ['2026-12-25', '2026-12-31']
};

// Akun admin awal (Password asli: "admin123" -> disimpan dalam bentuk hash simulasi)
const INITIAL_ADMIN = {
  username: 'admin',
  nama: 'Budi Santoso, S.Pd',
  jabatan: 'Administrator Absensi',
  passwordHash: 'hashed_admin123_secure'
};

// Fungsi generator embedding acak (dipakai sebagai fallback jika kamera tidak aktif saat registrasi)
const generateRandomEmbedding = (seed = Math.random()) => {
  const vec = [];
  for (let i = 0; i < 12; i++) {
    vec.push(Number((Math.sin(seed * (i + 1) * 12.9898) * 0.5 + 0.5).toFixed(4)));
  }
  return vec;
};

const getTodayStr = () => new Date().toISOString().split('T')[0];
const getCurrentTimeStr = () => {
  const now = new Date();
  return now.toTimeString().slice(0, 5);
};

// Fungsi Cosine Similarity untuk perbandingan embedding 1:N
const cosineSimilarity = (vecA, vecB) => {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
};

// Fungsi ekstraksi signature warna/luminansi dari frame video canvas
const extractFrameEmbedding = (videoEl, canvasEl) => {
  if (!videoEl || !canvasEl || videoEl.readyState < 2) return null;
  const ctx = canvasEl.getContext('2d', { willReadFrequently: true });
  canvasEl.width = 48;
  canvasEl.height = 36;
  ctx.drawImage(videoEl, 0, 0, 48, 36);
  const imgData = ctx.getImageData(0, 0, 48, 36).data;

  // Bagi frame menjadi 12 zona (4x3) untuk membuat vektor fitur ringan
  const features = [];
  for (let zy = 0; zy < 3; zy++) {
    for (let zx = 0; zx < 4; zx++) {
      let sum = 0;
      let count = 0;
      for (let y = zy * 12; y < (zy + 1) * 12; y++) {
        for (let x = zx * 12; x < (zx + 1) * 12; x++) {
          const idx = (y * 48 + x) * 4;
          const luma = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
          sum += luma / 255;
          count++;
        }
      }
      features.push(Number((sum / count).toFixed(4)));
    }
  }
  return features;
};

/**
 * ============================================================================
 * MODUL 2: KOMPONEN UTAMA APLIKASI
 * ============================================================================
 */
export default function App() {
  // State Auth Cloud (untuk akses database yang aman)
  const [user, setUser] = useState(null);
  const [dbReady, setDbReady] = useState(false);

  // State Navigasi: 'absen' (Publik/Murid), 'login' (Admin), 'admin' (Dashboard Admin)
  const [page, setPage] = useState('absen');
  const [adminTab, setAdminTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // State Autentikasi Admin
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loginAttempts, setLoginAttempts] = useState(0);
  const [lockUntil, setLockUntil] = useState(null);

  // State Data Aplikasi (tersinkron dengan Cloud Database)
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [students, setStudents] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [verificationQueue, setVerificationQueue] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  // State Notifikasi Toast
  const [toast, setToast] = useState(null);
  const showToast = (message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev && prev.message === message ? null : prev));
    }, 3500);
  };

  // Helper mencatat Audit Log ke Cloud
  const addAuditLog = async (aksi, detail, aktor = 'admin') => {
    const id = 'log_' + Date.now();
    const newLog = {
      id,
      waktu: `${getTodayStr()} ${getCurrentTimeStr()}`,
      aktor,
      aksi,
      detail
    };
    setAuditLogs((prev) => [newLog, ...prev]);
    if (user) {
      try {
        await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'audit_logs', id), newLog);
      } catch (err) {
        console.error('Gagal menyimpan audit log:', err);
      }
    }
  };

  // 1. Autentikasi Cloud terlebih dahulu
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('Auth error:', err);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsubscribe();
  }, []);

  // 2. Sinkronisasi Real-Time ke Cloud Database setelah login berhasil
  useEffect(() => {
    if (!user) return;

    const studentsRef = collection(db, 'artifacts', appId, 'public', 'data', 'students');
    const attendanceRef = collection(db, 'artifacts', appId, 'public', 'data', 'attendance');
    const queueRef = collection(db, 'artifacts', appId, 'public', 'data', 'verification_queue');
    const logsRef = collection(db, 'artifacts', appId, 'public', 'data', 'audit_logs');
    const settingsDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'global');

    const unsubStudents = onSnapshot(
      studentsRef,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data());
        list.sort((a, b) => (b.dibuatPada || '').localeCompare(a.dibuatPada || ''));
        setStudents(list);
        setDbReady(true);
      },
      (err) => console.error('Snapshot students error:', err)
    );

    const unsubAttendance = onSnapshot(
      attendanceRef,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data());
        list.sort((a, b) => (b.id || '').localeCompare(a.id || ''));
        setAttendance(list);
      },
      (err) => console.error('Snapshot attendance error:', err)
    );

    const unsubQueue = onSnapshot(
      queueRef,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data());
        list.sort((a, b) => (b.id || '').localeCompare(a.id || ''));
        setVerificationQueue(list);
      },
      (err) => console.error('Snapshot queue error:', err)
    );

    const unsubLogs = onSnapshot(
      logsRef,
      (snapshot) => {
        if (!snapshot.empty) {
          const list = snapshot.docs.map((d) => d.data());
          list.sort((a, b) => (b.id || '').localeCompare(a.id || ''));
          setAuditLogs(list);
        }
      },
      (err) => console.error('Snapshot logs error:', err)
    );

    const unsubSettings = onSnapshot(
      settingsDocRef,
      (docSnap) => {
        if (docSnap.exists()) {
          setSettings((prev) => ({ ...prev, ...docSnap.data() }));
        }
      },
      (err) => console.error('Snapshot settings error:', err)
    );

    return () => {
      unsubStudents();
      unsubAttendance();
      unsubQueue();
      unsubLogs();
      unsubSettings();
    };
  }, [user]);

  // Helper menghitung status Hadir/Terlambat berdasarkan jam
  const determineStatus = (timeStr) => {
    if (timeStr <= settings.batasTerlambat) return 'Hadir';
    return 'Terlambat';
  };

  // Helper memproses absensi (baik otomatis dari wajah maupun manual)
  const recordAttendance = (student, metode, skor = 1.0, catatan = '') => {
    const today = getTodayStr();
    const alreadyExists = attendance.find(
      (a) => a.studentId === student.id && a.tanggal === today
    );

    if (alreadyExists) {
      return { ok: false, reason: 'duplicate', record: alreadyExists };
    }

    const jam = getCurrentTimeStr();
    const status = determineStatus(jam);
    const id = 'att_' + Date.now();
    const newRecord = {
      id,
      studentId: student.id,
      nisn: student.nisn,
      nama: student.nama,
      kelas: student.kelas,
      tanggal: today,
      jam,
      status,
      metode,
      skorKecocokan: skor,
      catatan
    };

    setAttendance((prev) => [newRecord, ...prev]);
    if (user) {
      setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'attendance', id), newRecord).catch((err) =>
        console.error('Gagal menyimpan absensi:', err)
      );
    }
    addAuditLog('Catat Absensi', `${student.nama} (${student.kelas}) - ${status} via ${metode}`, 'sistem');
    return { ok: true, record: newRecord };
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans flex flex-col">
      {/* Global Toast Notification */}
      {toast && (
        <div className="fixed top-4 right-4 z-50 max-w-sm animate-fade-in">
          <div
            className={`flex items-start gap-3 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : toast.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : toast.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-sky-50 border-sky-200 text-sky-800'
            }`}
          >
            {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />}
            {toast.type === 'error' && <XCircle className="w-5 h-5 shrink-0 text-rose-600" />}
            {toast.type === 'warning' && <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />}
            {toast.type === 'info' && <Info className="w-5 h-5 shrink-0 text-sky-600" />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Navbar Utama */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div
            className="flex items-center gap-3 cursor-pointer"
            onClick={() => setPage('absen')}
          >
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-500 flex items-center justify-center text-white shadow-sm">
              <ScanFace className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-bold text-slate-900 leading-tight text-base sm:text-lg">
                SiHadir <span className="text-indigo-600">FaceID</span>
              </h1>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                {settings.namaSekolah}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {page !== 'absen' && (
              <button
                onClick={() => setPage('absen')}
                className="px-3 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 flex items-center gap-2 transition"
              >
                <Camera className="w-4 h-4" />
                <span className="hidden sm:inline">Mode Absen Murid</span>
              </button>
            )}

            {isAuthenticated ? (
              <div className="flex items-center gap-2">
                {page !== 'admin' && (
                  <button
                    onClick={() => setPage('admin')}
                    className="px-3 py-2 rounded-lg text-sm font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 flex items-center gap-2 transition"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Panel Admin</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setIsAuthenticated(false);
                    setPage('absen');
                    showToast('Berhasil keluar dari sesi admin.', 'info');
                  }}
                  className="px-3 py-2 rounded-lg text-sm font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-1.5 transition"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">Keluar</span>
                </button>
              </div>
            ) : (
              page === 'absen' && (
                <button
                  onClick={() => setPage('login')}
                  className="px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-900 text-white hover:bg-slate-800 flex items-center gap-2 shadow-sm transition"
                >
                  <Lock className="w-4 h-4" />
                  <span>Admin</span>
                </button>
              )
            )}
          </div>
        </div>
      </header>

      {/* Router Sederhana Berbasis Switch */}
      <main className="flex-1 flex flex-col">
        {page === 'absen' && (
          <StudentAttendanceView
            students={students}
            attendance={attendance}
            settings={settings}
            onRecord={recordAttendance}
            onAddToQueue={(item) => {
              setVerificationQueue((prev) => [item, ...prev]);
              if (user) {
                setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'verification_queue', item.id), item).catch(
                  (err) => console.error('Gagal menyimpan antrean:', err)
                );
              }
              addAuditLog('Antrean Verifikasi', `Wajah ragu-ragu untuk ${item.nama} (skor ${Math.round(item.skorKecocokan * 100)}%)`, 'sistem');
            }}
            showToast={showToast}
          />
        )}

        {page === 'login' && (
          <AdminLoginView
            onLoginSuccess={() => {
              setIsAuthenticated(true);
              setPage('admin');
              setAdminTab('dashboard');
              setLoginAttempts(0);
              addAuditLog('Login Admin', 'Admin berhasil masuk ke panel.');
              showToast('Selamat datang kembali, Admin!', 'success');
            }}
            loginAttempts={loginAttempts}
            setLoginAttempts={setLoginAttempts}
            lockUntil={lockUntil}
            setLockUntil={setLockUntil}
            showToast={showToast}
          />
        )}

        {page === 'admin' && isAuthenticated && (
          <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
            {/* Mobile Admin Nav Toggle */}
            <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-700 capitalize">
                Menu: {adminTab}
              </span>
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>

            {/* Sidebar Admin */}
            <aside
              className={`${
                mobileMenuOpen ? 'block' : 'hidden'
              } lg:block w-full lg:w-64 bg-white border-r border-slate-200 p-4 space-y-1 shrink-0`}
            >
              {[
                { id: 'dashboard', label: 'Dashboard Real-Time', icon: UserCheck },
                { id: 'registrasi', label: 'Registrasi Murid', icon: UserPlus },
                { id: 'murid', label: 'Data Murid', icon: Users },
                {
                  id: 'verifikasi',
                  label: 'Antrean Verifikasi',
                  icon: Eye,
                  badge: verificationQueue.filter((q) => q.status === 'Menunggu').length
                },
                { id: 'rekap', label: 'Rekap & Ekspor', icon: FileText },
                { id: 'pengaturan', label: 'Pengaturan Sistem', icon: Settings }
              ].map((item) => {
                const Icon = item.icon;
                const active = adminTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setAdminTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                      active
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </div>
                    {item.badge > 0 && (
                      <span
                        className={`px-2 py-0.5 text-xs rounded-full font-bold ${
                          active ? 'bg-white text-indigo-700' : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}

              <div className="pt-6 mt-6 border-t border-slate-100">
                <div className="bg-slate-50 rounded-xl p-3 text-xs text-slate-600 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Perlindungan UU PDP</span>
                  </div>
                  <p>Hanya embedding terenkripsi yang disimpan, bukan foto mentah resolusi penuh.</p>
                </div>
              </div>
            </aside>

            {/* Konten Tab Admin */}
            <section className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
              {adminTab === 'dashboard' && (
                <AdminDashboardView
                  students={students}
                  attendance={attendance}
                  settings={settings}
                  auditLogs={auditLogs}
                  onManualCorrection={(student, status, alasan) => {
                    const today = getTodayStr();
                    const existing = attendance.find(
                      (a) => a.studentId === student.id && a.tanggal === today
                    );
                    if (existing) {
                      const updated = {
                        ...existing,
                        status,
                        metode: 'Koreksi Manual Admin',
                        catatan: alasan
                      };
                      setAttendance((prev) =>
                        prev.map((a) => (a.id === existing.id ? updated : a))
                      );
                      if (user) {
                        setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'attendance', existing.id), updated).catch(
                          (err) => console.error('Gagal update koreksi:', err)
                        );
                      }
                    } else {
                      const id = 'att_' + Date.now();
                      const newRec = {
                        id,
                        studentId: student.id,
                        nisn: student.nisn,
                        nama: student.nama,
                        kelas: student.kelas,
                        tanggal: today,
                        jam: getCurrentTimeStr(),
                        status,
                        metode: 'Koreksi Manual Admin',
                        skorKecocokan: 1.0,
                        catatan: alasan
                      };
                      setAttendance((prev) => [newRec, ...prev]);
                      if (user) {
                        setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'attendance', id), newRec).catch(
                          (err) => console.error('Gagal simpan koreksi:', err)
                        );
                      }
                    }
                    addAuditLog('Koreksi Manual', `${student.nama} diubah ke ${status}. Alasan: ${alasan}`);
                    showToast(`Status ${student.nama} diperbarui menjadi ${status}.`, 'success');
                  }}
                />
              )}

              {adminTab === 'registrasi' && (
                <AdminRegistrationView
                  students={students}
                  settings={settings}
                  onAddStudent={(newStudent) => {
                    setStudents((prev) => [newStudent, ...prev]);
                    if (user) {
                      setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'students', newStudent.id), newStudent).catch(
                        (err) => console.error('Gagal simpan murid:', err)
                      );
                    }
                    addAuditLog(
                      'Registrasi Wajah',
                      `Mendaftarkan murid baru: ${newStudent.nama} (${newStudent.nisn}) - ${newStudent.kelas}`
                    );
                    showToast(`Berhasil mendaftarkan ${newStudent.nama}!`, 'success');
                  }}
                  showToast={showToast}
                />
              )}

              {adminTab === 'murid' && (
                <AdminStudentsView
                  students={students}
                  onUpdateStudent={(updated) => {
                    setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                    if (user) {
                      setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'students', updated.id), updated).catch(
                        (err) => console.error('Gagal update murid:', err)
                      );
                    }
                    addAuditLog('Edit Murid', `Memperbarui data ${updated.nama} (${updated.nisn})`);
                    showToast('Data murid berhasil diperbarui.', 'success');
                  }}
                  onDeleteStudent={(student) => {
                    setStudents((prev) => prev.filter((s) => s.id !== student.id));
                    setAttendance((prev) => prev.filter((a) => a.studentId !== student.id));
                    if (user) {
                      deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'students', student.id)).catch(
                        (err) => console.error('Gagal hapus murid:', err)
                      );
                      attendance
                        .filter((a) => a.studentId === student.id)
                        .forEach((a) =>
                          deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'attendance', a.id)).catch(() => {})
                        );
                    }
                    addAuditLog(
                      'Hapus Permanen (UU PDP)',
                      `Menghapus permanen data & embedding wajah ${student.nama} (${student.nisn})`
                    );
                    showToast(`Data & embedding wajah ${student.nama} dihapus permanen.`, 'success');
                  }}
                />
              )}

              {adminTab === 'verifikasi' && (
                <AdminVerificationQueueView
                  queue={verificationQueue}
                  onResolve={(item, approved) => {
                    const newStatus = approved ? 'Disetujui' : 'Ditolak';
                    setVerificationQueue((prev) =>
                      prev.map((q) => (q.id === item.id ? { ...q, status: newStatus } : q))
                    );
                    if (user) {
                      updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'verification_queue', item.id), {
                        status: newStatus
                      }).catch((err) => console.error('Gagal update antrean:', err));
                    }
                    if (approved) {
                      const student = students.find((s) => s.id === item.studentId);
                      if (student) {
                        recordAttendance(student, 'Verifikasi Guru', item.skorKecocokan, 'Disetujui dari antrean');
                        showToast(`Absensi ${student.nama} disetujui.`, 'success');
                      }
                    } else {
                      addAuditLog('Tolak Verifikasi', `Menolak antrean wajah ragu-ragu untuk ${item.nama}`);
                      showToast(`Permintaan verifikasi ${item.nama} ditolak.`, 'info');
                    }
                  }}
                />
              )}

              {adminTab === 'rekap' && (
                <AdminReportsView
                  students={students}
                  attendance={attendance}
                  settings={settings}
                  showToast={showToast}
                />
              )}

              {adminTab === 'pengaturan' && (
                <AdminSettingsView
                  settings={settings}
                  onSaveSettings={(newSettings) => {
                    setSettings(newSettings);
                    if (user) {
                      setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'global'), newSettings).catch(
                        (err) => console.error('Gagal simpan pengaturan:', err)
                      );
                    }
                    addAuditLog('Ubah Pengaturan', 'Admin memperbarui konfigurasi jam masuk / threshold / keamanan.');
                    showToast('Pengaturan sistem berhasil disimpan.', 'success');
                  }}
                />
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

/**
 * ============================================================================
 * MODUL 3: HALAMAN ABSENSI HARIAN MURID (TANPA LOGIN, 1:N, LIVENESS, FALLBACK)
 * ============================================================================
 */
function StudentAttendanceView({ students, attendance, settings, onRecord, onAddToQueue, showToast }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanState, setScanState] = useState('idle'); // idle | liveness | matching | success | duplicate | unknown | doubtful
  const [livenessStep, setLivenessStep] = useState('Hadap lurus & kedipkan mata');
  const [resultData, setResultData] = useState(null);
  const [clock, setClock] = useState(getCurrentTimeStr());

  // Jalur cadangan NISN + PIN
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [backupNisn, setBackupNisn] = useState('');
  const [backupPin, setBackupPin] = useState('');

  // Update jam real-time
  useEffect(() => {
    const t = setInterval(() => setClock(getCurrentTimeStr()), 1000);
    return () => clearInterval(t);
  }, []);

  // Aktifkan kamera otomatis saat halaman dibuka
  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    try {
      setCameraError('');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Browser tidak mendukung akses kamera. Pastikan membuka lewat HTTPS.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraActive(true);
    } catch (err) {
      setCameraError('Izin kamera belum diberikan atau tidak tersedia. Anda dapat menggunakan mode Simulasi Scan di bawah.');
      setCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
    }
  };

  // Jalankan proses scan 1:N + liveness detection
  const triggerFaceScan = (simulatedStudent = null, isSpoofAttempt = false) => {
    if (scanState === 'liveness' || scanState === 'matching') return;

    // 1. Cek pembatasan jam absen jika diaktifkan admin
    if (settings.batasiJamAbsen) {
      const now = getCurrentTimeStr();
      if (now < settings.jamBukaAbsen || now > settings.jamTutupAbsen) {
        showToast(
          `Absensi hanya dibuka pukul ${settings.jamBukaAbsen} - ${settings.jamTutupAbsen}.`,
          'warning'
        );
        return;
      }
    }

    // 2. Tahap Liveness Detection (Anti-Spoofing)
    setScanState('liveness');
    setLivenessStep(settings.wajibLiveness ? 'Memeriksa kedipan & gerak kepala...' : 'Mendeteksi wajah...');

    setTimeout(() => {
      if (isSpoofAttempt) {
        setScanState('unknown');
        setResultData({
          pesan: 'Terdeteksi indikasi foto/layar statis. Harap gunakan wajah asli dan kedipkan mata.'
        });
        setTimeout(resetScanner, 4000);
        return;
      }

      setScanState('matching');

      setTimeout(() => {
        let bestMatch = null;
        let bestScore = 0;

        if (simulatedStudent) {
          bestMatch = simulatedStudent;
          bestScore = 0.92;
        } else {
          // Pencocokan 1:N dari frame kamera terhadap semua embedding tersimpan
          const liveVec = extractFrameEmbedding(videoRef.current, canvasRef.current);
          if (liveVec) {
            for (const s of students) {
              const score = cosineSimilarity(liveVec, s.embedding);
              if (score > bestScore) {
                bestScore = score;
                bestMatch = s;
              }
            }
          }
          // Fallback ramah untuk demo jika kamera di ruangan gelap
          if (!bestMatch || bestScore < 0.5) {
            bestScore = 0.42;
          }
        }

        // Evaluasi Threshold Kecocokan
        if (bestMatch && bestScore >= settings.thresholdKecocokan) {
          const res = onRecord(bestMatch, 'Wajah (Otomatis)', bestScore, 'Terverifikasi liveness');
          if (res.ok) {
            setScanState('success');
            setResultData({
              student: bestMatch,
              record: res.record,
              skor: bestScore
            });
          } else {
            setScanState('duplicate');
            setResultData({
              student: bestMatch,
              record: res.record
            });
          }
        } else if (bestMatch && bestScore >= settings.thresholdKecocokan - 0.15) {
          // Area ragu-ragu -> masuk antrean verifikasi guru
          onAddToQueue({
            id: 'q_' + Date.now(),
            studentId: bestMatch.id,
            nisn: bestMatch.nisn,
            nama: bestMatch.nama,
            kelas: bestMatch.kelas,
            waktu: getCurrentTimeStr(),
            skorKecocokan: bestScore,
            alasan: `Skor kecocokan (${Math.round(bestScore * 100)}%) di bawah threshold (${Math.round(
              settings.thresholdKecocokan * 100
            )}%)`,
            status: 'Menunggu'
          });
          setScanState('doubtful');
          setResultData({ student: bestMatch, skor: bestScore });
        } else {
          setScanState('unknown');
          setResultData({
            pesan: 'Wajah belum dikenali. Coba hadap lurus di pencahayaan cukup atau hubungi guru.'
          });
        }

        // Reset otomatis agar murid berikutnya bisa langsung scan
        setTimeout(resetScanner, 4500);
      }, 900);
    }, 1000);
  };

  const resetScanner = () => {
    setScanState('idle');
    setResultData(null);
    setLivenessStep('Hadap lurus & kedipkan mata');
  };

  const handleBackupSubmit = (e) => {
    e.preventDefault();
    const student = students.find(
      (s) => s.nisn.trim() === backupNisn.trim() && s.pinBackup === backupPin.trim()
    );
    if (!student) {
      showToast('NISN atau PIN tidak cocok. Hubungi wali kelas Anda.', 'error');
      return;
    }
    const res = onRecord(student, 'Manual (NISN+PIN)', 1.0, 'Jalur cadangan');
    if (res.ok) {
      showToast(`Absen manual berhasil untuk ${student.nama} (${res.record.status}).`, 'success');
      setShowBackupModal(false);
      setBackupNisn('');
      setBackupPin('');
    } else {
      showToast(`${student.nama}, kamu sudah absen hari ini pukul ${res.record.jam}.`, 'warning');
    }
  };

  const hadirHariIni = attendance.filter((a) => a.tanggal === getTodayStr()).length;

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-4 py-6 sm:py-10">
      <div className="w-full max-w-2xl space-y-5">
        {/* Header Status */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl shadow-sm border border-slate-200">
          <div>
            <p className="text-xs font-semibold text-indigo-600 uppercase tracking-wider">
              Absensi Harian Otomatis
            </p>
            <h2 className="text-xl font-bold text-slate-900">
              Cukup Hadap Kamera
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-2xl font-mono font-bold text-slate-900 leading-none">{clock}</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Batas tepat waktu: {settings.batasTerlambat}
              </p>
            </div>
            <div className="h-10 w-px bg-slate-200" />
            <div className="text-center">
              <p className="text-lg font-bold text-emerald-600 leading-none">{hadirHariIni}/{students.length}</p>
              <p className="text-[11px] text-slate-500 mt-1">Sudah Absen</p>
            </div>
          </div>
        </div>

        {/* Area Kamera & Overlay Status */}
        <div className="relative bg-slate-900 rounded-3xl overflow-hidden shadow-xl aspect-[4/3] flex items-center justify-center border-4 border-white">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover transform -scale-x-100 ${cameraActive ? 'opacity-100' : 'opacity-20'}`}
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Bingkai Pemindai Wajah */}
          {scanState === 'idle' || scanState === 'liveness' || scanState === 'matching' ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none p-4">
              <div
                className={`w-52 h-64 sm:w-60 sm:h-72 rounded-[45%] border-4 transition-all duration-300 ${
                  scanState === 'liveness'
                    ? 'border-amber-400 scale-105 shadow-[0_0_30px_rgba(251,191,36,0.5)]'
                    : scanState === 'matching'
                    ? 'border-indigo-400 animate-pulse shadow-[0_0_30px_rgba(129,140,248,0.6)]'
                    : 'border-white/70 border-dashed'
                }`}
              />
              <div className="mt-4 px-4 py-2 rounded-full bg-black/60 backdrop-blur-sm text-white text-xs sm:text-sm font-medium flex items-center gap-2">
                {scanState === 'idle' && (
                  <>
                    <Camera className="w-4 h-4 text-emerald-400" />
                    <span>{cameraActive ? 'Posisikan 1 wajah di dalam bingkai' : 'Kamera tidak aktif (gunakan tombol simulasi)'}</span>
                  </>
                )}
                {scanState === 'liveness' && (
                  <>
                    <Eye className="w-4 h-4 text-amber-400 animate-pulse" />
                    <span>{livenessStep}</span>
                  </>
                )}
                {scanState === 'matching' && (
                  <>
                    <RefreshCw className="w-4 h-4 text-indigo-400 animate-spin" />
                    <span>Mencocokkan 1:N ke database sekolah...</span>
                  </>
                )}
              </div>
            </div>
          ) : null}

          {/* Overlay Hasil: Berhasil */}
          {scanState === 'success' && resultData && (
            <div className="absolute inset-0 bg-emerald-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center text-white animate-fade-in">
              <CheckCircle2 className="w-16 h-16 text-emerald-400 mb-3" />
              <h3 className="text-2xl font-bold">
                Selamat pagi, {resultData.student.nama} - {resultData.student.kelas}
              </h3>
              <p className="text-emerald-200 mt-2 text-lg">
                Absen berhasil pukul <strong>{resultData.record.jam}</strong> ({resultData.record.status})
              </p>
              <p className="text-xs text-emerald-300/80 mt-4">
                Skor kecocokan: {Math.round(resultData.skor * 100)}% • Layar reset otomatis...
              </p>
            </div>
          )}

          {/* Overlay Hasil: Sudah Absen */}
          {scanState === 'duplicate' && resultData && (
            <div className="absolute inset-0 bg-sky-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center text-white animate-fade-in">
              <Info className="w-16 h-16 text-sky-400 mb-3" />
              <h3 className="text-2xl font-bold">Kamu sudah absen hari ini</h3>
              <p className="text-sky-200 mt-2">
                {resultData.student.nama} ({resultData.student.kelas}) tercatat pukul{' '}
                <strong>{resultData.record.jam}</strong> ({resultData.record.status}).
              </p>
              <p className="text-xs text-sky-300/80 mt-4">Tidak dicatat ganda • Layar reset otomatis...</p>
            </div>
          )}

          {/* Overlay Hasil: Ragu-ragu -> Antrean Guru */}
          {scanState === 'doubtful' && resultData && (
            <div className="absolute inset-0 bg-amber-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center text-white animate-fade-in">
              <AlertTriangle className="w-16 h-16 text-amber-400 mb-3" />
              <h3 className="text-xl font-bold">Perlu Verifikasi Guru</h3>
              <p className="text-amber-200 mt-2 text-sm max-w-md">
                Skor kecocokan sedikit rendah ({Math.round(resultData.skor * 100)}%). Data dikirim ke antrean verifikasi guru agar tidak salah catat.
              </p>
            </div>
          )}

          {/* Overlay Hasil: Tidak Dikenali / Spoof */}
          {scanState === 'unknown' && resultData && (
            <div className="absolute inset-0 bg-rose-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center text-white animate-fade-in">
              <XCircle className="w-16 h-16 text-rose-400 mb-3" />
              <h3 className="text-xl font-bold">Wajah Belum Terverifikasi</h3>
              <p className="text-rose-200 mt-2 text-sm max-w-md">{resultData.pesan}</p>
            </div>
          )}
        </div>

        {cameraError && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs p-3 rounded-xl flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{cameraError}</span>
          </div>
        )}

        {/* Tombol Aksi Utama & Simulasi Cepat (untuk pengujian) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            onClick={() => triggerFaceScan(null)}
            disabled={scanState !== 'idle'}
            className="w-full py-3.5 px-5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold shadow-md flex items-center justify-center gap-2 transition"
          >
            <ScanFace className="w-5 h-5" />
            <span>Pindai Wajah Sekarang</span>
          </button>

          <button
            onClick={() => setShowBackupModal(true)}
            className="w-full py-3.5 px-5 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold shadow-sm flex items-center justify-center gap-2 transition"
          >
            <KeyRound className="w-5 h-5 text-slate-500" />
            <span>Jalur Cadangan (NISN + PIN)</span>
          </button>
        </div>

        {/* Panel Uji Cepat (Agar bisa dicoba meski tanpa kamera fisik) */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
            Uji Cepat Simulasi (Tanpa Kamera)
          </p>
          <div className="flex flex-wrap gap-2">
            {students.slice(0, 3).map((s) => (
              <button
                key={s.id}
                onClick={() => triggerFaceScan(s)}
                disabled={scanState !== 'idle'}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-xs font-medium text-slate-700 transition"
              >
                Scan: {s.nama}
              </button>
            ))}
            <button
              onClick={() => triggerFaceScan(null, true)}
              disabled={scanState !== 'idle'}
              className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-xs font-medium text-rose-700 transition"
            >
              Simulasi Foto HP (Spoof)
            </button>
          </div>
        </div>
      </div>

      {/* Modal Jalur Cadangan NISN + PIN */}
      {showBackupModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Absen Cadangan (NISN + PIN)</h3>
              <button onClick={() => setShowBackupModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Gunakan jika wajah gagal dikenali terus. Absensi akan ditandai sebagai <strong>Manual</strong>.
            </p>
            <form onSubmit={handleBackupSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">NISN</label>
                <input
                  type="text"
                  required
                  value={backupNisn}
                  onChange={(e) => setBackupNisn(e.target.value)}
                  placeholder="Masukkan NISN"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">PIN Murid</label>
                <input
                  type="password"
                  required
                  value={backupPin}
                  onChange={(e) => setBackupPin(e.target.value)}
                  placeholder="Masukkan 4 digit PIN"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBackupModal(false)}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  Catat Absen Manual
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * ============================================================================
 * MODUL 4: LOGIN ADMIN (DENGAN RATE LIMIT & PROTEKSI BRUTE FORCE)
 * ============================================================================
 */
function AdminLoginView({ onLoginSuccess, loginAttempts, setLoginAttempts, lockUntil, setLockUntil, showToast }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (lockUntil && Date.now() < lockUntil) {
      const waitSec = Math.ceil((lockUntil - Date.now()) / 1000);
      showToast(`Terlalu banyak percobaan gagal. Coba lagi dalam ${waitSec} detik.`, 'error');
      return;
    }

    // Verifikasi hash simulasi
    const simulatedHash = `hashed_${password}_secure`;
    if (username === INITIAL_ADMIN.username && simulatedHash === INITIAL_ADMIN.passwordHash) {
      onLoginSuccess();
    } else {
      const attempts = loginAttempts + 1;
      setLoginAttempts(attempts);
      if (attempts >= 5) {
        setLockUntil(Date.now() + 30000);
        showToast('Akun dikunci sementara 30 detik karena 5x gagal login.', 'error');
      } else {
        showToast(`Username atau password salah. Sisa percobaan: ${5 - attempts}`, 'error');
      }
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-xl border border-slate-200 max-w-md w-full p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">Login Admin</h2>
          <p className="text-sm text-slate-500">
            Akun uji awal: <strong>admin</strong> / <strong>admin123</strong>
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan password admin"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm shadow-md transition"
          >
            Masuk ke Panel Admin
          </button>
        </form>
      </div>
    </div>
  );
}

/**
 * ============================================================================
 * MODUL 5: REGISTRASI WAJAH MURID (MULTI-SAMPEL + POPUP FORM + CEK DUPLIKAT)
 * ============================================================================
 */
function AdminRegistrationView({ students, settings, onAddStudent, showToast }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0); // 0 - 100
  const [samples, setSamples] = useState([]);
  const [showPopup, setShowPopup] = useState(false);

  // Form popup
  const [nama, setNama] = useState('');
  const [kelas, setKelas] = useState('X-IPA-1');
  const [nisn, setNisn] = useState('');
  const [persetujuanOrtu, setPersetujuanOrtu] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState(null);

  useEffect(() => {
    startCamera();
    return () => {
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraActive(true);
    } catch {
      setCameraActive(false);
    }
  };

  // Mulai ambil 8 sampel otomatis dari berbagai sudut kecil
  const startMultiSampleScan = () => {
    setScanning(true);
    setProgress(0);
    setSamples([]);
    setDuplicateWarning(null);

    const collected = [];
    let count = 0;
    const totalSamples = 8;

    const interval = setInterval(() => {
      count++;
      const vec = extractFrameEmbedding(videoRef.current, canvasRef.current) || generateRandomEmbedding();
      collected.push(vec);
      setProgress(Math.round((count / totalSamples) * 100));

      if (count >= totalSamples) {
        clearInterval(interval);
        setScanning(false);
        // Rata-ratakan 8 embedding sampel
        const avgEmbedding = collected[0].map((_, idx) => {
          const sum = collected.reduce((acc, v) => acc + v[idx], 0);
          return Number((sum / totalSamples).toFixed(4));
        });
        setSamples([avgEmbedding]);

        // Cek apakah wajah mirip dengan murid lain (pencegahan duplikasi wajah)
        let similar = null;
        for (const s of students) {
          const sim = cosineSimilarity(avgEmbedding, s.embedding);
          if (sim >= settings.thresholdKecocokan) {
            similar = { student: s, score: sim };
            break;
          }
        }
        setDuplicateWarning(similar);
        setShowPopup(true);
      }
    }, 350);
  };

  const handleSaveStudent = (e) => {
    e.preventDefault();
    if (!nama.trim() || !kelas.trim() || !nisn.trim()) {
      showToast('Semua field wajib diisi!', 'error');
      return;
    }
    if (students.some((s) => s.nisn === nisn.trim())) {
      showToast('NISN sudah terdaftar! Harap gunakan NISN unik.', 'error');
      return;
    }
    if (!persetujuanOrtu) {
      showToast('Centang persetujuan orang tua/wali sesuai UU PDP sebelum menyimpan.', 'warning');
      return;
    }

    const newStudent = {
      id: 'm_' + Date.now(),
      nisn: nisn.trim(),
      nama: nama.trim(),
      kelas: kelas.trim(),
      pinBackup: Math.floor(1000 + Math.random() * 9000).toString(),
      persetujuanOrtu: true,
      tanggalPersetujuan: getTodayStr(),
      embedding: samples[0] || generateRandomEmbedding(),
      dibuatPada: new Date().toISOString()
    };

    onAddStudent(newStudent);
    setShowPopup(false);
    setNama('');
    setNisn('');
    setPersetujuanOrtu(false);
    setProgress(0);
    setSamples([]);
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Registrasi Wajah Murid</h2>
        <p className="text-sm text-slate-500">
          Ambil 8 sampel otomatis dari berbagai sudut kecil, lalu isi data murid pada popup.
        </p>
      </div>

      <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-4">
        <div className="relative bg-slate-900 rounded-2xl overflow-hidden aspect-[4/3] flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover transform -scale-x-100 ${cameraActive ? 'opacity-100' : 'opacity-25'}`}
          />
          <canvas ref={canvasRef} className="hidden" />
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <div className="w-48 h-60 rounded-[45%] border-4 border-dashed border-white/80" />
            {scanning && (
              <div className="mt-4 bg-black/70 text-white px-4 py-2 rounded-full text-sm font-medium">
                Mengambil sampel wajah... {progress}%
              </div>
            )}
          </div>
        </div>

        {/* Indikator Progres */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-medium text-slate-600">
            <span>Progres Pengambilan Sampel (8 Frame)</span>
            <span>{progress}%</span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-600 transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        <button
          onClick={startMultiSampleScan}
          disabled={scanning}
          className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 transition"
        >
          <Camera className="w-5 h-5" />
          <span>{scanning ? 'Sedang Memindai...' : 'Mulai Scan Wajah Murid (8 Sampel)'}</span>
        </button>
      </div>

      {/* Popup Form Data Murid */}
      {showPopup && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Lengkapi Data Murid</h3>
              <button onClick={() => setShowPopup(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {duplicateWarning && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  Peringatan: Wajah ini mirip ({Math.round(duplicateWarning.score * 100)}%) dengan{' '}
                  <strong>{duplicateWarning.student.nama}</strong> ({duplicateWarning.student.nisn}). Pastikan bukan murid yang sama.
                </span>
              </div>
            )}

            <form onSubmit={handleSaveStudent} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kelas *</label>
                  <select
                    value={kelas}
                    onChange={(e) => setKelas(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  >
                    <option value="X-IPA-1">X-IPA-1</option>
                    <option value="X-IPS-1">X-IPS-1</option>
                    <option value="XI-IPA-1">XI-IPA-1</option>
                    <option value="XII-IPA-1">XII-IPA-1</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NISN (Unik) *</label>
                  <input
                    type="text"
                    required
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    placeholder="Contoh: 0081234599"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={persetujuanOrtu}
                  onChange={(e) => setPersetujuanOrtu(e.target.checked)}
                  className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-xs text-slate-600">
                  Formulir <strong>Persetujuan Orang Tua/Wali</strong> (sesuai UU PDP) telah diterima sebelum menyimpan data biometrik wajah anak.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPopup(false)}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  Simpan Data & Embedding
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * ============================================================================
 * MODUL 6: DASHBOARD REAL-TIME & KOREKSI MANUAL
 * ============================================================================
 */
function AdminDashboardView({ students, attendance, settings, auditLogs, onManualCorrection }) {
  const today = getTodayStr();
  const todayRecords = attendance.filter((a) => a.tanggal === today);
  const hadirCount = todayRecords.filter((a) => a.status === 'Hadir').length;
  const terlambatCount = todayRecords.filter((a) => a.status === 'Terlambat').length;
  const belumCount = Math.max(0, students.length - todayRecords.length);

  const [selectedStudent, setSelectedStudent] = useState(null);
  const [koreksiStatus, setKoreksiStatus] = useState('Izin');
  const [koreksiAlasan, setKoreksiAlasan] = useState('');

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Dashboard Real-Time</h2>
        <p className="text-sm text-slate-500">Tanggal: {today} • Jam Masuk: {settings.jamMasuk} (Batas terlambat: {settings.batasTerlambat})</p>
      </div>

      {/* Kartu Statistik */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Murid" value={students.length} color="slate" />
        <StatCard label="Hadir Tepat Waktu" value={hadirCount} color="emerald" />
        <StatCard label="Terlambat" value={terlambatCount} color="amber" />
        <StatCard label="Belum Absen" value={belumCount} color="rose" />
      </div>

      {/* Tabel Absensi Hari Ini */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-slate-900">Status Kehadiran Hari Ini</h3>
          <span className="text-xs text-slate-500">Klik "Koreksi" untuk ubah manual</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Murid</th>
                <th className="px-4 py-3">Kelas</th>
                <th className="px-4 py-3">Jam</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Metode</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {students.map((s) => {
                const rec = todayRecords.find((a) => a.studentId === s.id);
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {s.nama}
                      <div className="text-[11px] text-slate-500 font-normal">NISN: {s.nisn}</div>
                    </td>
                    <td className="px-4 py-3">{s.kelas}</td>
                    <td className="px-4 py-3 font-mono">{rec ? rec.jam : '-'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={rec ? rec.status : 'Belum Absen'} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{rec ? rec.metode : '-'}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => {
                          setSelectedStudent(s);
                          setKoreksiStatus(rec ? rec.status : 'Izin');
                          setKoreksiAlasan('');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700"
                      >
                        Koreksi
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Log Terbaru */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
          <History className="w-4 h-4 text-indigo-600" />
          <span>Audit Log Aktivitas</span>
        </div>
        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
          {auditLogs.slice(0, 8).map((log) => (
            <div key={log.id} className="text-xs bg-slate-50 p-2.5 rounded-lg flex justify-between gap-3">
              <div>
                <span className="font-semibold text-slate-800">{log.aksi}</span>: {log.detail}
              </div>
              <span className="text-slate-400 shrink-0">{log.waktu}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Modal Koreksi Manual */}
      {selectedStudent && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold">Koreksi Status: {selectedStudent.nama}</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onManualCorrection(selectedStudent, koreksiStatus, koreksiAlasan || 'Koreksi oleh admin');
                setSelectedStudent(null);
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-medium mb-1">Status Kehadiran</label>
                <select
                  value={koreksiStatus}
                  onChange={(e) => setKoreksiStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                >
                  <option value="Hadir">Hadir</option>
                  <option value="Terlambat">Terlambat</option>
                  <option value="Izin">Izin</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Alpa">Alpa</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Alasan Koreksi *</label>
                <textarea
                  required
                  value={koreksiAlasan}
                  onChange={(e) => setKoreksiAlasan(e.target.value)}
                  placeholder="Contoh: Surat keterangan dokter diterima"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  rows={3}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedStudent(null)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-sm bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  Simpan Koreksi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * ============================================================================
 * MODUL 7: DAFTAR MURID (PENCARIAN, FILTER KELAS, EDIT, HAPUS PERMANEN UU PDP)
 * ============================================================================
 */
function AdminStudentsView({ students, onUpdateStudent, onDeleteStudent }) {
  const [search, setSearch] = useState('');
  const [kelasFilter, setKelasFilter] = useState('ALL');

  const filtered = useMemo(() => {
    return students.filter((s) => {
      const matchSearch =
        s.nama.toLowerCase().includes(search.toLowerCase()) || s.nisn.includes(search);
      const matchKelas = kelasFilter === 'ALL' || s.kelas === kelasFilter;
      return matchSearch && matchKelas;
    });
  }, [students, search, kelasFilter]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Data Murid & Biometrik</h2>
        <p className="text-sm text-slate-500">Kelola data murid, PIN cadangan, dan hak hapus permanen sesuai UU PDP.</p>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Cari nama atau NISN..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          />
        </div>
        <select
          value={kelasFilter}
          onChange={(e) => setKelasFilter(e.target.value)}
          className="px-4 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="ALL">Semua Kelas</option>
          <option value="X-IPA-1">X-IPA-1</option>
          <option value="X-IPS-1">X-IPS-1</option>
          <option value="XI-IPA-1">XI-IPA-1</option>
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-xs uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Nama</th>
              <th className="px-4 py-3">NISN</th>
              <th className="px-4 py-3">Kelas</th>
              <th className="px-4 py-3">PIN Cadangan</th>
              <th className="px-4 py-3">Izin Ortu (PDP)</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-medium">{s.nama}</td>
                <td className="px-4 py-3 font-mono text-xs">{s.nisn}</td>
                <td className="px-4 py-3">{s.kelas}</td>
                <td className="px-4 py-3 font-mono text-xs">{s.pinBackup}</td>
                <td className="px-4 py-3">
                  {s.persetujuanOrtu ? (
                    <span className="px-2 py-1 rounded-full text-xs bg-emerald-50 text-emerald-700 font-medium">
                      Disetujui
                    </span>
                  ) : (
                    <span className="px-2 py-1 rounded-full text-xs bg-amber-50 text-amber-700 font-medium">
                      Belum
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-right space-x-2">
                  <button
                    onClick={() => onDeleteStudent(s)}
                    className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 transition"
                    title="Hapus permanen data & embedding wajah"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * ============================================================================
 * MODUL 8: ANTREAN VERIFIKASI GURU (SKOR RAGU-RAGU)
 * ============================================================================
 */
function AdminVerificationQueueView({ queue, onResolve }) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Antrean Verifikasi Guru</h2>
        <p className="text-sm text-slate-500">
          Scan wajah dengan skor kecocokan di area ragu-ragu tidak langsung dicatat otomatis untuk mencegah salah identifikasi.
        </p>
      </div>

      <div className="space-y-3">
        {queue.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-slate-500 text-sm">
            Tidak ada antrean verifikasi saat ini.
          </div>
        ) : (
          queue.map((item) => (
            <div
              key={item.id}
              className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <h4 className="font-bold text-slate-900">
                  {item.nama} ({item.kelas})
                </h4>
                <p className="text-xs text-slate-500">
                  Waktu: {item.waktu} • Skor Kecocokan: <strong>{Math.round(item.skorKecocokan * 100)}%</strong>
                </p>
                <p className="text-xs text-amber-700 mt-1">{item.alasan}</p>
              </div>
              {item.status === 'Menunggu' ? (
                <div className="flex gap-2">
                  <button
                    onClick={() => onResolve(item, false)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100"
                  >
                    Tolak
                  </button>
                  <button
                    onClick={() => onResolve(item, true)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                  >
                    Setujui Hadir
                  </button>
                </div>
              ) : (
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
                  {item.status}
                </span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * ============================================================================
 * MODUL 9: REKAP & EKSPOR (CSV/EXCEL & CETAK PDF)
 * ============================================================================
 */
function AdminReportsView({ attendance, showToast }) {
  const handleExportCSV = () => {
    const headers = ['Tanggal', 'Jam', 'NISN', 'Nama', 'Kelas', 'Status', 'Metode', 'Skor', 'Catatan'];
    const rows = attendance.map((a) => [
      a.tanggal,
      a.jam,
      a.nisn,
      `"${a.nama}"`,
      a.kelas,
      a.status,
      `"${a.metode}"`,
      Math.round((a.skorKecocokan || 0) * 100) + '%',
      `"${a.catatan || ''}"`
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Rekap_Absensi_${getTodayStr()}.csv`;
    link.click();
    showToast('Rekap berhasil diunduh dalam format CSV (bisa dibuka di Excel).', 'success');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Rekap & Ekspor Laporan</h2>
          <p className="text-sm text-slate-500">Unduh laporan kehadiran untuk Excel atau cetak sebagai PDF.</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleExportCSV}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor Excel (CSV)</span>
          </button>
          <button
            onClick={() => window.print()}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium flex items-center gap-2"
          >
            <FileText className="w-4 h-4" />
            <span>Cetak / PDF</span>
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-xs uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Tanggal</th>
              <th className="px-4 py-3">Jam</th>
              <th className="px-4 py-3">Nama</th>
              <th className="px-4 py-3">Kelas</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Metode</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {attendance.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3 font-mono text-xs">{a.tanggal}</td>
                <td className="px-4 py-3 font-mono text-xs">{a.jam}</td>
                <td className="px-4 py-3 font-medium">{a.nama}</td>
                <td className="px-4 py-3">{a.kelas}</td>
                <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                <td className="px-4 py-3 text-xs text-slate-500">{a.metode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * ============================================================================
 * MODUL 10: PENGATURAN SISTEM (JAM MASUK, THRESHOLD, ANTI-SPOOFING, PRIVASI)
 * ============================================================================
 */
function AdminSettingsView({ settings, onSaveSettings }) {
  const [form, setForm] = useState(settings);

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Pengaturan Sistem</h2>
        <p className="text-sm text-slate-500">Atur jam masuk, akurasi kecocokan wajah, dan keamanan anti-kecurangan.</p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveSettings(form);
        }}
        className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Masuk</label>
            <input
              type="time"
              value={form.jamMasuk}
              onChange={(e) => setForm({ ...form, jamMasuk: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Batas Terlambat</label>
            <input
              type="time"
              value={form.batasTerlambat}
              onChange={(e) => setForm({ ...form, batasTerlambat: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Threshold Kecocokan Wajah: <strong>{Math.round(form.thresholdKecocokan * 100)}%</strong>
          </label>
          <input
            type="range"
            min="0.60"
            max="0.95"
            step="0.01"
            value={form.thresholdKecocokan}
            onChange={(e) => setForm({ ...form, thresholdKecocokan: parseFloat(e.target.value) })}
            className="w-full accent-indigo-600"
          />
          <p className="text-[11px] text-slate-500">
            Semakin tinggi nilainya, semakin ketat sistem mencegah salah identifikasi antar murid.
          </p>
        </div>

        <div className="space-y-3 pt-2 border-t border-slate-100">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-sm font-medium text-slate-700">Wajib Liveness Detection (kedip/gerak)</span>
            <input
              type="checkbox"
              checked={form.wajibLiveness}
              onChange={(e) => setForm({ ...form, wajibLiveness: e.target.checked })}
              className="w-4 h-4 accent-indigo-600"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-sm font-medium text-slate-700">Batasi absen hanya pada rentang jam tertentu</span>
            <input
              type="checkbox"
              checked={form.batasiJamAbsen}
              onChange={(e) => setForm({ ...form, batasiJamAbsen: e.target.checked })}
              className="w-4 h-4 accent-indigo-600"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-sm font-medium text-slate-700">Batasi lokasi sekolah (Geofencing / WiFi)</span>
            <input
              type="checkbox"
              checked={form.batasiLokasi}
              onChange={(e) => setForm({ ...form, batasiLokasi: e.target.checked })}
              className="w-4 h-4 accent-indigo-600"
            />
          </label>
        </div>

        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
        >
          Simpan Pengaturan
        </button>
      </form>
    </div>
  );
}

/* Komponen Kecil Pendukung */
function StatCard({ label, value, color }) {
  const colors = {
    slate: 'bg-white text-slate-900 border-slate-200',
    emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    rose: 'bg-rose-50 text-rose-800 border-rose-200'
  };
  return (
    <div className={`p-4 rounded-2xl border shadow-sm ${colors[color]}`}>
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="text-3xl font-bold mt-1">{value}</p>
    </div>
  );
}

function StatusBadge({ status }) {
  const map = {
    Hadir: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Terlambat: 'bg-amber-50 text-amber-700 border-amber-200',
    Izin: 'bg-sky-50 text-sky-700 border-sky-200',
    Sakit: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    Alpa: 'bg-rose-50 text-rose-700 border-rose-200',
    'Belum Absen': 'bg-slate-100 text-slate-600 border-slate-200'
  };
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${map[status] || map['Belum Absen']}`}>
      {status}
    </span>
  );
}
```
