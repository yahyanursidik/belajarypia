import { createClient } from "https://esm.sh/@supabase/supabase-js@2.118.0";

type AdmissionAnswer = {
  field_key?: string;
  form_field_key?: string;
  value_text?: string | null;
  value_json?: unknown;
};

type AdmissionSubmission = {
  p_program_id?: string;
  p_full_name?: string;
  p_email?: string;
  p_phone?: string;
  p_city?: string | null;
  p_gender?: string | null;
  p_birth_date?: string | null;
  p_answers?: AdmissionAnswer[];
  p_form_id?: string;
  p_form_updated_at?: string;
  p_commitment_accepted?: boolean;
  p_pretest_access_hash?: string | null;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method === "GET") {
    return json({ configured_forms: true, pretest_receipts: true });
  }

  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const body = (await request.json()) as AdmissionSubmission;
    if (!body.p_program_id || !body.p_full_name || !body.p_email || !body.p_phone) {
      return json({ error: "Data pendaftaran wajib belum lengkap." }, 400);
    }

    const answers = body.p_answers ?? [];
    if (!Array.isArray(answers)) {
      return json({ error: "Jawaban formulir tidak valid." }, 400);
    }
    const hasVersion = body.p_form_id !== undefined || body.p_form_updated_at !== undefined || body.p_commitment_accepted !== undefined;
    if (hasVersion && (
      typeof body.p_form_id !== "string" || !body.p_form_id ||
      typeof body.p_form_updated_at !== "string" || !body.p_form_updated_at ||
      typeof body.p_commitment_accepted !== "boolean"
    )) {
      return json({ error: "Buka ulang formulir untuk mengirim versi pendaftaran terbaru." }, 400);
    }
    const withPretest = Object.hasOwn(body, "p_pretest_access_hash");
    if (withPretest && body.p_pretest_access_hash !== null && (
      typeof body.p_pretest_access_hash !== "string" || !/^[a-f0-9]{64}$/.test(body.p_pretest_access_hash)
    )) {
      return json({ error: "Tautan pre-test tidak valid. Buka ulang formulir." }, 400);
    }

    const supabaseUrl = requiredEnv("SUPABASE_URL");
    const supabaseAnonKey = requiredEnv("SUPABASE_ANON_KEY");
    const authorization = request.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false },
      global: { headers: { Authorization: authorization } },
    });
    const {
      data: { user },
    } = await userClient.auth.getUser();

    const adminClient = createClient(supabaseUrl, requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false },
    });
    const args = {
      p_program_id: body.p_program_id,
      p_full_name: body.p_full_name,
      p_email: body.p_email,
      p_phone: body.p_phone,
      p_city: body.p_city ?? null,
      p_gender: body.p_gender ?? null,
      p_birth_date: body.p_birth_date ?? null,
      p_answers: answers.map((answer) => ({
        field_key: answer?.field_key ?? answer?.form_field_key,
        value_text: answer?.value_text,
        value_json: answer?.value_json,
      })),
      p_submitter_id: user?.id ?? null,
      p_submitter_email: user?.email ?? null,
    };
    const version = {
      p_form_id: body.p_form_id ?? null,
      p_form_updated_at: body.p_form_updated_at ?? null,
      p_commitment_accepted: body.p_commitment_accepted ?? false,
    };
    if (withPretest) {
      const { data, error } = await adminClient.rpc("submit_program_application_with_pretest", {
        ...args, ...version, p_pretest_access_hash: body.p_pretest_access_hash ?? null,
      });
      if (!error) return json(data);
      if (error.code !== "PGRST202") return json({ error: error.message }, 400);
    }

    const { data: applicantId, error: submissionError } = await adminClient.rpc("submit_program_application", {
      ...args, ...(hasVersion ? version : {}),
    });

    if (submissionError) {
      return json({ error: submissionError.message }, 400);
    }

    return json({ applicant_id: applicantId });
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : "Terjadi kesalahan pada layanan pendaftaran." },
      500,
    );
  }
});

function requiredEnv(key: string) {
  const value = Deno.env.get(key);
  if (!value) {
    throw new Error(`Missing env: ${key}`);
  }
  return value;
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}
