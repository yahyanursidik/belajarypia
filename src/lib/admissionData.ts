import { supabase } from "./supabase";
import type {
  AdmissionForm,
  AdmissionProgram,
  ApplicationRow,
  GroupBucket,
} from "./admissionWorkspace";
export type AdmissionGroupClaim = { group_bucket: GroupBucket; group_index: number };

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
    readPages<ApplicationRow>((offset) =>
      supabase
        .from("applicant_program_choices")
        .select(
          "*,applicants!inner(id,full_name,email,phone,city,gender,birth_date,source_channel,status,submitted_at,created_at),programs(id,code,name,status,curriculum_model,feature_flags)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + 499)
        .abortSignal(signal),
    ),
  ]);
  return { programs, forms, applications };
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
