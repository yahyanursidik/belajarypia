import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import Papa from "papaparse";
import { BookOpen, ChevronLeft, ChevronRight, ClipboardCheck, Download, RefreshCw, Search, Users } from "lucide-react";
import { ProgramNavigation } from "../../components/programs/ProgramNavigation";
import { ProgramSectionHeading, ProgramWorkspaceHeader } from "../../components/programs/ProgramWorkspaceHeader";
import { Button } from "../../components/ui/button";
import { EmptyState } from "../../components/ui/empty-state";
import { Input } from "../../components/ui/input";
import { Progress } from "../../components/ui/progress";
import { programDirectoryPath, programReviewReturnPath, programSectionPath } from "../../lib/programWorkspace";
import { roundLearningScore, summarizeProgramLearning, type ReportProgress, type ReportLesson } from "../../lib/programLearningReport";
import type { Program } from "../../lib/organization";
import { supabase } from "../../lib/supabase";
import { teachingRows } from "../../lib/teacherData";

type EnrollmentReport = {
  id: string;
  participant_id: string;
  enrollment_number: string;
  participants: {
    display_name: string;
    global_participant_number: string;
    profiles: { email: string | null } | null;
  };
};
type ReportRow = EnrollmentReport & {
  percent: number;
  completed: number;
  total: number;
  averageScore: number | null;
  predicate: string;
};
const pageSize = 15;

