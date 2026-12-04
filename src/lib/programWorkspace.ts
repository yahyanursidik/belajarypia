import {
  mergeWithDefaultFeatureFlags,
  type MvpFeatureFlags,
  type Program,
} from "./organization.ts";
import type { Lesson, LessonVisibilityStatus, ProgramModule } from "./academic.ts";

export type ProgramSection =
  | "detail-program"
  | "silabus"
  | "kurikulum"
  | "bank-soal"
  | "pendaftaran"
  | "angkatan-kelas"
  | "peserta"
  | "kelulusan"
  | "report";
export const programGroups = [
  { key: "overview", label: "Ringkasan", sections: ["detail-program"] },
  {
    key: "learning",
    label: "Pembelajaran",
    sections: ["silabus", "kurikulum", "bank-soal"],
  },
  { key: "admission", label: "Pendaftaran", sections: ["pendaftaran"] },
  {
    key: "participants",
    label: "Peserta & kelas",
    sections: ["peserta", "angkatan-kelas"],
  },
  { key: "results", label: "Hasil belajar", sections: ["report", "kelulusan"] },
] as const;
export const programSectionLabels: Record<ProgramSection, string> = {
  "detail-program": "Ringkasan",
  silabus: "Silabus",
  kurikulum: "Materi & ujian",
  "bank-soal": "Bank soal",
  pendaftaran: "Pendaftaran",
  "angkatan-kelas": "Angkatan & kelas",
  peserta: "Peserta",
  kelulusan: "Kelulusan",
  report: "Laporan",
};
export const programSectionDescriptions: Record<Exclude<ProgramSection, "detail-program">, string> = {
  silabus: "Susun tujuan, cakupan materi, dan cara belajar yang ditampilkan kepada peserta.",
  kurikulum: "Susun tahapan, mata pelajaran, materi, dan evaluasi dalam urutan belajar.",
  "bank-soal": "Simpan butir soal yang dapat digunakan kembali pada kuis dan ujian program.",
  pendaftaran: "Atur periode, pertanyaan, dan undangan grup untuk calon peserta.",
  "angkatan-kelas": "Susun angkatan dan kelas sebelum menempatkan peserta ke kelas atau halaqah.",
  peserta: "Temukan peserta, atur penempatan, dan buka riwayat akademiknya.",
  kelulusan: "Tinjau kriteria dan hasil belajar peserta sebelum menetapkan kelulusan.",
  report: "Pantau penyelesaian materi dan nilai evaluasi peserta dalam program ini.",
};
export const programStatusLabels = {
  active: "Aktif",
  draft: "Draf",
  archived: "Diarsipkan",
};
export function programDirectoryPath(
  basePath: string,
  requested: string | null,
) {
  const root = basePath === "/teacher/kelas" ? basePath : `${basePath}/program`;
  return requested === root || requested?.startsWith(`${root}?`)
    ? requested
    : root;
}
export function programReviewReturnPath(requested: string | null | undefined) {
  return requested === "/system/konten" || requested?.startsWith("/system/konten?")
    ? requested
    : undefined;
}
export function programSectionPath(
  basePath: string,
  id: string,
  section: ProgramSection,
  returnTo?: string,
  reviewReturn?: string,
) {
  const query = new URLSearchParams();
  const directory = programDirectoryPath(basePath, returnTo ?? null);
  if (directory !== programDirectoryPath(basePath, null)) query.set("returnTo", directory);
  const review = basePath === "/system" ? programReviewReturnPath(reviewReturn) : undefined;
  if (review) query.set("reviewReturn", review);
  return `${basePath}/program/${id}/${section}${query.size ? `?${query}` : ""}`;
}
export function programCurriculumReturnPath(basePath: string, programId: string, requested?: string | null) {
  const curriculumPath = programSectionPath(basePath, programId, "kurikulum");
  return requested === curriculumPath || requested?.startsWith(`${curriculumPath}?`)
    ? requested
    : curriculumPath;
}

export function programAdmissionReturnPath(basePath: string, programId: string, requested?: string | null) {
  const admissionPath = programSectionPath(basePath, programId, "pendaftaran");
  return requested === admissionPath || requested?.startsWith(`${admissionPath}?`) ? requested : admissionPath;
}

export function programAdmissionReviewPath(basePath: string, programId: string, returnTo: string) {
  const params = new URLSearchParams({ tab: "review", program: programId, returnTo: programAdmissionReturnPath(basePath, programId, returnTo) });
  return `${basePath}/pendaftaran?${params}`;
}

export function programRosterReturnPath(
  basePath: string,
  requested: string | null,
  enrolledProgramIds?: readonly string[],
) {
  const prefix = `${basePath}/program/`;
  if (!requested?.startsWith(prefix)) return undefined;
  const match = requested.slice(prefix.length).split("?")[0].match(/^([\w-]+)\/(peserta|report|kelulusan)$/);
  if (!match || (enrolledProgramIds && !enrolledProgramIds.includes(match[1]))) return undefined;
  return requested;
}

