import type {
  AdmissionCommitment,
  Applicant,
  ApplicantStatus,
  GroupSettings,
  RegistrationForm,
  RegistrationFormField,
} from "./admission.ts";
import {
  admissionSelectionStage,
  applicantStatusLabels,
  getRegistrationWindowState,
  normalizeGroupSettings,
  selectRegistrationForm,
} from "./admission.ts";
import { normalizeWhatsAppNumber } from "./contact.ts";
import { formatWibDateTime, inWibDateRange, validDateKey } from "./dateRange.ts";
import type { PretestSummary } from "./admissionPretest.ts";
export type AdmissionProgram = {
  id: string;
  code: string;
  name: string;
  status: string;
  curriculum_model: string;
  feature_flags: { use_direct_enrollment?: boolean };
};
export type ApplicationRow = {
  id: string;
  applicant_id: string;
  program_id: string;
  preferred_schedule: string | null;
  notes: string | null;
  created_at: string;
  review_status?: ApplicantStatus | null;
  review_updated_at?: string | null;
  participant_id?: string | null;
  enrollment_id?: string | null;
  selection_required?: boolean;
  selection_approved_at?: string | null;
  admission_pretest_assignments?: PretestSummary | null;
  applicants: Applicant;
  programs: AdmissionProgram | null;
};
export type AdmissionForm = RegistrationForm & {
  created_at: string;
};
export type AdmissionField = Pick<
  RegistrationFormField,
  | "field_key"
  | "label"
  | "field_type"
  | "is_required"
  | "options_json"
  | "order_no"
  | "help_text"
> & { id?: string };
export type FormDraft = {
  id: string | null;
  updated_at: string | null;
  title: string;
  description: string;
  status: RegistrationForm["status"];
  registration_open_at: string | null;
  registration_close_at: string | null;
  direct: boolean;
  selection_required: boolean;
  selection_instructions: string;
  commitment_required: boolean;
  commitment: AdmissionCommitment;
  fields: AdmissionField[];
  group_settings: GroupSettings;
};
export const admissionEditorSteps = ["Pengaturan", "Susun formulir", "Undangan grup", "Tinjau"] as const;
export type AdmissionEditorStep = 0 | 1 | 2 | 3;
export type GroupBucket = "general_groups" | "ikhwan_groups" | "akhwat_groups";
export const admissionGroupLabels: Record<GroupBucket, string> = {
  general_groups: "Grup umum",
  ikhwan_groups: "Grup ikhwan",
  akhwat_groups: "Grup akhwat",
};
export const admissionFieldLabels: Record<AdmissionField["field_type"], string> = {
  text: "Teks singkat",
  textarea: "Teks panjang",
  email: "Email",
  phone: "Telepon",
  select: "Pilihan",
  file: "Dokumen atau gambar",
  checkbox: "Kotak centang",
  google_drive: "Tautan Google Drive",
};

export function requiresConfiguredForm(fieldType: AdmissionField["field_type"]) {
  return fieldType === "checkbox" || fieldType === "google_drive";
}

export function configuredFormChanges(draft: FormDraft, saved: FormDraft) {
  if (draft.selection_required !== saved.selection_required ||
      draft.selection_instructions.trim() !== saved.selection_instructions.trim() ||
      draft.commitment_required !== saved.commitment_required) return true;
  if (draft.commitment_required && (
    draft.commitment.title.trim() !== saved.commitment.title.trim() ||
    draft.commitment.body.trim() !== saved.commitment.body.trim()
  )) return true;

  const existing = new Map(saved.fields.map((field) => [field.field_key, field]));
  return draft.fields.some((field) => {
    const previous = existing.get(field.field_key);
    return (requiresConfiguredForm(field.field_type) && field.field_type !== previous?.field_type) ||
      (!!field.help_text?.trim() && field.help_text.trim() !== (previous?.help_text ?? "").trim());
  });
}
export const admissionPlatformLabels: Record<GroupSettings["platform"], string> = {
  none: "Tanpa grup",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};
