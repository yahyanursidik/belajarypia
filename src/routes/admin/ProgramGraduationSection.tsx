import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  GraduationCap,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import type { Lesson } from "../../lib/academic";
import type { GradingRubricItem, GraduationSettings, Program } from "../../lib/organization";
import { ProgramDialog } from "../../components/programs/ProgramDialog";
import { roundLearningScore, summarizeProgramLearning, type ReportProgress } from "../../lib/programLearningReport";
import { supabase } from "../../lib/supabase";
import { teachingRows } from "../../lib/teacherData";

type ProgramGraduationSectionProps = {
  program: Program;
  lessons: Lesson[];
  canManage: boolean;
  returnTo: string;
  onProgramUpdated: (program: Program) => void;
};

type EnrollmentRow = {
  id: string;
  enrollment_number: string;
  enrollment_status: string;
  payment_status: string;
  participant_id: string;
  participants: {
    id: string;
    display_name: string;
    status:string;
    global_participant_number: string;
    profiles?: { email: string | null } | null;
  };
};

type GraduationResultRow = {
  enrollment_id: string;
  final_score: number | null;
  completion_percent: number;
  predicate: string | null;
  status: "eligible" | "graduated" | "revision";
  decided_at: string | null;
};

type Candidate = EnrollmentRow & {
  completionPercent: number;
  finalScore: number;
  scoreAvailable:boolean;
  pendingReasons: string[];
  eligible: boolean;
  graduated: boolean;
  predicate: string;
};

const defaultSettings: GraduationSettings = {
  minimum_final_score: 65,
  minimum_completion_percent: 100,
  require_all_assessments_passed: true,
  require_payment_clearance: false,
};

const defaultRubric: GradingRubricItem[] = [
  { min_score: 90, max_score: 100, label: "Mumtaz (Istimewa)" },
  { min_score: 80, max_score: 89.99, label: "Jayyid Jiddan (Baik Sekali)" },
  { min_score: 65, max_score: 79.99, label: "Jayyid (Baik)" },
  { min_score: 40, max_score: 64.99, label: "Maqbul (Cukup)" },
  { min_score: 0, max_score: 39.99, label: "Rasib (Perlu Mengulang)" },
];

function isMissingGraduationSchema(message?: string | null) {
  const value = message?.toLowerCase() ?? "";
  return /schema cache|does not exist|could not find/.test(value) &&
    /program_graduation_results|graduation_settings|finalize_program_graduation/.test(value);
}

function rubricErrors(rubric: GradingRubricItem[]) {
  const errors: string[] = [];
  if (rubric.length === 0) return ["Tambahkan minimal satu rentang predikat."];
  const sorted = [...rubric].sort((first, second) => first.min_score - second.min_score);
  sorted.forEach((item, index) => {
    if (!item.label.trim()) errors.push(`Predikat baris ${index + 1} belum diberi nama.`);
    if (!Number.isFinite(item.min_score) || !Number.isFinite(item.max_score) || item.min_score < 0 || item.max_score > 100 || item.min_score > item.max_score) errors.push(`Periksa nilai minimum dan maksimum pada rentang ${index + 1}.`);
    const previous = sorted[index - 1];
    if (previous && item.min_score <= previous.max_score) errors.push(`Rentang ${previous.label || index} dan ${item.label || index + 1} saling tumpang tindih.`);
    if (previous && item.min_score - previous.max_score > 0.010000001) errors.push(`Ada celah nilai antara ${previous.max_score} dan ${item.min_score}.`);
  });
  if (sorted[0]?.min_score !== 0) errors.push("Rubrik harus dimulai dari nilai 0.");
  if (sorted.at(-1)?.max_score !== 100) errors.push("Rubrik harus berakhir pada nilai 100.");
  return [...new Set(errors)];
}

function getPredicate(score: number, rubric: GradingRubricItem[]) {
  return rubric.find((item) => score >= item.min_score && score <= item.max_score)?.label ?? "Belum terpetakan";
}

function percentage(value: number) {
  return `${Math.round(value)}%`;
}