export type ProgramCurriculumModule = { module: ProgramModule; lessons: Lesson[] };
export function filterProgramCurriculum(
  modules: ProgramCurriculumModule[],
  search: string,
  status: LessonVisibilityStatus | "all",
  level = "all",
) {
  const query = search.trim().toLocaleLowerCase("id-ID");
  const scoped = level === "all" ? modules : modules.filter(({ module }) =>
    level === "unassigned" ? !module.level_id : module.level_id === level,
  );
  if (!query && status === "all") return scoped;
  return scoped.flatMap(({ module, lessons }) => {
    const moduleMatches = [module.code, module.title, module.levels?.name]
      .join(" ").toLocaleLowerCase("id-ID").includes(query);
    const matches = lessons.filter((lesson) =>
      (status === "all" || lesson.visibility_status === status) &&
      (moduleMatches || `${lesson.code} ${lesson.title}`.toLocaleLowerCase("id-ID").includes(query)),
    );
    return matches.length || (status === "all" && moduleMatches)
      ? [{ module, lessons: matches }]
      : [];
  });
}
export function suggestProgramModuleCode(title: string, modules: Pick<ProgramModule, "code">[]) {
  const prefix = title.trim().normalize("NFKD").replace(/\p{Mark}/gu, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24).replace(/-$/, "") || "MP";
  const used = new Set(modules.map((module) => module.code.trim().toUpperCase()));
  let code = prefix;
  for (let suffix = 2; used.has(code); suffix++) code = `${prefix}-${suffix}`;
  return code;
}
export function programModelLabel(model: string) {
  return model === "angkatan"
    ? "Terjadwal"
    : model === "mandiri"
      ? "Mandiri"
      : model;
}
export function normalizeProgramFlags(
  flags?: Partial<MvpFeatureFlags> | null,
): MvpFeatureFlags {
  const merged = mergeWithDefaultFeatureFlags(flags);
  const paymentType =
    flags?.payment_type ?? (flags?.use_payment ? "spp" : "free");
  return {
    ...merged,
    payment_type: paymentType,
    use_payment: paymentType === "spp",
    payment_amount:
      paymentType === "free" ? 0 : Number(merged.payment_amount ?? 0),
  };
}
export type ProgramSetupSummary = {
  modules: number;
  lessons: number;
  publishedLessons: number;
  draftLessons: number;
  quizLessons: number;
  batches: number;
  classes: number;
  halaqahs: number;
  questionBanks: number;
  participants: number;
};
export function programSetupItems(
  program: Program,
  summary: ProgramSetupSummary,
) {
  return [
    {
      key: "profile",
      label: "Profil program",
      done: Boolean(program.description?.trim()),
      section: "detail-program" as ProgramSection,
    },
    {
      key: "syllabus",
      label: "Silabus",
      done: Boolean(program.syllabus?.trim()),
      section: "silabus" as ProgramSection,
    },
    {
      key: "curriculum",
      label: "Mata pelajaran",
      done: summary.modules > 0,
      section: "kurikulum" as ProgramSection,
    },
    {
      key: "lessons",
      label: "Materi pertama terbit",
      done: summary.publishedLessons > 0,
      section: "kurikulum" as ProgramSection,
    },
    ...(program.curriculum_model === "angkatan"
      ? [
          {
            key: "classes",
            label: "Angkatan & kelas",
            done: summary.batches > 0 && summary.classes > 0,
            section: "angkatan-kelas" as ProgramSection,
          },
        ]
      : []),
    {
      key: "graduation",
      label: "Kriteria kelulusan",
      done: Boolean(program.grading_rubric?.length),
      section: "kelulusan" as ProgramSection,
    },
  ];
}
export function validProgramPage(value: string | null) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 ? page : 1;
}
export function validateLessonSettings(input: {
  title: string;
  module_id: string;
  lesson_type: string;
  release_at: string;
  external_url: string;
  passing_grade: string;
  duration_minutes: string;
  max_attempts: string;
  randomized_questions_count: string;
  max_tab_switches: string;
  order_no: string;
}) {
  if (!input.title.trim() || !input.module_id)
    return "Isi judul dan pilih mata pelajaran.";
  if (
    input.release_at &&
    !Number.isFinite(new Date(input.release_at).getTime())
  )
    return "Waktu rilis tidak valid.";
  if (
    input.lesson_type === "live_session" &&
    (!input.release_at || !isHttpUrl(input.external_url))
  )
    return "Isi waktu mulai dan tautan pertemuan yang valid.";
  if (
    input.passing_grade &&
    (!Number.isFinite(Number(input.passing_grade)) ||
      Number(input.passing_grade) < 0 ||
      Number(input.passing_grade) > 100)
  )
    return "Nilai kelulusan harus antara 0–100.";
  for (const [label, value, min] of [
    ["Durasi", input.duration_minutes, 1],
    ["Percobaan", input.max_attempts, 1],
    ["Jumlah soal acak", input.randomized_questions_count, 0],
    ["Toleransi pindah tab", input.max_tab_switches, 0],
    ["Urutan", input.order_no, 0],
  ] as const) {
    if (value && (!Number.isSafeInteger(Number(value)) || Number(value) < min))
      return `${label} harus berupa bilangan bulat minimal ${min}.`;
  }
  return null;
}
export function isHttpUrl(value: string) {
  try {
    return ["https:", "http:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
export function validateProgramUpload(file: {
  name: string;
  type: string;
  size: number;
}) {
  if (
    file.type.startsWith("audio/") ||
    file.type.startsWith("video/") ||
    !/\.(pdf|docx|xlsx|pptx|jpg|jpeg|png|webp)$/i.test(file.name)
  )
    return "Gunakan PDF, DOCX, XLSX, PPTX, JPG, PNG, atau WebP.";
  return file.size > 20 * 1024 * 1024 ? "Ukuran file maksimal 20 MB." : null;
}
