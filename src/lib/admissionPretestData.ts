import type { PretestReview, PublicPretest } from "./admissionPretest";
import { supabase } from "./supabase";

export function pretestBackendMissing(error: { code?: string } | null | undefined) {
  return error?.code === "PGRST202" || error?.code === "42883";
}

export async function loadPublicPretest(programId: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc("get_public_admission_pretest", { p_program_id: programId })
    .abortSignal(signal);
  if (error) throw error;
  return data as PublicPretest | null;
}

export async function pretestSubmissionReady(signal: AbortSignal) {
  const { data, error } = await supabase.functions.invoke<{ pretest_receipts?: boolean }>("submit-admission", {
    method: "GET", signal, timeout: 3000,
  });
  return !error && data?.pretest_receipts === true;
}

export async function managePretestAttempt(choiceId: string, action: "view" | "retry" | "receipt", options?: {
  expectedAt: string;
  reason?: string;
  hash?: string;
}, signal?: AbortSignal) {
  const query = supabase.rpc("admin_manage_admission_pretest_attempt", {
    p_choice_id: choiceId, p_action: action, p_expected_at: options?.expectedAt ?? null,
    p_reason: options?.reason ?? null, p_access_hash: options?.hash ?? null,
  });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw error;
  return data as PretestReview | null;
}
