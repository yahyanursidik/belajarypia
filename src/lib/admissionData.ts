import { supabase } from "./supabase";
import { selectRegistrationForm } from "./admission";
import type { Program } from "./organization";
import type {
  AdmissionForm,
  AdmissionProgram,
  ApplicationRow,
  GroupBucket,
} from "./admissionWorkspace";
export type AdmissionGroupClaim = { group_bucket: GroupBucket; group_index: number };

export async function admissionConfigurationReady(forms: AdmissionForm[], signal: AbortSignal) {
  if (forms.length > 0) {
    if (!forms.some((form) => typeof form.selection_required === "boolean")) return false;
  } else {
    const { error } = await supabase.from("registration_forms").select("selection_required").limit(0).abortSignal(signal);
    if (error) return false;
  }
  const { data, error } = await supabase.functions.invoke<{ configured_forms?: boolean }>("submit-admission", {
    method: "GET", signal, timeout: 3000,
  });
  return !error && data?.configured_forms === true;
}

export async function loadPublicProgramAdmission(programId: string | undefined, signal: AbortSignal) {
  if (!programId || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(programId)) {
    return { program: null, form: null };
  }
  const [programResult, formResult] = await Promise.all([
    supabase.from("programs").select("*").eq("id", programId).eq("status", "active").abortSignal(signal).maybeSingle(),
    supabase.from("registration_forms").select("*").eq("status", "active")
      .or(`program_id.eq.${programId},program_id.is.null`).abortSignal(signal),
  ]);
  if (programResult.error) throw programResult.error;
  if (formResult.error) throw formResult.error;
  const program = programResult.data as Program | null;
  return {
    program,
    form: program ? selectRegistrationForm((formResult.data ?? []) as AdmissionForm[], programId) : null,
  };
}

export async function loadProgramAdmissionForms(programId: string, signal: AbortSignal) {
  const [programForms, globalForms] = await Promise.all([
    readPages<AdmissionForm>((offset) => supabase.from("registration_forms").select("*")
      .eq("program_id", programId).order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + 499).abortSignal(signal)),
    readPages<AdmissionForm>((offset) => supabase.from("registration_forms").select("*")
      .is("program_id", null).eq("status", "active").order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + 499).abortSignal(signal)),
  ]);
  return { programForms, globalForms };
}

export function loadAdmissionGroupClaims(formId: string, signal: AbortSignal) {
  return readPages<AdmissionGroupClaim>((offset) => supabase.from("registration_group_link_claims")
    .select("group_bucket,group_index").eq("form_id", formId)
    .order("id").range(offset, offset + 499).abortSignal(signal));
}
export async function loadAdmissionWorkspace(signal: AbortSignal) {
  const [programs, forms, applications] = await Promise.all([
    readPages<AdmissionProgram>((offset) =>
      supabase
        .from("programs")
        .select("id,code,name,status,curriculum_model,feature_flags")
        .order("name")
        .order("id")
        .range(offset, offset + 499)
        .abortSignal(signal),
    ),
    readPages<AdmissionForm>((offset) =>
      supabase
        .from("registration_forms")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + 499)
        .abortSignal(signal),
    ),
    loadAdmissionApplications(signal),
  ]);
  return { programs, forms, applications };
}

async function loadAdmissionApplications(signal: AbortSignal) {
  const choiceColumns = "id,applicant_id,program_id,preferred_schedule,notes,created_at,review_status,review_updated_at,participant_id,enrollment_id";
  const relations = "applicants!inner(id,full_name,email,phone,city,gender,birth_date,source_channel,status,submitted_at,created_at),programs(id,code,name,status,curriculum_model,feature_flags)";
  const read = (columns: string) => readPages<ApplicationRow>((offset) => supabase
    .from("applicant_program_choices").select(`${columns},${relations}`)
    .order("created_at", { ascending: false }).order("id")
    .range(offset, offset + 499).abortSignal(signal));
  const selectionColumns = `${choiceColumns},selection_required,selection_approved_at`;
  try {
    return await read(`${selectionColumns},admission_pretest_assignments(purpose,status,score)`);
  } catch (problem) {
    const code = (problem as { code?: string } | null)?.code;
    if (signal.aborted || !["PGRST200", "PGRST205", "42703", "PGRST204"].includes(code ?? "")) throw problem;
  }
  try {
    return await read(selectionColumns);
  } catch (problem) {
    const code = (problem as { code?: string } | null)?.code;
    if (signal.aborted || (code !== "42703" && code !== "PGRST204")) throw problem;
    return read(choiceColumns);
  }
}

async function readPages<T>(
  query: (
    offset: number,
  ) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
) {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await query(offset);
    if (error) throw error;
    rows.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < 500) return rows;
  }
}
