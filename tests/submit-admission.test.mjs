import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

const source = await readFile(
  new URL("../supabase/functions/submit-admission/index.ts", import.meta.url),
  "utf8",
);
const origin = "https://hub.ihsanuladab.or.id";
const endpoint = "https://example.test/functions/v1/submit-admission";
const submission = {
  p_program_id: "program-uji",
  p_full_name: "Pendaftar Uji",
  p_email: "pendaftar@example.test",
  p_phone: "+6281234567890",
};

async function loadFunction(pretestErrorCode = null) {
  let handle;
  const submissions = [];
  const env = {
    SUPABASE_URL: "https://example.test",
    SUPABASE_ANON_KEY: "anon-uji",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-uji",
  };
  const context = vm.createContext({
    Deno: {
      serve: (handler) => {
        handle = handler;
      },
      env: { get: (name) => env[name] },
    },
    Response,
  });
  const module = new vm.SourceTextModule(stripTypeScriptTypes(source), { context });
  await module.link(() => new vm.SyntheticModule(["createClient"], function () {
    this.setExport("createClient", () => ({
      auth: { getUser: async () => ({ data: { user: null } }) },
      rpc: async (name, args) => {
        const expected = Object.hasOwn(args, "p_pretest_access_hash") ? "submit_program_application_with_pretest" : "submit_program_application";
        assert.equal(name, expected);
        submissions.push(JSON.parse(JSON.stringify(args)));
        if (name === "submit_program_application_with_pretest" && pretestErrorCode) {
          return { error: { code: pretestErrorCode, message: "Penyimpanan belum dapat diproses." } };
        }
        return { data: expected === "submit_program_application_with_pretest"
          ? { applicant_id: "pendaftar-uji", pretest_choice_id: "pengajuan-uji" } : "pendaftar-uji" };
      },
    }));
  }, { context }));
  await module.evaluate();
  return { handle, submissions };
}

function submit(handle, body) {
  return handle(new Request(endpoint, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

test("preflight allows the public form headers without writing an application", async () => {
  const { handle, submissions } = await loadFunction();
  const headers = ["apikey", "authorization", "content-type", "x-client-info"];
  const response = await handle(new Request(endpoint, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": headers.join(", "),
    },
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.match(response.headers.get("access-control-allow-methods"), /\bPOST\b/);
  const allowed = response.headers.get("access-control-allow-headers").split(/,\s*/);
  assert.ok(headers.every((header) => allowed.includes(header)));
  assert.deepEqual(submissions, []);
});

test("the capability response confirms form support without reading or writing submissions", async () => {
  const { handle, submissions } = await loadFunction();
  const response = await handle(new Request(endpoint, { headers: { Origin: origin } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured_forms: true, pretest_receipts: true });
  assert.match(response.headers.get("access-control-allow-methods"), /\bGET\b/);
  assert.deepEqual(submissions, []);
});

test("submission without a challenge token sends the form answers to the database", async () => {
  const { handle, submissions } = await loadFunction();
  const response = await submit(handle, {
    ...submission,
    p_answers: [
      { form_field_key: "jadwal", value_text: "Sore", value_json: null },
      { field_key: "pilihan", value_json: ["Daring"] },
    ],
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { applicant_id: "pendaftar-uji" });
  assert.deepEqual(submissions[0].p_answers, [
    { field_key: "jadwal", value_text: "Sore", value_json: null },
    { field_key: "pilihan", value_json: ["Daring"] },
  ]);
});

test("missing required data and malformed answers leave the database untouched", async () => {
  const { handle, submissions } = await loadFunction();
  const malformed = await submit(handle, { ...submission, p_answers: {} });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: "Jawaban formulir tidak valid." });
  const incomplete = await submit(handle, {});
  assert.equal(incomplete.status, 400);
  assert.deepEqual(await incomplete.json(), { error: "Data pendaftaran wajib belum lengkap." });
  assert.deepEqual(submissions, []);
});

test("configured submissions forward the form version and actual checkbox values", async () => {
  const { handle, submissions } = await loadFunction();
  const response = await submit(handle, {
    ...submission,
    p_form_id: "form-uji",
    p_form_updated_at: "2026-12-07T10:00:00Z",
    p_commitment_accepted: true,
    p_answers: [{ field_key: "schedule", value_json: false }],
  });
  assert.equal(response.status, 200);
  assert.equal(submissions[0].p_form_id, "form-uji");
  assert.equal(submissions[0].p_form_updated_at, "2026-12-07T10:00:00Z");
  assert.equal(submissions[0].p_commitment_accepted, true);
  assert.equal(submissions[0].p_answers[0].value_json, false);
  assert.equal((await submit(handle, { ...submission, p_commitment_accepted: "true" })).status, 400);
  assert.equal(submissions.length, 1);
});

test("pre-test assignments return a choice ID and accept only a validated receipt digest", async () => {
  const { handle, submissions } = await loadFunction();
  const hash = "a".repeat(64);
  const response = await submit(handle, { ...submission, p_pretest_access_hash: hash });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { applicant_id: "pendaftar-uji", pretest_choice_id: "pengajuan-uji" });
  assert.equal(submissions[0].p_pretest_access_hash, hash);
  assert.equal(submissions[0].p_form_id, null);
  assert.equal((await submit(handle, { ...submission, p_pretest_access_hash: "tautan-palsu" })).status, 400);
  assert.equal(submissions.length, 1);
});

test("ordinary registration falls back only when the pre-test signature is absent", async () => {
  const legacy = await loadFunction("PGRST202");
  const response = await submit(legacy.handle, { ...submission, p_pretest_access_hash: "a".repeat(64) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { applicant_id: "pendaftar-uji" });
  assert.equal(legacy.submissions.length, 2);
  assert.equal(Object.hasOwn(legacy.submissions[1], "p_pretest_access_hash"), false);
  assert.equal(Object.hasOwn(legacy.submissions[1], "p_form_id"), false);
  const error = await loadFunction("P0001");
  assert.equal((await submit(error.handle, { ...submission, p_pretest_access_hash: null })).status, 400);
  assert.equal(error.submissions.length, 1);
});