export function AdminProgramReportPage() {
  const { programId } = useParams();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const basePath = pathname.startsWith("/system") ? "/system" : "/admin";
  const returnTo = programDirectoryPath(basePath, params.get("returnTo"));
  const reviewReturn = programReviewReturnPath(params.get("reviewReturn"));
  const [program, setProgram] = useState<Program | null>(null);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [lessonCount, setLessonCount] = useState(0);
  const [hasClasses, setHasClasses] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!programId) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const [programResult, enrollments, lessons, classesResult] = await Promise.all([
          supabase.from("programs").select("*,units(code,name)").eq("id", programId).abortSignal(signal).single(),
          teachingRows<EnrollmentReport>((offset) => supabase.from("enrollments")
            .select("id,participant_id,enrollment_number,participants!inner(display_name,global_participant_number,profiles(email))")
            .eq("program_id", programId).neq("enrollment_status", "cancelled")
            .order("created_at", { ascending: false }).order("id").range(offset, offset + 499).abortSignal(signal)),
          teachingRows<ReportLesson>((offset) => supabase.from("lessons")
            .select("id,lesson_type,visibility_status,program_modules!inner(program_id)")
            .eq("program_modules.program_id", programId).eq("visibility_status", "published")
            .order("id").range(offset, offset + 499).abortSignal(signal)),
          supabase.from("classes").select("id").eq("program_id", programId).limit(1).abortSignal(signal),
        ]);
        if (signal.aborted) return;
        if (programResult.error || classesResult.error) throw programResult.error ?? classesResult.error;
        const current = programResult.data as Program;
        setProgram(current);
        setHasClasses(Boolean(classesResult.data?.length));
        setLessonCount(lessons.length);

        const progressByEnrollment = new Map<string, ReportProgress[]>();
        if (lessons.length) {
          for (let start = 0; start < enrollments.length; start += 100) {
            const ids = enrollments.slice(start, start + 100).map((row) => row.id);
            const batch = await teachingRows<ReportProgress & { enrollment_id: string }>((offset) =>
              supabase.from("lesson_progresses").select("enrollment_id,lesson_id,status,score,updated_at")
                .in("enrollment_id", ids).order("id").range(offset, offset + 499).abortSignal(signal),
            );
            if (signal.aborted) return;
            for (const item of batch) {
              const group = progressByEnrollment.get(item.enrollment_id) ?? [];
              group.push(item);
              progressByEnrollment.set(item.enrollment_id, group);
            }
          }
        }
        setRows(enrollments.map((enrollment) => {
          const { percent, completed, total, averageScore: rawScore } = summarizeProgramLearning(lessons, progressByEnrollment.get(enrollment.id) ?? []);
          const averageScore = rawScore === null ? null : roundLearningScore(rawScore);
          const predicate = averageScore === null ? "—" : current.grading_rubric?.find(
            (item) => averageScore >= item.min_score && averageScore <= item.max_score,
          )?.label ?? "Belum dipetakan";
          return { ...enrollment, percent, completed, total, averageScore, predicate };
        }));
      } catch {
        if (!signal.aborted) setError("Laporan belum dapat dimuat.");
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [programId, reload]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("id-ID");
    return rows.filter((row) => {
      const matches = [
        row.participants.display_name, row.participants.global_participant_number,
        row.enrollment_number, row.participants.profiles?.email,
      ].join(" ").toLocaleLowerCase("id-ID").includes(query);
      const finished = row.total > 0 && row.completed === row.total;
      return matches && (filter === "all" || (filter === "finished" ? finished : !finished));
    });
  }, [rows, search, filter]);
  const summaries = useMemo(() => [
    { label: "Peserta dalam laporan", count: rows.length, icon: Users },
    { label: "Materi terbit", count: lessonCount, icon: BookOpen },
    { label: "Peserta tuntas materi", count: rows.filter((row) => row.total > 0 && row.completed === row.total).length, icon: ClipboardCheck },
  ], [lessonCount, rows]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const currentProgram = program?.id === programId ? program : null;
  const reportPath = programId ? programSectionPath(basePath, programId, "report", returnTo, reviewReturn) : returnTo;

  function exportCsv() {
    const data = [
      ["Nama", "Nomor induk", "Enrollment", "Materi selesai", "Total materi terbit", "Progres (%)", "Rata-rata evaluasi", "Predikat"],
      ...filtered.map((row) => [
        row.participants.display_name, row.participants.global_participant_number,
        row.enrollment_number, row.completed, row.total, Math.round(row.percent),
        row.averageScore === null ? "" : row.averageScore.toFixed(2), row.predicate,
      ]),
    ];
    const url = URL.createObjectURL(new Blob(["\uFEFF" + Papa.unparse(data, { escapeFormulae: true })], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "laporan-program.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="page-stack program-workspace">
      {currentProgram ? <>
        <ProgramWorkspaceHeader program={currentProgram} section="report" directory={returnTo} actions={
          <Button variant="outline" disabled={loading} onClick={() => setReload((value) => value + 1)} aria-label="Muat ulang laporan">
            <RefreshCw size={16} className={loading ? "motion-safe:animate-spin" : undefined} />
          </Button>
        } />
        <ProgramNavigation basePath={basePath} programId={currentProgram.id} section="report"
          scheduled={currentProgram.curriculum_model === "angkatan" || hasClasses} returnTo={returnTo} reviewReturn={reviewReturn} />
      </> : (
        <nav className="program-breadcrumb" aria-label="Jejak navigasi program"><Link to={returnTo}>Program &amp; Kurikulum</Link></nav>
      )}
      {error ? (
        <div className="program-panel">
          <p className="program-error" role="alert">{error}</p>
          <Button onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
        </div>
      ) : loading || !currentProgram ? (
        <p className="program-loading" role="status">Memuat laporan…</p>
      ) : (
        <section className="program-section-stack">
          <ProgramSectionHeading section="report" actions={<>
            <Button asChild variant="outline"><Link to={basePath + "/penilaian?program=" + currentProgram.id}><ClipboardCheck size={16} />Antrean penilaian</Link></Button>
            <Button asChild variant="outline"><Link to={programSectionPath(basePath, currentProgram.id, "kelulusan", returnTo, reviewReturn)}>Kelulusan</Link></Button>
            <Button disabled={!filtered.length} onClick={exportCsv}><Download size={16} />Ekspor hasil</Button>
          </>} />
          <div className="grid gap-3 sm:grid-cols-3">
            {summaries.map(({ label, count, icon: Icon }) => (
              <div className="flex gap-3 items-center program-panel" key={label}>
                <span className="program-module-icon"><Icon size={18} aria-hidden="true" /></span>
                <div><strong className="block text-xl">{count.toLocaleString("id-ID")}</strong><span className="text-sm text-muted-foreground">{label}</span></div>
              </div>
            ))}
          </div>
          <div className="program-panel program-report">
            <h3>Progres peserta</h3>
            <div className="program-directory-toolbar">
              <label className="program-search">
                <Search size={16} aria-hidden="true" />
                <Input type="search" aria-label="Cari peserta laporan" value={search} placeholder="Cari nama, nomor peserta, atau email"
                  onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
              </label>
              <select aria-label="Filter progres peserta" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}>
                <option value="all">Semua progres</option>
                <option value="finished">Materi selesai</option>
                <option value="ongoing">Belum selesai</option>
              </select>
              {(search || filter !== "all") && <Button variant="outline" onClick={() => { setSearch(""); setFilter("all"); setPage(1); }}>Reset filter</Button>}
            </div>
            {visible.length ? (
              <div className="table-wrap program-responsive-table">
                <table className="data-table" aria-label="Progres dan nilai peserta">
                  <thead><tr><th scope="col">Peserta</th><th scope="col">Materi</th><th scope="col">Rata-rata evaluasi</th><th scope="col">Predikat</th><th scope="col">Dokumen</th></tr></thead>
                  <tbody>
                    {visible.map((row) => (
                      <tr key={row.id}>
                        <td data-label="Peserta">
                          <Link className="font-semibold hover:underline" to={`${basePath}/peserta/${row.participant_id}?${new URLSearchParams({ tab: "academic", returnTo: reportPath })}`}>{row.participants.display_name}</Link>
                          <small className="block text-muted-foreground">{row.participants.global_participant_number} · {row.enrollment_number}</small>
                        </td>
                        <td data-label="Materi">
                          {row.total ? <>
                            <div className="flex items-center gap-2">
                              <Progress value={row.percent} aria-label={"Progres " + row.participants.display_name} className="w-24" />
                              <span>{Math.round(row.percent)}%</span>
                            </div>
                            <small>{row.completed} dari {row.total} materi</small>
                          </> : <span>Belum ada materi terbit</span>}
                        </td>
                        <td data-label="Rata-rata evaluasi">{row.averageScore === null ? "Belum dinilai" : row.averageScore.toFixed(2)}</td>
                        <td data-label="Predikat">{row.predicate}</td>
                        <td data-label="Dokumen"><Button variant="outline" size="sm" asChild><Link to={`${basePath}/peserta/${row.participant_id}/transkrip/${row.id}?${new URLSearchParams({ returnTo: reportPath })}`}>Transkrip</Link></Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState title={rows.length ? "Peserta tidak ditemukan" : "Belum ada peserta dalam laporan"}
              description={rows.length ? "Ubah kata kunci atau filter progres untuk melihat peserta lain." : "Progres belajar akan muncul saat peserta terdaftar di program."} />}
            {visible.length > 0 && <nav className="program-pagination mt-4" aria-label="Halaman laporan">
              <p role="status">{start + 1}–{start + visible.length} dari {filtered.length} peserta</p>
              <div>
                <Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} /></Button>
                <span>{currentPage} / {pageCount}</span>
                <Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={16} /></Button>
              </div>
            </nav>}
          </div>
        </section>
      )}
    </div>
  );
}