export function admissionGroupBuckets(groups: GroupSettings): GroupBucket[] {
  return groups.separated_gender ? ["ikhwan_groups", "akhwat_groups", "general_groups"] : ["general_groups"];
}
export const admissionStatusTone: Record<ApplicantStatus, string> = {
  draft: "slate",
  submitted: "blue",
  under_review: "violet",
  revision_requested: "amber",
  accepted: "emerald",
  accepted_next: "blue",
  rejected: "rose",
};
export const admissionWindowLabels = {
  draft: "Draf",
  upcoming: "Terjadwal",
  open: "Dibuka",
  closed: "Ditutup",
  archived: "Arsip",
  unconfigured: "Belum ada formulir",
  direct: "Daftar langsung",
  inactive: "Program nonaktif",
};
export const applicationStatus = (row: ApplicationRow): ApplicantStatus =>
  row.review_status ?? row.applicants.status;
export const pendingAdmission = (status: ApplicantStatus) =>
  ["submitted", "under_review", "revision_requested"].includes(status);
export const applicationSelectionStage = (row: ApplicationRow) =>
  admissionSelectionStage(applicationStatus(row), row.selection_required, row.selection_approved_at);
export const admissionSelectionFilters = {
  selection_pending: "Menunggu seleksi",
  selection_approved: "Lolos seleksi",
  with_pretest: "Semua dengan pre-test",
  next_group: "Rombel sesi berikutnya",
} as const;

export function admissionFollowUp(row: ApplicationRow) {
  const status = applicationStatus(row);
  if (status === "accepted_next") return "Siapkan penempatan sesi berikutnya";
  if (status === "rejected" && row.admission_pretest_assignments) return "Masukkan ke rombel sesi berikutnya";
  return null;
}

function matchesAdmissionStatus(row: ApplicationRow, status: string) {
  switch (status) {
    case "all": return true;
    case "pending": return pendingAdmission(applicationStatus(row));
    case "selection_pending": return applicationSelectionStage(row) === "pending";
    case "selection_approved": return applicationSelectionStage(row) === "approved";
    case "with_pretest": return !!row.admission_pretest_assignments;
    case "next_group": return !!admissionFollowUp(row);
    case "pretest_pending": return row.admission_pretest_assignments?.status === "pending" || row.admission_pretest_assignments?.status === "in_progress";
    case "pretest_submitted": return row.admission_pretest_assignments?.score != null;
    case "pretest_below_minimum": return row.admission_pretest_assignments?.status === "below_minimum";
    default: return applicationStatus(row) === status;
  }
}

export function admissionDateRange(start: string, end: string) {
  const from = validDateKey(start) ? start : "";
  const to = validDateKey(end) ? end : "";
  const error =
    from !== start || to !== end
      ? "Tanggal filter tidak valid. Pilih ulang tanggalnya."
      : from && to && from > to
        ? "Tanggal akhir harus sama dengan atau setelah tanggal awal."
        : "";
  return { from, to, error };
}
export function filterApplications(
  rows: ApplicationRow[],
  program: string,
  status: string,
  query: string,
  dates = admissionDateRange("", ""),
) {
  if (dates.error) return [];
  const search = query.trim().toLocaleLowerCase("id-ID");
  const phoneSearch = /^[+\d\s().-]+$/.test(search) ? normalizeWhatsAppNumber(search) : null;
  return rows.filter(
    (row) =>
      (program === "all" || row.program_id === program) &&
      inWibDateRange(row.created_at, dates.from, dates.to) &&
      matchesAdmissionStatus(row, status) &&
      (!search ||
        (phoneSearch && normalizeWhatsAppNumber(row.applicants.phone)?.includes(phoneSearch)) ||
        [
          row.applicants.full_name,
          row.applicants.email,
          row.applicants.phone,
          row.programs?.name,
          row.programs?.code,
        ]
          .join(" ")
          .toLocaleLowerCase("id-ID")
          .includes(search)),
  );
}