export function ProgramGraduationSection({ program, lessons, canManage, returnTo, onProgramUpdated }: ProgramGraduationSectionProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const basePath = location.pathname.startsWith("/system") ? "/system" : "/admin";
  const [settings, setSettings] = useState<GraduationSettings>({ ...defaultSettings, ...(program.graduation_settings ?? {}) });
  const [rubric, setRubric] = useState<GradingRubricItem[]>(program.grading_rubric?.length ? program.grading_rubric : defaultRubric);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [progressByEnrollment, setProgressByEnrollment] = useState<Map<string, ReportProgress[]>>(new Map());
  const request = useRef<AbortController | null>(null);
  const [results, setResults] = useState<GraduationResultRow[]>([]);
  const [loadError,setLoadError]=useState(false);
  const [confirmation,setConfirmation]=useState<Candidate|null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [processingEnrollmentId, setProcessingEnrollmentId] = useState<string | null>(null);
  const [schemaReady, setSchemaReady] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "eligible" | "review" | "graduated">("all");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  useEffect(() => {
    setSettings({ ...defaultSettings, ...(program.graduation_settings ?? {}) });
    setRubric(program.grading_rubric?.length ? program.grading_rubric : defaultRubric);
  }, [program]);

  const loadCandidates = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setIsLoading(true);
    setLoadError(false);
    setFeedback(null);
    try {
      const rows = await teachingRows<EnrollmentRow>((offset) =>
        supabase.from("enrollments").select(
          "id,enrollment_number,enrollment_status,payment_status,participant_id,participants!inner(id,display_name,global_participant_number,status,profiles(email))",
        ).eq("program_id", program.id).neq("enrollment_status", "cancelled")
          .order("created_at", { ascending: false }).order("id").range(offset, offset + 499).abortSignal(signal),
      );
      const fetchProgress = async () => {
        const progress = new Map<string, ReportProgress[]>();
        for (let start = 0; start < rows.length; start += 100) {
          const ids = rows.slice(start, start + 100).map((row) => row.id);
          const batch = await teachingRows<ReportProgress & { enrollment_id: string }>((offset) =>
            supabase.from("lesson_progresses").select("enrollment_id,lesson_id,status,score,updated_at")
              .in("enrollment_id", ids).order("id").range(offset, offset + 499).abortSignal(signal),
          );
          for (const item of batch) {
            const group = progress.get(item.enrollment_id) ?? [];
            group.push(item);
            progress.set(item.enrollment_id, group);
          }
        }
        return progress;
      };
      const [progress, storedResults] = await Promise.all([
        fetchProgress(),
        teachingRows<GraduationResultRow>((offset) => supabase.from("program_graduation_results")
          .select("enrollment_id,final_score,completion_percent,predicate,status,decided_at")
          .eq("program_id", program.id).order("enrollment_id").range(offset, offset + 499).abortSignal(signal)),
      ]);
      if (signal.aborted) return;
      setEnrollments(rows);
      setProgressByEnrollment(progress);
      setResults(storedResults);
      setSchemaReady(true);
    } catch (error) {
      if (signal.aborted) return;
      const missingSchema = isMissingGraduationSchema((error as { message?: string }).message);
      setLoadError(true);
      setSchemaReady(!missingSchema);
      if (!missingSchema) setFeedback({ type: "error", message: "Antrean kelulusan belum dapat dimuat." });
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, [program.id]);

  useEffect(() => {
    void loadCandidates();
    return () => request.current?.abort();
  }, [loadCandidates]);

  const validationErrors = useMemo(() => rubricErrors(rubric), [rubric]);
  const savedSettings = useMemo(() => JSON.stringify({ settings: { ...defaultSettings, ...(program.graduation_settings ?? {}) }, rubric: program.grading_rubric?.length ? program.grading_rubric : defaultRubric }), [program]);
  const draftSettings = useMemo(() => JSON.stringify({ settings, rubric }), [rubric, settings]);
  const hasChanges = savedSettings !== draftSettings;

  const candidates = useMemo<Candidate[]>(() => {
    const resultMap = new Map(results.map((result) => [result.enrollment_id, result]));
    const assessmentLessons = lessons.filter(lesson=>lesson.visibility_status==='published'&&(lesson.lesson_type==='quiz'||lesson.lesson_type==='exam'));
    return enrollments.map((enrollment) => {
      const result = resultMap.get(enrollment.id);
      const finalized = result?.status === "graduated";
      const learning = summarizeProgramLearning(lessons, progressByEnrollment.get(enrollment.id) ?? []);
      const completionPercent = finalized ? Number(result.completion_percent) : roundLearningScore(learning.percent);
      const savedScore = finalized && result.final_score !== null && Number.isFinite(Number(result.final_score)) ? Number(result.final_score) : null;
      const finalScore = savedScore ?? roundLearningScore(learning.averageScore ?? (assessmentLessons.length ? 0 : completionPercent));
      const scoreAvailable = savedScore !== null || learning.averageScore !== null || (learning.total > 0 && assessmentLessons.length === 0);
      const allAssessmentsPassed = assessmentLessons.every((lesson) => {
        const progress = learning.latest.get(lesson.id);
        return progress?.status === "completed" && progress.score !== null &&
          Number(progress.score) >= (lesson.passing_grade ?? settings.minimum_final_score) && Number(progress.score) <= 100;
      });
      const paymentCleared = ["not_required", "paid", "verified", "completed"].includes(enrollment.payment_status);
      const graduated = finalized || enrollment.enrollment_status === "completed";
      const predicate = (finalized ? result.predicate : null) ?? (scoreAvailable ? getPredicate(finalScore, rubric) : "—");
      const pendingReasons: string[] = [];
      if (!graduated) {
        if (enrollment.enrollment_status !== "active" || enrollment.participants.status !== "active") pendingReasons.push("Peserta atau kepesertaan belum aktif");
        if (!learning.total) pendingReasons.push("Belum ada materi terbit");
        else if (completionPercent < settings.minimum_completion_percent) pendingReasons.push(`Progres perlu mencapai ${settings.minimum_completion_percent}%`);
        if (assessmentLessons.length && !learning.scoredAssessments) pendingReasons.push("Evaluasi belum dinilai");
        else if (scoreAvailable && finalScore < settings.minimum_final_score) pendingReasons.push(`Nilai minimum ${settings.minimum_final_score}`);
        if (settings.require_all_assessments_passed && !allAssessmentsPassed) pendingReasons.push("Masih ada evaluasi yang belum lulus");
        if (settings.require_payment_clearance && !paymentCleared) pendingReasons.push("Administrasi belum tuntas");
        if (scoreAvailable && !rubric.some((item) => item.label.trim() && finalScore >= item.min_score && finalScore <= item.max_score)) pendingReasons.push("Nilai belum tercakup dalam rubrik");
      }

      return {
        ...enrollment,
        completionPercent,
        finalScore,
        scoreAvailable,
        pendingReasons,
        eligible: !graduated && pendingReasons.length === 0,
        graduated,
        predicate,
      };
    });
  }, [enrollments, lessons, progressByEnrollment, results, rubric, settings]);

  const filteredCandidates = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return candidates.filter((candidate) => {
      const matchesQuery = !query || [candidate.participants.display_name, candidate.participants.global_participant_number, candidate.enrollment_number, candidate.participants.profiles?.email].filter(Boolean).join(" ").toLowerCase().includes(query);
      const matchesStatus = statusFilter === "all"
        || (statusFilter === "eligible" && candidate.eligible)
        || (statusFilter === "graduated" && candidate.graduated)
        || (statusFilter === "review" && !candidate.eligible && !candidate.graduated);
      return matchesQuery && matchesStatus;
    });
  }, [candidates, searchQuery, statusFilter]);
  const totalPages = Math.max(1, Math.ceil(filteredCandidates.length / pageSize));
  const pagedCandidates = filteredCandidates.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => setPage(1), [searchQuery, statusFilter]);
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const stats = useMemo(() => ({
    total: candidates.length,
    eligible: candidates.filter((candidate) => candidate.eligible).length,
    review: candidates.filter((candidate) => !candidate.eligible && !candidate.graduated).length,
    graduated: candidates.filter((candidate) => candidate.graduated).length,
  }), [candidates]);

  const saveCriteria = async () => {
    if (!canManage || isSaving) return;
    if (validationErrors.length > 0) {
      setFeedback({ type: "error", message: validationErrors[0] });
      return;
    }
    if (settings.minimum_final_score < 0 || settings.minimum_final_score > 100 || settings.minimum_completion_percent < 0 || settings.minimum_completion_percent > 100) {
      setFeedback({ type: "error", message: "Nilai minimum dan progres minimum harus berada pada rentang 0-100." });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    const normalizedRubric = [...rubric].sort((first, second) => second.min_score - first.min_score);
    const { data, error } = await supabase
      .from("programs")
      .update({ grading_rubric: normalizedRubric, graduation_settings: settings })
      .eq("id", program.id)
      .select("*,units(code,name)")
      .single();
    if (error || !data) {
      const migrationHint = isMissingGraduationSchema(error?.message) ? " Hubungi pengelola sistem untuk mengaktifkan kelulusan." : "";
      setFeedback({ type: "error", message: `Kriteria kelulusan gagal disimpan: ${error?.message ?? "data tidak ditemukan"}.${migrationHint}` });
    } else {
      onProgramUpdated(data as Program);
      setRubric(normalizedRubric);
      setSchemaReady(true);
      setFeedback({ type: "success", message: "Kriteria dan rubrik kelulusan berhasil disimpan." });
    }
    setIsSaving(false);
  };

  const finalizeGraduation = async (candidate: Candidate) => {
    if (!canManage || !candidate.eligible || !schemaReady || hasChanges || loadError || isLoading || processingEnrollmentId) return;
    setProcessingEnrollmentId(candidate.id);
    setFeedback(null);
    const { error } = await supabase.rpc("finalize_program_graduation", {
      target_enrollment_id: candidate.id,
      target_final_score: Number(candidate.finalScore.toFixed(2)),
      target_completion_percent: Number(candidate.completionPercent.toFixed(2)),
      target_predicate: candidate.predicate,
      target_notes: "Ditetapkan dari halaman kelulusan program",
    });
    if (error) {
      const migrationHint = isMissingGraduationSchema(error.message) ? " Hubungi pengelola sistem untuk mengaktifkan kelulusan." : "";
      setFeedback({ type: "error", message: `Kelulusan gagal ditetapkan: ${error.message}.${migrationHint}` });
    } else {
      await loadCandidates();
      setConfirmation(null);
      setFeedback({ type: "success", message: `${candidate.participants.display_name} berhasil ditetapkan lulus.` });
    }
    setProcessingEnrollmentId(null);
  };

  const updateRubric = (index: number, field: keyof GradingRubricItem, value: string) => {
    setRubric((current) => current.map((item, itemIndex) => itemIndex === index
      ? { ...item, [field]: field === "label" ? value : Number(value) }
      : item));
  };

  return (
    <div className="space-y-6">
      {!schemaReady ? (
        <Alert className="border-amber-200 bg-amber-50 text-amber-900">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Kelulusan belum tersedia</AlertTitle>
          <AlertDescription>Pengaturan kelulusan belum tersedia di server. Penetapan lulus dinonaktifkan.</AlertDescription>
        </Alert>
      ) : null}
      {feedback ? (
        <Alert className={feedback.type === "error" ? "border-red-200 bg-red-50 text-red-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}>
          {feedback.type === "error" ? <AlertCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
          <AlertDescription>{feedback.message}</AlertDescription>
        </Alert>
      ) : null}

      {confirmation&&<ProgramDialog title="Tetapkan kelulusan?" busy={Boolean(processingEnrollmentId)} error={feedback?.type==='error'?feedback.message:null} onClose={()=>setConfirmation(null)}><p className="font-semibold">{confirmation.participants.display_name}</p><p className="text-sm mt-2">Nilai {confirmation.finalScore.toFixed(1)} · {confirmation.predicate}</p><div className="wizard-footer"><Button variant="outline" disabled={Boolean(processingEnrollmentId)} onClick={()=>setConfirmation(null)}>Batal</Button><Button disabled={Boolean(processingEnrollmentId)||hasChanges||loadError} onClick={()=>void finalizeGraduation(confirmation)}>{processingEnrollmentId?'Menyimpan…':'Tetapkan lulus'}</Button></div></ProgramDialog>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Peserta program", value: stats.total, icon: Users, className: "text-primary bg-primary/10" },
          { label: "Siap Diluluskan", value: stats.eligible, icon: ShieldCheck, className: "text-emerald-700 bg-emerald-50" },
          { label: "Perlu Tinjauan", value: stats.review, icon: AlertCircle, className: "text-amber-700 bg-amber-50" },
          { label: "Sudah Lulus", value: stats.graduated, icon: GraduationCap, className: "text-blue-700 bg-blue-50" },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="flex items-center gap-3 rounded-lg border bg-background p-4">
              <span className={`grid h-10 w-10 place-items-center rounded-md ${item.className}`}><Icon className="h-5 w-5" /></span>
              <span><strong className="block text-xl">{isLoading||loadError?'—':item.value}</strong><small className="text-muted-foreground">{item.label}</small></span>
            </div>
          );
        })}
      </div>

      {canManage ? <details className="program-criteria" open={!program.grading_rubric?.length}><summary>Kriteria &amp; predikat {hasChanges&&<span>Belum disimpan</span>}</summary>
      <div className="grid gap-6 xl:grid-cols-[340px_minmax(0,1fr)] mt-4">
        <Card>
          <CardHeader className="border-b">
            <CardTitle className="text-lg">Kriteria Kelayakan</CardTitle>
            <CardDescription>Syarat minimum sebelum peserta dapat ditetapkan lulus.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-5">
            <div className="space-y-2">
              <label className="text-sm font-semibold" htmlFor="graduation-min-score">Nilai akhir minimum</label>
              <Input id="graduation-min-score" type="number" min="0" max="100" value={settings.minimum_final_score} onChange={(event) => setSettings((current) => ({ ...current, minimum_final_score: Number(event.target.value) }))} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold" htmlFor="graduation-min-progress">Progres materi minimum (%)</label>
              <Input id="graduation-min-progress" type="number" min="0" max="100" value={settings.minimum_completion_percent} onChange={(event) => setSettings((current) => ({ ...current, minimum_completion_percent: Number(event.target.value) }))} />
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3">
              <input type="checkbox" className="mt-1" checked={settings.require_all_assessments_passed} onChange={(event) => setSettings((current) => ({ ...current, require_all_assessments_passed: event.target.checked }))} />
              <span><strong className="block text-sm">Semua evaluasi wajib lulus</strong><small className="text-muted-foreground">Passing grade setiap kuis/ujian ikut diperiksa.</small></span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3">
              <input type="checkbox" className="mt-1" checked={settings.require_payment_clearance} onChange={(event) => setSettings((current) => ({ ...current, require_payment_clearance: event.target.checked }))} />
              <span><strong className="block text-sm">Administrasi harus tuntas</strong><small className="text-muted-foreground">Status pembayaran menjadi syarat kelayakan.</small></span>
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-lg">Rubrik Predikat</CardTitle>
                <CardDescription>Rentang harus menutup nilai 0-100 tanpa tumpang tindih.</CardDescription>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => setRubric((current) => [...current, { min_score: 0, max_score: 0, label: "" }])}>
                <Plus className="mr-2 h-4 w-4" />
                Rentang
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 p-5">
            {rubric.map((item, index) => (
              <div key={index} className="program-rubric-row">
                <label className="space-y-1 text-xs font-semibold">Minimum<Input aria-label={`Minimum rentang ${index + 1}`} type="number" min="0" max="100" step="0.01" value={item.min_score} onChange={(event) => updateRubric(index, "min_score", event.target.value)} /></label>
                <label className="space-y-1 text-xs font-semibold">Maksimum<Input aria-label={`Maksimum rentang ${index + 1}`} type="number" min="0" max="100" step="0.01" value={item.max_score} onChange={(event) => updateRubric(index, "max_score", event.target.value)} /></label>
                <label className="space-y-1 text-xs font-semibold">Predikat<Input aria-label={`Predikat rentang ${index + 1}`} value={item.label} onChange={(event) => updateRubric(index, "label", event.target.value)} placeholder="Contoh: Mumtaz" /></label>
                <Button type="button" variant="ghost" className="h-9 w-9 p-0 text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setRubric((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Hapus rentang ${index + 1}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {validationErrors.length > 0 ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                {validationErrors.slice(0, 3).map((error) => <p key={error}>- {error}</p>)}
              </div>
            ) : (
              <p className="flex items-center gap-2 text-xs text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Rubrik valid dan mencakup seluruh nilai.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 flex justify-end">
        <Button type="button" onClick={() => void saveCriteria()} disabled={isSaving || !hasChanges || validationErrors.length > 0}>
          <Save className="mr-2 h-4 w-4" />
          {isSaving ? "Menyimpan..." : "Simpan Kriteria Kelulusan"}
        </Button>
      </div>

      </details> : <div className="program-panel"><h3>Kriteria kelulusan</h3><p className="mt-1 text-sm text-muted-foreground">Nilai minimum {settings.minimum_final_score} · Progres minimum {settings.minimum_completion_percent}%.</p></div>}
      {canManage && hasChanges && <p className="program-notice" role="status">Simpan kriteria sebelum menetapkan kelulusan.</p>}
      {canManage && program.feature_flags?.use_certificate && <div className="program-section-heading"><span className="text-sm">Penerbitan sertifikat mengikuti pemeriksaan kelayakan.</span><Button variant="outline" onClick={()=>navigate(`${basePath}/sertifikat/kelayakan?program=${program.id}`)}>Cek sertifikat</Button></div>}
      <Card>
        <CardHeader className="border-b">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg"><Award className="h-5 w-5 text-primary" /> Status kelulusan peserta</CardTitle>
              <CardDescription>Progres dan nilai dihitung dari aktivitas pembelajaran terbaru.</CardDescription>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadCandidates()} disabled={isLoading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} /> Muat Ulang
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" aria-label="Cari peserta kelulusan" className="pl-9" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Cari nama, nomor peserta, atau email" />
            </div>
            <div className="flex flex-wrap gap-2">
              {(["all", "eligible", "review", "graduated"] as const).map((status) => (
                <Button key={status} type="button" size="sm" aria-pressed={statusFilter === status} variant={statusFilter === status ? "default" : "outline"} onClick={() => setStatusFilter(status)}>
                  {{ all: "Semua", eligible: "Siap Lulus", review: "Perlu Tinjauan", graduated: "Lulus" }[status]}
                </Button>
              ))}
            </div>
          </div>

          <div className="table-wrap program-responsive-table program-graduation-table">
            <table className="data-table" aria-label="Kelayakan peserta">
              <thead>
                <tr>
                  <th scope="col">Peserta</th><th scope="col">Progres</th><th scope="col">Nilai &amp; predikat</th><th scope="col">Kelayakan</th>
                  {canManage && <th scope="col">Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr><td colSpan={canManage ? 5 : 4} className="px-4 py-12 text-center text-muted-foreground" role="status"><Loader2 className="mx-auto mb-2 h-6 w-6 motion-safe:animate-spin" aria-hidden="true" />Memuat antrean kelulusan…</td></tr>
                ) : loadError ? (
                  <tr><td colSpan={canManage ? 5 : 4} className="px-4 py-4"><Button variant="outline" onClick={() => void loadCandidates()}>Coba lagi</Button></td></tr>
                ) : pagedCandidates.length === 0 ? (
                  <tr><td colSpan={canManage ? 5 : 4} className="px-4 py-12 text-center text-muted-foreground">{candidates.length ? "Tidak ada peserta yang sesuai dengan pencarian." : "Belum ada peserta untuk ditinjau."}</td></tr>
                ) : pagedCandidates.map((candidate) => (
                  <tr key={candidate.id}>
                    <td data-label="Peserta">
                      <p className="font-semibold">{candidate.participants.display_name}</p>
                      <p className="text-xs text-muted-foreground">{candidate.enrollment_number}</p>
                    </td>
                    <td data-label="Progres">
                      <Progress value={candidate.completionPercent} className="w-20" aria-label={"Progres " + candidate.participants.display_name} />
                      <p className="mt-1 text-sm">{percentage(candidate.completionPercent)} selesai</p>
                    </td>
                    <td data-label="Nilai dan predikat">
                      <p className="font-semibold">{candidate.scoreAvailable ? candidate.finalScore.toFixed(2) : "Belum dinilai"}</p>
                      <p className="text-xs text-muted-foreground">{candidate.predicate}</p>
                    </td>
                    <td data-label="Kelayakan">
                      {candidate.graduated ? <Badge className="bg-blue-700">Lulus</Badge> :
                        candidate.eligible ? <Badge className="bg-emerald-700">Siap ditetapkan</Badge> : <>
                          <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-900">Perlu tinjauan</Badge>
                          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                            {candidate.pendingReasons.map((reason) => <li key={reason}>{reason}</li>)}
                          </ul>
                        </>}
                    </td>
                    {canManage && <td data-label="Aksi"><div className="program-workspace-actions">
                      <Button type="button" variant="outline" size="icon" onClick={() => navigate(`${basePath}/peserta/${candidate.participants.id}?${new URLSearchParams({ tab: "academic", returnTo })}`)}
                        aria-label={"Detail " + candidate.participants.display_name}><Eye size={16} /></Button>
                      {candidate.eligible && <Button type="button" size="sm" onClick={() => setConfirmation(candidate)}
                        disabled={!schemaReady || hasChanges || Boolean(processingEnrollmentId)}>Tetapkan lulus</Button>}
                    </div></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">Menampilkan {pagedCandidates.length} dari {filteredCandidates.length} peserta.</p>
            <nav className="program-workspace-actions" aria-label="Halaman kelulusan">
              <Button type="button" variant="outline" size="icon" aria-label="Halaman sebelumnya" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={isLoading || loadError || page === 1}><ChevronLeft size={16} /></Button>
              <span className="text-xs font-semibold" aria-live="polite">{page} / {totalPages}</span>
              <Button type="button" variant="outline" size="icon" aria-label="Halaman berikutnya" onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={isLoading || loadError || page >= totalPages}><ChevronRight size={16} /></Button>
            </nav>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
