import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Search, Activity, User, BookOpen, AlertCircle, ChevronLeft, Loader2, Clock, CheckCircle, XCircle } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import { supabase } from "../../lib/supabase";
import { admissionSelectionStage, applicantStatusLabels, type ApplicantStatus } from "../../lib/admission";
import { useAuthSession } from "../../app/providers/authSessionContext";
import { pretestPath } from "../../lib/admissionPretest";

type StatusResult = {
  id: string;
  full_name: string;
  status: ApplicantStatus;
  program_name: string;
  selection_required?: boolean;
  selection_approved_at?: string | null;
  program_id?: string;
  choice_id?: string;
  pretest_progress?: "pending" | "submitted" | null;
};

async function lookupStatus(email: string, phone: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc("check_applicant_status", {
    p_email: email.trim(),
    p_phone: phone.trim(),
  }).abortSignal(signal);
  if (error) throw error;
  return (data ?? []) as StatusResult[];
}

export function AdmissionStatusPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useAuthSession();
  const userId = session?.user?.id;
  const userEmail = session?.user?.email ?? "";

  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [applicantsList, setApplicantsList] = useState<StatusResult[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const isLearnerPortal = location.pathname.startsWith("/learner");

  useEffect(() => {
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setEmail(userEmail);
    setPhone("");
    setSearched(false);
    setApplicantsList([]);
    setErrorMsg(null);
    setIsLoading(!!userId);
    if (userId) {
      void (async () => {
        try {
          const { data: profile, error } = await supabase.from("profiles").select("email,phone")
            .eq("id", userId).abortSignal(controller.signal).maybeSingle();
          if (controller.signal.aborted) return;
          if (error) throw error;
          const registeredEmail = profile?.email || userEmail;
          const registeredPhone = profile?.phone?.trim() ?? "";
          setEmail(registeredEmail);
          setPhone(registeredPhone);
          if (!registeredEmail || !registeredPhone) return;
          const results = await lookupStatus(registeredEmail, registeredPhone, controller.signal);
          if (!controller.signal.aborted) {
            setApplicantsList(results);
            setSearched(true);
          }
        } catch {
          if (!controller.signal.aborted) setErrorMsg("Pencarian otomatis gagal. Gunakan email dan nomor WhatsApp yang Anda daftarkan.");
        } finally {
          if (!controller.signal.aborted) setIsLoading(false);
        }
      })();
    }
    return () => request.current?.abort();
  }, [userId, userEmail]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setIsLoading(true);
    setErrorMsg(null);
    setSearched(false);
    setApplicantsList([]);

    try {
      const results = await lookupStatus(email, phone, controller.signal);
      if (!controller.signal.aborted) {
        setApplicantsList(results);
        setSearched(true);
      }
    } catch {
      if (!controller.signal.aborted) setErrorMsg("Status pendaftaran belum dapat dimuat. Coba lagi.");
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  };

  const getStatusConfig = (status: string, hasPretest: boolean) => {
    switch (status) {
      case 'accepted': 
        return {
          bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
          icon: <CheckCircle className="h-5 w-5 text-emerald-600" />,
          title: 'Selamat! Pendaftaran Anda Diterima',
          desc: 'Selamat bergabung! Panitia akan menghubungi Anda untuk menyampaikan jadwal dan pembagian kelas.'
        };
      case 'accepted_next':
        return {
          bg: 'bg-sky-50 text-sky-800 border-sky-200',
          badge: 'bg-sky-100 text-sky-800 border-sky-300',
          icon: <Clock className="h-5 w-5 text-sky-700" />,
          title: 'Tempat Anda sudah tercatat untuk sesi berikutnya',
          desc: 'Anda tidak perlu mendaftar ulang. Panitia akan menghubungi Anda setelah jadwal dan pembagian rombongan belajar siap.'
        };
      case 'rejected': 
        return {
          bg: 'bg-rose-50 text-rose-700 border-rose-200',
          badge: 'bg-rose-100 text-rose-800 border-rose-300',
          icon: <XCircle className="h-5 w-5 text-rose-600" />,
          title: 'Mohon Maaf, Pendaftaran Belum Diterima',
          desc: hasPretest
            ? 'Terima kasih atas kesungguhan Anda. Insyaallah, panitia akan memasukkan Anda ke rombongan belajar pada sesi program berikutnya dan mengabari Anda saat jadwalnya tersedia.'
            : 'Pendaftaran Anda belum dapat disetujui pada periode ini. Tetap semangat dan silakan ikuti pendaftaran di gelombang berikutnya.'
        };
      case 'revision_requested': 
        return {
          bg: 'bg-amber-50 text-amber-700 border-amber-200',
          badge: 'bg-amber-100 text-amber-800 border-amber-300',
          icon: <AlertCircle className="h-5 w-5 text-amber-600 animate-pulse" />,
          title: 'Perlu Revisi Dokumen / Data',
          desc: 'Terdapat berkas atau data yang perlu Anda perbaiki. Silakan periksa pesan/email dari admin untuk instruksi detail.'
        };
      default: 
        return {
          bg: 'bg-slate-50 text-slate-700 border-slate-200',
          badge: 'bg-primary/10 text-primary border-primary/20',
          icon: <Clock className="h-5 w-5 text-primary" />,
          title: 'Pendaftaran Sedang Ditinjau',
          desc: 'Berkas pendaftaran Anda telah kami terima dan sedang dalam antrean verifikasi oleh tim penerimaan mahasiswa baru.'
        };
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="max-w-2xl w-full space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
        
        {/* Navigation Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200/80">
          <Button 
            onClick={() => navigate(isLearnerPortal ? "/learner" : "/")} 
            variant="ghost" 
            size="sm" 
            className="text-slate-600 hover:text-slate-900 transition-colors font-medium flex items-center gap-1.5"
          >
            <ChevronLeft className="h-4 w-4" /> Kembali
          </Button>
          {session && (
            <span className="text-xs text-primary font-semibold uppercase tracking-wider bg-primary/10 px-2.5 py-1 rounded">Portal Peserta</span>
          )}
        </div>

        <div className="text-center">
          <div className="inline-flex items-center justify-center h-16 w-16 rounded-2xl bg-primary/10 text-primary mb-6 shadow-inner">
            <Activity className="h-8 w-8 animate-pulse" />
          </div>
          <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">Cek Status Pendaftaran</h1>
          <p className="mt-3 text-sm sm:text-base text-slate-600">
            Gunakan email dan nomor WhatsApp yang Anda isi saat mendaftar.
          </p>
        </div>

        <Card className="shadow-xl border-slate-200 overflow-hidden">
          <div className="h-2 bg-gradient-to-r from-primary to-emerald-500"></div>
          <CardContent className="p-6 sm:p-8">
            
              <form onSubmit={handleSearch} className="space-y-5">
                {errorMsg && (
                  <div role="alert" className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-sm font-medium flex gap-3 items-start">
                    <AlertCircle className="h-5 w-5 shrink-0" />
                    <p>{errorMsg}</p>
                  </div>
                )}
                <div>
                  <label htmlFor="status-email" className="block text-sm font-semibold text-slate-700 mb-1.5">Email terdaftar</label>
                  <Input id="status-email" required type="email" autoComplete="email" placeholder="fulan@contoh.com" value={email} onChange={e => setEmail(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="status-phone" className="block text-sm font-semibold text-slate-700 mb-1.5">Nomor WhatsApp terdaftar</label>
                  <Input id="status-phone" required type="tel" autoComplete="tel" placeholder="0812xxxxxx" value={phone} onChange={e => setPhone(e.target.value)} />
                </div>
                <Button type="submit" disabled={isLoading} className="w-full h-12 text-base font-bold bg-primary hover:bg-primary/90 text-white font-bold transition-colors">
                  {isLoading ? (
                    <span className="flex items-center gap-2 justify-center">
                      <Loader2 className="h-5 w-5 animate-spin" /> Mencari data...
                    </span>
                  ) : (
                    <span className="flex items-center gap-2 justify-center">
                      <Search className="h-4 w-4"/> Cari Pendaftaran
                    </span>
                  )}
                </Button>
              </form>

            {/* Results display */}
            {searched && (
              <div className="mt-6 space-y-4">
                <div className="border-b pb-3 flex items-center justify-between">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Hasil Pencarian</h3>
                  <span role="status" className="text-xs bg-slate-100 px-2.5 py-1 rounded text-slate-600 font-semibold">{applicantsList.length} pendaftaran</span>
                </div>

                {applicantsList.length > 0 ? (
                  <div className="space-y-6">
                    
                    <div className="space-y-4">
                      {applicantsList.map((app, index) => {
                        const config = getStatusConfig(app.status, !!app.pretest_progress);
                        const showPretest = app.pretest_progress === "submitted" ||
                          (app.pretest_progress === "pending" && !["rejected", "accepted_next", "accepted"].includes(app.status));
                        const selection = app.status === "submitted" || app.status === "under_review"
                          ? admissionSelectionStage(app.status, app.selection_required, app.selection_approved_at)
                          : null;
                        const statusLabel = selection === "approved" ? "Lolos seleksi"
                          : selection === "pending" ? "Menunggu seleksi" : applicantStatusLabels[app.status];
                        const title = selection ? statusLabel : config.title;
                        const description = selection === "approved" ? "Pengelola akan menetapkan keputusan penerimaan."
                          : selection === "pending" ? "Pantau keputusan seleksi di halaman ini." : config.desc;
                        return (
                          <div key={`${app.id}/${app.program_name}/${index}`} className="border border-slate-150 rounded-xl overflow-hidden shadow-sm bg-white">
                            {/* Card header */}
                            <div className="bg-slate-50/30 px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="flex items-center gap-2">
                                <BookOpen className="h-4.5 w-4.5 text-slate-400" />
                                <div className="min-w-0 break-words">
                                  <p className="font-bold text-slate-800 text-sm">{app.program_name}</p>
                                  <p className="text-xs text-muted-foreground">{app.full_name}</p>
                                </div>
                              </div>
                              <span className={`px-2.5 py-1 rounded-full text-xs font-bold border uppercase tracking-wide w-fit ${config.badge}`}>
                                {statusLabel || app.status}
                              </span>
                            </div>

                            {/* Card body */}
                            <div className="p-5">
                              <div className={`p-4 rounded-xl border flex gap-3.5 items-start ${config.bg}`}>
                                <div className="p-1.5 bg-white rounded-lg shadow-sm">
                                  {config.icon}
                                </div>
                                <div className="space-y-1">
                                  <p className="font-bold text-slate-900 text-sm sm:text-base leading-snug">{title}</p>
                                  <p className="text-xs sm:text-sm leading-relaxed opacity-90">{description}</p>
                                </div>
                              </div>
                              {showPretest && app.program_id && app.choice_id && (
                                <div className="pretest-profile-summary mt-3">
                                  <div>
                                    <h4>Pre-test</h4>
                                    <p>{app.pretest_progress === "submitted" ? "Jawaban sudah dikirim" : "Jawaban belum dikirim"}</p>
                                    {app.pretest_progress === "pending" && <p>Untuk melanjutkan draf, gunakan akun atau tautan pribadi di browser dan perangkat yang sama.</p>}
                                  </div>
                                  <Button size="sm" variant="outline" asChild>
                                    <Link to={pretestPath(app.program_id, app.choice_id)}>{app.pretest_progress === "submitted" ? "Buka ringkasan pre-test" : "Buka pre-test"}</Link>
                                  </Button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                  </div>
                ) : (
                  <div className="text-center p-8 bg-slate-50 border border-dashed border-slate-350 rounded-xl">
                    <User className="h-12 w-12 text-slate-300 mx-auto mb-3" />
                    <p className="font-bold text-slate-700 text-base">Pendaftaran Tidak Ditemukan</p>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1.5 max-w-sm mx-auto leading-relaxed">
                      Belum ada pendaftaran aktif yang terdeteksi. Silakan pastikan data pencarian sudah benar atau daftar program baru terlebih dahulu.
                    </p>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