export function admissionCsvRows(rows: ApplicationRow[]) {
  return [
    ["Nama", "Email", "WhatsApp", "Program", "Status", "Masuk ke program (WIB)"],
    ...rows.map((row) => [
      row.applicants.full_name,
      row.applicants.email,
      row.applicants.phone,
      row.programs?.name ?? "",
      applicantStatusLabels[applicationStatus(row)],
      formatWibDateTime(row.created_at),
    ]),
  ];
}
export function summarizeApplications(rows: ApplicationRow[]) {
  return {
    total: rows.length,
    people: new Set(rows.map((row) => row.applicant_id)).size,
    pending: rows.filter((row) => pendingAdmission(applicationStatus(row)))
      .length,
    submitted: rows.filter((row) => applicationStatus(row) === "submitted")
      .length,
    under_review: rows.filter(
      (row) => applicationStatus(row) === "under_review",
    ).length,
    revision_requested: rows.filter(
      (row) => applicationStatus(row) === "revision_requested",
    ).length,
    accepted: rows.filter((row) => applicationStatus(row) === "accepted")
      .length,
    accepted_next: rows.filter((row) => applicationStatus(row) === "accepted_next").length,
    rejected: rows.filter((row) => applicationStatus(row) === "rejected")
      .length,
  };
}
export function latestProgramForms(forms: AdmissionForm[]) {
  const map = new Map<string, AdmissionForm>();
  for (const form of [...forms].sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
  )) {
    if (form.program_id && !map.has(form.program_id))
      map.set(form.program_id, form);
  }
  return map;
}
export function programAdmissionState(
  program: AdmissionProgram,
  form?: AdmissionForm,
  availableForms?: AdmissionForm[],
) {
  if (program.status !== "active") return "inactive";
  if (program.feature_flags?.use_direct_enrollment) return "direct";
  const publicForm = availableForms
    ? selectRegistrationForm(availableForms, program.id)
    : null;
  return publicForm
    ? getRegistrationWindowState(publicForm)
    : form
      ? getRegistrationWindowState(form)
      : "unconfigured";
}
export function programAdmissionPublication(program: AdmissionProgram, forms: AdmissionForm[], now = new Date()) {
  if (program.status !== "active") return { state: "inactive" as const, path: null, form: null };
  if (program.feature_flags?.use_direct_enrollment) {
    return { state: "direct" as const, path: `/katalog/${program.id}`, form: null };
  }
  const publicForm = selectRegistrationForm(forms, program.id, now);
  if (publicForm) {
    return {
      state: getRegistrationWindowState(publicForm, now),
      path: `/pendaftaran/${program.id}`,
      form: publicForm,
    };
  }
  const latest = latestProgramForms(forms).get(program.id);
  return { state: latest ? getRegistrationWindowState(latest, now) : "unconfigured" as const, path: null, form: null };
}
export function admissionPage(value: string | null) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}
export function draftFromForm(
  form: AdmissionForm | null,
  program: AdmissionProgram,
  fields: AdmissionField[],
): FormDraft {
  return {
    id: form?.id ?? null,
    updated_at: form?.updated_at ?? null,
    title: form?.title ?? `Pendaftaran ${program.name}`,
    description: form?.description ?? "",
    status: form?.status ?? "draft",
    registration_open_at: form?.registration_open_at ?? null,
    registration_close_at: form?.registration_close_at ?? null,
    direct: program.feature_flags?.use_direct_enrollment === true,
    selection_required: form?.selection_required === true,
    selection_instructions: form?.selection_instructions ?? "",
    commitment_required: !!form?.commitment,
    commitment: form?.commitment ?? { title: "Komitmen peserta", body: "" },
    fields,
    group_settings: normalizeGroupSettings(form?.group_settings),
  };
}
export function validHttpLink(value: string) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
function validateAdmissionSettings(draft: FormDraft, program: AdmissionProgram) {
  if (!draft.title.trim()) return "Judul formulir wajib diisi.";
  if (draft.title.length > 180) return "Judul formulir maksimal 180 karakter.";
  if (draft.description.length > 4000) return "Instruksi formulir maksimal 4.000 karakter.";
  if (draft.selection_instructions.length > 2000) return "Petunjuk seleksi maksimal 2.000 karakter.";
  if (draft.status === "active" && !draft.direct && program.status !== "active")
    return "Aktifkan program sebelum membuka formulir.";
  const open = draft.registration_open_at
      ? Date.parse(draft.registration_open_at)
      : null,
    close = draft.registration_close_at
      ? Date.parse(draft.registration_close_at)
      : null;
  if (
    (open !== null && !Number.isFinite(open)) ||
    (close !== null && !Number.isFinite(close))
  )
    return "Waktu pendaftaran tidak valid.";
  if (open !== null && close !== null && close <= open)
    return "Waktu tutup harus setelah waktu buka.";
  return null;
}

function validateAdmissionQuestions(draft: FormDraft) {
  if (draft.fields.length > 100) return "Satu formulir dapat memuat hingga 100 pertanyaan tambahan.";
  if (draft.commitment_required) {
    if (!draft.commitment.title.trim() || !draft.commitment.body.trim())
      return "Isi judul dan isi halaman komitmen.";
    if (draft.commitment.title.trim().length > 180 || draft.commitment.body.trim().length > 12000)
      return "Judul komitmen maksimal 180 karakter dan isinya maksimal 12.000 karakter.";
  }
  const keys = new Set<string>();
  for (const [index, field] of draft.fields.entries()) {
    if (!field.label.trim()) return `Isi judul pertanyaan ${index + 1}.`;
    if ((field.help_text?.length ?? 0) > 500) return `Petunjuk pertanyaan ${index + 1} maksimal 500 karakter.`;
    if (keys.has(field.field_key)) return "Pertanyaan memiliki kode yang sama.";
    keys.add(field.field_key);
    if (field.field_type === "select") {
      const options = (field.options_json ?? []).map((v) => v.trim());
      if (
        options.length < 2 ||
        options.some((v) => !v) ||
        new Set(options.map((v) => v.toLowerCase())).size !== options.length
      )
        return `Isi minimal dua pilihan berbeda untuk “${field.label}”.`;
    }
  }
  return null;
}

function validateAdmissionGroups(groups: GroupSettings) {
  if (Object.keys(admissionGroupLabels).some((bucket) => groups[bucket as GroupBucket].length > 100)) {
    return "Setiap jenis grup dapat memuat hingga 100 tautan.";
  }
  if (groups.platform !== "none") {
    let total = 0;
    for (const bucket of admissionGroupBuckets(groups)) {
      for (const [index, group] of groups[bucket].entries()) {
        total++;
        const label = `${admissionGroupLabels[bucket]} ${index + 1}`;
        if (!group.name.trim() || !validHttpLink(group.link.trim()))
          return `Lengkapi nama dan tautan HTTP/HTTPS untuk ${label.toLowerCase()}.`;
        if (
          group.click_limit !== null &&
          group.click_limit !== undefined &&
          (!Number.isSafeInteger(group.click_limit) || group.click_limit < 0 || group.click_limit > 999999999)
        )
          return `Batas pemakaian ${label.toLowerCase()} harus bilangan bulat 0 hingga 999.999.999.`;
      }
    }
    if (!total) return "Tambahkan tautan grup atau pilih Tanpa grup.";
  }
  return null;
}
export function findAdmissionDraftIssue(draft: FormDraft, program: AdmissionProgram, beforeStep: AdmissionEditorStep = 3) {
  const validators = [
    () => validateAdmissionSettings(draft, program),
    () => validateAdmissionQuestions(draft),
    () => validateAdmissionGroups(draft.group_settings),
  ];
  for (const step of [0, 1, 2] as const) {
    if (step >= beforeStep) break;
    const message = validators[step]();
    if (message) return { step, message };
  }
  return null;
}
export function validateAdmissionDraft(draft: FormDraft, program: AdmissionProgram) {
  return findAdmissionDraftIssue(draft, program)?.message ?? null;
}
export function admissionMutationError(error: unknown) {
  const e = error as { code?: string; message?: string };
  if (e.code === "PGRST202" || e.code === "42703")
    return "Pembaruan fitur pendaftaran belum tersedia di server.";
  if (e.code === "23505")
    return "Data sudah tercatat. Muat ulang sebelum melanjutkan.";
  if (e.code === "42501")
    return "Anda tidak memiliki akses untuk tindakan ini.";
  return e.message?.match(/^[A-Z]/) &&
    !e.message.includes("relation") &&
    !e.message.includes("schema")
    ? e.message
    : "Perubahan belum tersimpan. Coba lagi.";
}
export function confirmedAdmissionResult(
  data: unknown,
  requireEnrollment = false,
) {
  const value = data as {
    choice_id?: string;
    status?: string;
    participant_id?: string;
    enrollment_id?: string;
    enrollment_action?: string;
    account_linked?: boolean;
    review_updated_at?: string;
    selection_approved_at?: string | null;
  };
  if (!value?.choice_id || !value.status)
    throw new Error(
      "Server belum mengonfirmasi keputusan. Muat ulang sebelum mengulang.",
    );
  if (requireEnrollment && (!value.participant_id || !value.enrollment_id))
    throw new Error("Server belum mengonfirmasi peserta dan enrollment.");
  return value;
}
