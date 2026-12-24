import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const actor = id(1),
  account = id(2),
  person = id(3),
  program = id(4),
  otherProgram = id(5),
  applicant = id(6),
  choice = id(7),
  otherChoice = id(8),
  batch = id(9),
  group = id(10),
  halaqah = id(11);
async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of [
    "fixtures/participant-sql-schema.sql",
    "fixtures/admission-sql-schema.sql",
    "../supabase/migrations/202610310002_preserve_participant_enrollment.sql",
    "../supabase/migrations/202610310004_enrollment_placement.sql",
    "../supabase/migrations/202610310005_admission_review.sql",
    "../supabase/migrations/202610310006_atomic_admission_forms.sql",
    "../supabase/migrations/202610310007_owned_admission_status.sql",
    "../supabase/migrations/202612070001_admission_selection_and_commitments.sql",
    "../supabase/migrations/202612070002_admission_pretests.sql",
    "../supabase/migrations/202612070003_admission_pretest_results.sql",
    "../supabase/migrations/202612070004_admission_pretest_question_capacity.sql",
    "../supabase/migrations/202612110001_admission_pretest_autosave.sql",
    "../supabase/migrations/202612110002_admission_next_session.sql",
  ])
    await db.exec(await readFile(new URL(file, import.meta.url), "utf8"));
  await db.query(
    "insert into auth.users(id,email) values($1,'admin@example.test'),($2,'learner@example.test')",
    [actor, account],
  );
  await db.query(
    "insert into participants(id,user_id,global_participant_number,display_name) values($1,$2,'NIS-KEEP','Nama sama')",
    [person, account],
  );
  await db.query(
    "insert into programs(id,code) values($1,'TAHSIN'),($2,'OTHER')",
    [program, otherProgram],
  );
  await db.query(
    "insert into applicants(id,full_name,email,phone) values($1,'Nama sama','learner@example.test','081234567890')",
    [applicant],
  );
  await db.query(
    "insert into applicant_program_choices(id,applicant_id,program_id) values($1,$2,$3),($4,$2,$5)",
    [choice, applicant, program, otherChoice, otherProgram],
  );
  await db.exec(
    `set test.actor='${actor}';set test.role='admin';set test.program='${program}';`,
  );
  return db;
}
const review = async (
  db,
  status,
  notes = "Catatan",
  expected = "submitted",
  updated = null,
) =>
  (
    await db.query(
      "select admin_review_application($1,$2,$3,$4,$5) as result",
      [choice, status, notes, expected, updated],
    )
  ).rows[0].result;
const accept = async (db, period = null, cl = null, hl = null) =>
  (
    await db.query(
      "select admin_accept_application($1,'Diperiksa','submitted',null,$2,$3,$4) as result",
      [choice, period, cl, hl],
    )
  ).rows[0].result;
const payload = {
  title: "Pendaftaran",
  description: "",
  status: "active",
  direct: false,
  registration_open_at: null,
  registration_close_at: null,
  group_settings: {
    platform: "none",
    separated_gender: false,
    general_groups: [],
    ikhwan_groups: [],
    akhwat_groups: [],
  },
};
const saveForm = async (
  db,
  form = null,
  updated = null,
  body = payload,
  fields = [],
) =>
  (
    await db.query(
      "select admin_save_admission_form($1,$2,$3,$4,$5) as result",
      [program, form, updated, JSON.stringify(body), JSON.stringify(fields)],
    )
  ).rows[0].result;
test("review affects one choice only and rejects stale changes and nonadmins", async (t) => {
  const db = await fixture(t);
  const result = await review(db, "revision_requested", "Periksa dokumen");
  assert.equal(result.status, "revision_requested");
  assert.equal(
    (
      await db.query(
        "select review_status from applicant_program_choices where id=$1",
        [otherChoice],
      )
    ).rows[0].review_status,
    "submitted",
  );
  await assert.rejects(() => review(db, "rejected"), /sudah berubah/);
  await db.exec("set test.role='participant';");
  await assert.rejects(() => review(db, "under_review"), /administrator/);
});
test("acceptance preserves hold/completed/cancelled placements and retries are idempotent", async (t) => {
  const db = await fixture(t);
  for (const state of ["hold", "completed", "cancelled"]) {
    await db.query(
      "insert into enrollments(participant_id,program_id,enrollment_status,class_id,enrollment_number) values($1,$2,$3,$4,$5) on conflict(participant_id,program_id) do update set enrollment_status=$3",
      [person, program, state, id(90), "KEEP"],
    );
    await db.query(
      "update applicant_program_choices set review_status='submitted',participant_id=null,enrollment_id=null,review_updated_at=null where id=$1",
      [choice],
    );
    const result = await accept(db);
    assert.equal(result.enrollment_action, "unchanged");
    const row = (await db.query("select * from enrollments")).rows[0];
    assert.equal(row.enrollment_status, state);
    assert.equal(row.class_id, id(90));
    assert.equal(row.enrollment_number, "KEEP");
    assert.equal((await accept(db)).enrollment_action, "unchanged");
  }
  assert.equal(
    (await db.query("select count(*)::int count from enrollments")).rows[0]
      .count,
    1,
  );
});
test("same name with different email creates a separate identity, and active program/scope are required", async (t) => {
  const db = await fixture(t);
  await db.exec("update applicants set email='different@example.test';");
  const result = await accept(db);
  assert.notEqual(result.participant_id, person);
  assert.equal(result.account_linked, false);
  assert.equal(
    (await db.query("select count(*)::int count from participants")).rows[0]
      .count,
    2,
  );
  await db.exec(`set test.program='${otherProgram}';`);
  await assert.rejects(() => accept(db), /cakupan/);
});
test("full class or invalid hierarchy rolls back participant, enrollment, decision and notes", async (t) => {
  const db = await fixture(t);
  await db.exec("update applicants set email='new@example.test';");
  await db.query("insert into batches(id,program_id) values($1,$2)", [
    batch,
    program,
  ]);
  await db.query(
    "insert into classes(id,program_id,batch_id,capacity) values($1,$2,$3,0)",
    [group, program, batch],
  );
  await assert.rejects(() => accept(db, batch, group), /Kapasitas kelas/);
  assert.equal(
    (await db.query("select count(*)::int count from participants")).rows[0]
      .count,
    1,
  );
  assert.equal(
    (await db.query("select count(*)::int count from enrollments")).rows[0]
      .count,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select review_status from applicant_program_choices where id=$1",
        [choice],
      )
    ).rows[0].review_status,
    "submitted",
  );
});
test("form saves atomically, checks version, blocks foreign question IDs and rolls back failed audit", async (t) => {
  const db = await fixture(t);
  const field = {
    field_key: "goal",
    label: "Tujuan",
    field_type: "text",
    is_required: true,
  };
  const first = await saveForm(db, null, null, payload, [field]);
  assert.ok(first.form_id);
  const question = (await db.query("select * from registration_form_fields"))
    .rows[0];
  await assert.rejects(
    () => saveForm(db, first.form_id, null, payload, [field]),
    /sudah berubah/,
  );
  await assert.rejects(
    () =>
      saveForm(db, first.form_id, first.updated_at, payload, [
        { ...field, id: id(99) },
      ]),
    /bukan milik/,
  );
  await db.exec(
    "create function fail_admission_audit() returns trigger language plpgsql as $$ begin raise exception 'audit failed';end;$$;create trigger fail_audit before insert on audit_logs for each row execute function fail_admission_audit();",
  );
  await assert.rejects(
    () =>
      saveForm(
        db,
        first.form_id,
        first.updated_at,
        { ...payload, title: "Harus rollback" },
        [{ ...field, id: question.id, label: "Diubah" }],
      ),
    /audit failed/,
  );
  assert.equal(
    (await db.query("select title from registration_forms")).rows[0].title,
    payload.title,
  );
  assert.equal(
    (await db.query("select label from registration_form_fields")).rows[0]
      .label,
    "Tujuan",
  );
});
test("claimed group positions remain stable; duplicate choices, reversed dates, and anonymous mutations are rejected", async (t) => {
  const db = await fixture(t);
  const body = {
    ...payload,
    group_settings: {
      ...payload.group_settings,
      platform: "whatsapp",
      general_groups: [
        { name: "Grup", link: "https://example.test/group", click_limit: 1 },
      ],
    },
  };
  const form = await saveForm(db, null, null, body);
  await db.query(
    "insert into registration_group_link_claims(form_id,group_bucket,group_index,applicant_id) values($1,'general_groups',0,$2)",
    [form.form_id, applicant],
  );
  await assert.rejects(
    () =>
      saveForm(db, form.form_id, form.updated_at, {
        ...body,
        group_settings: { ...body.group_settings, general_groups: [] },
      }),
    /Tambahkan tautan|sudah dipakai/,
  );
  await assert.rejects(
    () =>
      saveForm(db, form.form_id, form.updated_at, {
        ...body,
        registration_open_at: "2026-11-02",
        registration_close_at: "2026-11-01",
      }),
    /setelah/,
  );
  const privileges = await db.query(
    "select has_function_privilege('anon','public.admin_save_admission_form(uuid,uuid,timestamptz,jsonb,jsonb)','EXECUTE') allowed",
  );
  assert.equal(privileges.rows[0].allowed, false);
});

test("public lookup uses per-program decisions and full phone, and a rejected choice can submit again without changing another choice", async (t) => {
  const db = await fixture(t);
  await review(db, "rejected", "Belum sesuai");
  const lookup = await db.query(
    "select * from check_applicant_status('learner@example.test','+6281234567890')",
  );
  assert.equal(lookup.rows.length, 2);
  assert.ok(lookup.rows.some((row) => row.status === "rejected"));
  assert.ok(lookup.rows.some((row) => row.status === "submitted"));
  assert.equal(
    (
      await db.query(
        "select * from check_applicant_status('learner@example.test','34567890')",
      )
    ).rows.length,
    0,
  );
  await saveForm(db);
  const again = await db.query(
    "select submit_program_application($1,'Nama sama','learner@example.test','081234567890',null,null,null,'[]',null,null) as id",
    [program],
  );
  assert.ok(again.rows[0].id);
  await assert.rejects(
    () =>
      db.query(
        "select submit_program_application($1,'Nama sama','learner@example.test','081234567890',null,null,null,'[]',null,null)",
        [program],
      ),
    /sudah tercatat/,
  );
});
test("direct admission mode saves as a draft and preserves unrelated program flags", async (t) => {
  const db = await fixture(t);
  await db.exec(
    "update programs set feature_flags='{\"use_certificate\":true}'::jsonb",
  );
  const first = await saveForm(db, null, null, { ...payload, direct: true });
  assert.equal(first.status, "draft");
  const row = (
    await db.query("select feature_flags from programs where id=$1", [program])
  ).rows[0];
  assert.equal(row.feature_flags.use_certificate, true);
  assert.equal(row.feature_flags.use_direct_enrollment, true);
});

test("new enrollment receives the selected hierarchy, onboarding and audit in one transaction without creating an Auth account", async (t) => {
  const db = await fixture(t);
  await db.exec("update applicants set email='new-placement@example.test';");
  await db.query("insert into batches(id,program_id) values($1,$2)", [
    batch,
    program,
  ]);
  await db.query(
    "insert into classes(id,program_id,batch_id,capacity) values($1,$2,$3,2)",
    [group, program, batch],
  );
  await db.query("insert into halaqahs(id,class_id,capacity) values($1,$2,2)", [
    halaqah,
    group,
  ]);
  const result = await accept(db, batch, group, halaqah);
  assert.equal(result.enrollment_action, "created");
  const row = (
    await db.query("select * from enrollments where id=$1", [
      result.enrollment_id,
    ])
  ).rows[0];
  assert.equal(row.batch_id, batch);
  assert.equal(row.class_id, group);
  assert.equal(row.halaqah_id, halaqah);
  assert.equal(
    (await db.query("select count(*)::int count from onboarding_progresses"))
      .rows[0].count,
    1,
  );
  assert.equal(
    (await db.query("select count(*)::int count from auth.users")).rows[0]
      .count,
    2,
  );
});

test("signed-in registration lookup follows choice decisions and cannot inspect another account", async (t) => {
  const db = await fixture(t);
  await review(db, "rejected", "Tidak sesuai");
  await db.exec(`set test.actor='${account}';set test.role='participant';`);
  const own = (
    await db.query("select * from check_user_program_registration($1,$2,$3)", [
      account,
      "learner@example.test",
      program,
    ])
  ).rows[0];
  assert.equal(own.already_applied, false);
  const otherProgramStatus = (
    await db.query("select * from check_user_program_registration($1,$2,$3)", [
      account,
      "learner@example.test",
      otherProgram,
    ])
  ).rows[0];
  assert.equal(otherProgramStatus.application_status, "submitted");
  await assert.rejects(
    () =>
      db.query("select * from check_user_program_registration($1,$2,$3)", [
        actor,
        "admin@example.test",
        program,
      ]),
    /akun Anda sendiri/,
  );
});

const submitConfiguredForm = (db, form, answers, acceptedCommitment = true) =>
  db.query(
    `select submit_program_application($1,'Pendaftar Uji','pendaftar@example.test','081299998888',
       null,'Perempuan',null,$2,null,null,$3,$4,$5) as applicant_id`,
    [program, JSON.stringify(answers), form.form_id, form.updated_at, acceptedCommitment],
  );

test("published custom fields validate consent, Drive URLs and checkboxes and preserve the submitted version", async (t) => {
  const db = await fixture(t);
  const commitment = { title: "Komitmen kelas", body: "Hadir pada jadwal belajar. Beri kabar jika berhalangan." };
  const questions = [
    { field_key: "motivation", label: "Motivasi mengikuti program", field_type: "textarea", is_required: true },
    { field_key: "schedule", label: "Saya dapat mengikuti jadwal", field_type: "checkbox", is_required: true },
    { field_key: "portfolio", label: "Portofolio", field_type: "google_drive", is_required: true, help_text: "Tempel tautan berbagi." },
  ];
  const answers = [
    { field_key: "motivation", value_text: "Saya ingin berlatih setiap pekan." },
    { field_key: "schedule", value_json: true },
    { field_key: "portfolio", value_text: "https://drive.google.com/file/d/example-test/view" },
  ];
  const form = await saveForm(db, null, null, { ...payload, commitment }, questions);
  await db.exec("set test.actor='';");
  await assert.rejects(() => submitConfiguredForm(db, form, answers, false), /setujui komitmen/);
  await assert.rejects(
    () => submitConfiguredForm(db, { ...form, updated_at: "2025-01-01T00:00:00Z" }, answers),
    /Formulir telah diperbarui/,
  );
  await assert.rejects(
    () => submitConfiguredForm(db, form, [answers[0], { ...answers[1], value_json: false }, answers[2]]),
    /Centang/,
  );
  await assert.rejects(
    () => submitConfiguredForm(db, form, [answers[0], answers[1], { ...answers[2], value_text: "https://example.test/portfolio" }]),
    /Google Drive/,
  );
  assert.equal((await db.query("select count(*)::int as total from applicants")).rows[0].total, 1);
  const { rows: [saved] } = await submitConfiguredForm(db, form, answers);
  await db.exec(`set test.actor='${actor}';`);
  await saveForm(db, form.form_id, form.updated_at, { ...payload, commitment: { ...commitment, body: "Komitmen baru." } }, []);
  const entry = (await db.query(
    "select commitment_agreement from applicant_program_choices where applicant_id=$1", [saved.applicant_id],
  )).rows[0].commitment_agreement;
  assert.equal(entry.body, commitment.body);
  assert.ok(entry.agreed_at);
  const stored = (await db.query(
    "select value_text, value_json, question_snapshot from applicant_answers where applicant_id=$1 order by (question_snapshot->>'order_no')::int",
    [saved.applicant_id],
  )).rows;
  assert.equal(stored[0].question_snapshot.label, questions[0].label);
  assert.equal(stored[1].value_json, true);
  assert.equal(stored[2].value_text, answers[2].value_text);
});

test("a selection decision is scoped and required before enrollment, even after form settings change", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db, null, null, {
    ...payload,
    selection_required: true,
    selection_instructions: "Siapkan portofolio.",
  });
  await db.exec("set test.actor='';");
  const { rows: [saved] } = await submitConfiguredForm(db, form, [], false);
  await db.exec(`set test.actor='${actor}';`);
  const entry = (await db.query(
    "select id,selection_required,selection_instructions from applicant_program_choices where applicant_id=$1",
    [saved.applicant_id],
  )).rows[0];
  assert.equal(entry.selection_required, true);
  assert.equal(entry.selection_instructions, "Siapkan portofolio.");
  await saveForm(db, form.form_id, form.updated_at, { ...payload, selection_required: false });
  const approve = (status, updated) => db.query(
    "select admin_approve_admission_selection($1,'Portofolio sesuai',$2,$3) as result",
    [entry.id, status, updated],
  );
  const enroll = (status, updated) => db.query(
    "select admin_accept_application($1,'Diterima',$2,$3) as result", [entry.id, status, updated],
  );
  await assert.rejects(() => enroll("submitted", null), /Luluskan tahap seleksi/);
  assert.equal((await db.query("select count(*)::int as total from enrollments")).rows[0].total, 0);
  await db.exec(`set test.program='${otherProgram}';`);
  await assert.rejects(() => approve("submitted", null), /cakupan/);
  await db.exec(`set test.program='${program}';`);
  const first = (await approve("submitted", null)).rows[0].result;
  assert.ok(first.selection_approved_at);
  const publicStatus = (await db.query("select * from check_applicant_status('pendaftar@example.test','081299998888')")).rows[0];
  assert.equal(publicStatus.status, "under_review");
  assert.ok(publicStatus.selection_approved_at);
  const revision = (await db.query(
    "select admin_review_application($1,'revision_requested','Perbaiki portofolio','under_review',$2) as result",
    [entry.id, first.review_updated_at],
  )).rows[0].result;
  await assert.rejects(() => enroll("revision_requested", revision.review_updated_at), /Luluskan tahap seleksi/);
  const second = (await approve("revision_requested", revision.review_updated_at)).rows[0].result;
  const accepted = (await enroll("under_review", second.review_updated_at)).rows[0].result;
  assert.equal(accepted.status, "accepted");
  assert.ok(accepted.enrollment_id);
});

const pretestConfig = {
  title: "Uji pengetahuan awal",
  instructions: "Pilih satu jawaban per soal.",
  purpose: "selection",
  passing_score: 75,
  questions: [
    { prompt: "Soal pertama", topic: "Dasar", options: ["Benar", "Salah"], correct: 0, points: 3 },
    { prompt: "Soal kedua", topic: "Lanjutan", options: ["Salah", "Benar"], correct: 1, points: 1 },
  ],
};
const receiptHash = (key) => createHash("sha256").update(key).digest("hex");
const guestKey = "a".repeat(64);
const setActor = (db, user = actor, role = "admin", scope = program) =>
  db.exec(`set test.actor='${user}';set test.role='${role}';set test.program='${scope}';`);
const publishPretest = async (db, config = pretestConfig, previous = null) => (
  await db.query("select admin_publish_admission_pretest($1,$2,$3,$4) as result",
    [program, previous?.id ?? null, previous?.retired_at ?? null, config ? JSON.stringify(config) : null])
).rows[0].result;
const submitWithPretest = async (db, form, email, key = null, owner = null) => (
  await db.query(`select submit_program_application_with_pretest($1,'Nama sama',$2,'081234567890',
    null,'male',null,'[]',$3,$4,$5,$6,false,$7) as result`,
    [program, email, owner, owner ? email : null, form.form_id, form.updated_at, key ? receiptHash(key) : null])
).rows[0].result;
const candidatePretest = async (db, choice, key = null, action = "view", answers = null, expectedAt = null, target = program) => (
  await db.query("select admission_pretest_candidate($1,$2,$3,$4,$5,$6) as result",
    [target, choice, key, action, answers ? JSON.stringify(answers) : null, expectedAt])
).rows[0].result;
const managePretest = async (db, choice, action = "view", expectedAt = null, reason = null, hash = null) => (
  await db.query("select admin_manage_admission_pretest_attempt($1,$2,$3,$4,$5) as result", [choice, action, expectedAt, reason, hash])
).rows[0].result;
const resultSettings = async (db, mode = null, expectedAt = null, target = program) => (
  await db.query("select admin_pretest_result_settings($1,$2,$3) as result", [target, mode, expectedAt])
).rows[0].result;

test("published pre-test validates questions, preserves earlier versions, and requires review-based registration", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await assert.rejects(() => publishPretest(db, { ...pretestConfig, passing_score: 101 }), /Nilai minimum/);
  await assert.rejects(() => publishPretest(db, {
    ...pretestConfig,
    questions: [{ ...pretestConfig.questions[0], options: ["Jawaban", " jawaban "] }],
  }), /pilihan berbeda/);
  const first = await publishPretest(db);
  await assert.rejects(() => publishPretest(db), /sudah berubah/);
  await assert.rejects(() => saveForm(db, form.form_id, form.updated_at, { ...payload, direct: true }), /Nonaktifkan pre-test/);
  assert.equal((await db.query("select count(*)::int as total from admission_pretest_assignments")).rows[0].total, 0);
  await setActor(db, "", "");
  const prior = await submitWithPretest(db, form, "old@example.test", guestKey);
  await setActor(db);
  const second = await publishPretest(db, { ...pretestConfig, title: "Pemetaan program", purpose: "diagnostic", passing_score: null }, first);
  await setActor(db, "", "");
  const laterKey = "b".repeat(64);
  const later = await submitWithPretest(db, form, "new@example.test", laterKey);
  assert.equal((await candidatePretest(db, prior.pretest_choice_id, guestKey)).title, first.title);
  assert.equal((await candidatePretest(db, later.pretest_choice_id, laterKey)).title, second.title);
  await setActor(db);
  const retired = await publishPretest(db, null, second);
  assert.ok(retired.retired_at);
  await setActor(db, "", "");
  assert.equal((await submitWithPretest(db, form, "unassigned@example.test")).pretest_choice_id, null);
  assert.equal((await candidatePretest(db, prior.pretest_choice_id, guestKey)).can_work, true);
  assert.equal((await db.query("select get_public_admission_pretest($1) as result", [program])).rows[0].result, null);
});

test("guest receipt scopes private pre-test work and the server grades exactly once across retries", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await publishPretest(db);
  await setActor(db, "", "");
  const { pretest_choice_id: entry } = await submitWithPretest(db, form, "guest@example.test", guestKey);
  await db.exec("set role anon;");
  assert.equal(await candidatePretest(db, entry), null);
  assert.equal(await candidatePretest(db, entry, "b".repeat(64)), null);
  assert.equal(await candidatePretest(db, entry, guestKey, "view", null, null, otherProgram), null);
  await assert.rejects(() => db.query("select * from admission_pretests"), /permission denied/);
  await assert.rejects(() => db.query("select * from admission_pretest_attempts"), /permission denied/);
  await assert.rejects(() => db.query("select admin_get_admission_pretest($1)", [program]), /permission denied/);
  const meta = (await db.query("select get_public_admission_pretest($1) as result", [program])).rows[0].result;
  assert.equal(meta.question_count, 2);
  assert.equal(meta.questions, undefined);
  const draft = await candidatePretest(db, entry, guestKey);
  assert.equal(draft.questions[0].correct, undefined);
  await assert.rejects(() => candidatePretest(db, entry, guestKey, "save", { 0: 2 }, draft.updated_at), /pilihan jawaban tidak valid/);
  await assert.rejects(() => candidatePretest(db, entry, guestKey, "save", { 7: 1 }, draft.updated_at), /pilihan jawaban tidak valid/);
  await assert.rejects(() => candidatePretest(db, entry, guestKey, "submit", { 0: 0 }, draft.updated_at), /Jawab semua/);
  const saved = await candidatePretest(db, entry, guestKey, "save", { 0: 0 }, draft.updated_at);
  assert.deepEqual((await candidatePretest(db, entry, guestKey)).answers, { 0: 0 });
  await assert.rejects(() => candidatePretest(db, entry, guestKey, "save", { 0: 1 }, draft.updated_at), /Draf pre-test sudah berubah/);
  const result = await candidatePretest(db, entry, guestKey, "submit", { 0: 0, 1: 0 }, saved.updated_at);
  assert.equal(Number(result.score), 75);
  assert.equal(result.status, "passed");
  assert.equal(result.questions, null);
  assert.equal(result.answers, null);
  assert.equal(Number((await candidatePretest(db, entry, guestKey, "submit", { 0: 1, 1: 0 }, saved.updated_at)).score), 75);
  const status = (await db.query("select * from check_applicant_status('guest@example.test','081234567890')")).rows[0];
  assert.equal(status.pretest_progress, "submitted");
  assert.equal(status.score, undefined);
  assert.equal(status.access_hash, undefined);
  await db.exec("reset role;");
  assert.equal((await db.query("select count(*)::int as total from admission_pretest_attempts")).rows[0].total, 1);
});

test("autosave keeps the exact cursor, protects answers and gives background sync one write only", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await publishPretest(db);
  await setActor(db, "", "");
  const { pretest_choice_id: entry } = await submitWithPretest(db, form, "sync@example.test", guestKey);
  await db.exec("set role anon");
  const open = () => candidatePretest(db, entry, guestKey, "view", { background_sync: true });
  const initial = await open();
  assert.equal(initial.draft_index, null);
  assert.ok(initial.sync_token);
  assert.equal((await open()).sync_token, initial.sync_token);
  const first = { index: 1, answers: { 1: 0 }, background_sync: true };
  const save = (body, at = initial.updated_at) => candidatePretest(db, entry, guestKey, "autosave", body, at);
  for (const index of [-1, "1", 2, 0.7, null]) await assert.rejects(() => save({ ...first, index }), /Nomor soal/);
  await assert.rejects(() => save({ ...first, answers: { 1: 3 } }), /pilihan jawaban/);
  const saved = await save(first);
  assert.notEqual(saved.sync_token, initial.sync_token);
  assert.equal(saved.questions, undefined);
  assert.equal(saved.draft_index, 1);
  assert.equal((await open()).draft_index, 1);
  await assert.rejects(() => save(first), /sudah berubah/);
  await assert.rejects(() => save({ ...first, answers: {} }, saved.updated_at), /tidak boleh hilang/);
  const next = { index: 0, answers: { 1: 1, 0: 0 }, background_sync: true };
  const sync = (token, at = saved.updated_at) => candidatePretest(db, entry, token, "sync", next, at);
  assert.equal(await sync(initial.sync_token), null);
  assert.equal(await sync(guestKey), null);
  for (const action of ["view", "save", "autosave", "submit"]) {
    assert.equal(await candidatePretest(db, entry, saved.sync_token, action, next.answers, saved.updated_at), null);
  }
  await assert.rejects(() => sync(saved.sync_token, initial.updated_at), /sudah berubah/);
  assert.deepEqual(await sync(saved.sync_token), { saved: true });
  const current = await open();
  assert.equal(current.draft_index, 0);
  assert.equal(current.status, "in_progress");
  assert.deepEqual(current.answers, next.answers);
  assert.equal(await sync(saved.sync_token, current.updated_at), null);
  const done = await candidatePretest(db, entry, guestKey, "submit", next.answers, current.updated_at);
  assert.equal(done.submitted, true);
  assert.equal(done.sync_token, null);
  assert.equal(done.draft_index, null);
  assert.equal(await sync(current.sync_token, done.updated_at), null);
  assert.equal((await open()).sync_token, null);
});

test("background autosave respects link replacement, expiry, active owners and column permissions", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await publishPretest(db);
  await db.query("update applicant_program_choices set review_status='rejected' where id=$1", [choice]);
  await setActor(db, "", "");
  const { pretest_choice_id: guest } = await submitWithPretest(db, form, "revoked@example.test", guestKey);
  const { pretest_choice_id: own } = await submitWithPretest(db, form, "learner@example.test", null, account);
  const request = { background_sync: true };
  const sync = (draft, at = draft.updated_at) => candidatePretest(db, draft.choice_id, draft.sync_token, "sync",
    { index: 1, answers: { 0: 1 } }, at);
  const first = await candidatePretest(db, guest, guestKey, "view", request);
  await setActor(db);
  const renewed = await managePretest(db, guest, "receipt", first.updated_at, null, receiptHash("b".repeat(64)));
  assert.equal(await sync(first, renewed.updated_at), null);
  const second = await candidatePretest(db, guest, "b".repeat(64), "view", request);
  await db.query("update admission_pretest_assignments set draft_sync=jsonb_set(draft_sync,'{expires_at}',to_jsonb(now() - interval '1 hour')) where choice_id=$1", [guest]);
  assert.equal(await sync(second), null);
  await db.exec("set role authenticated");
  await assert.rejects(() => db.query("select draft_sync, draft_index from admission_pretest_assignments"), /permission denied/);
  await db.exec("reset role");
  await setActor(db, account, "participant");
  const owned = await candidatePretest(db, own, null, "view", request);
  await setActor(db, "");
  await db.query("update profiles set status='inactive' where id=$1", [account]);
  assert.equal(await sync(owned), null);
  await db.query("update profiles set status='active' where id=$1", [account]);
  assert.deepEqual(await sync(owned), { saved: true });
});

test("pre-test report is available for prior submissions and exposes only weighted topic totals", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await publishPretest(db, {
    ...pretestConfig,
    questions: [pretestConfig.questions[0], { ...pretestConfig.questions[1], topic: " dasar " },
      { ...pretestConfig.questions[0], topic: "", points: 2 }],
  });
  await setActor(db, "", "");
  const { pretest_choice_id: entry } = await submitWithPretest(db, form, "report@example.test", guestKey);
  const draft = await candidatePretest(db, entry, guestKey);
  const initial = await candidatePretest(db, entry, guestKey, "submit", { 0: 0, 1: 0, 2: 0 }, draft.updated_at);
  assert.equal(initial.score, 83.33);
  assert.equal(initial.result_mode, "score");
  assert.equal(initial.submitted, true);
  assert.equal(initial.report, null);

  await setActor(db);
  await resultSettings(db, "report");
  await setActor(db, "", "");
  await db.exec("set role anon");
  assert.equal(await candidatePretest(db, entry, "b".repeat(64)), null);
  const result = await candidatePretest(db, entry, guestKey);
  assert.equal(result.score, initial.score);
  assert.equal(result.status, initial.status);
  assert.equal(result.answers, null);
  assert.equal(result.questions, null);
  assert.deepEqual(result.report, { correct_count: 2, topics: [
    { label: "Dasar", earned: 3, total: 4 }, { label: "Umum", earned: 2, total: 2 },
  ] });
});

test("pre-test result settings respect role and revision and keep hidden results private on submission", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await publishPretest(db);
  await db.exec("set role authenticated");
  assert.deepEqual(await resultSettings(db), { mode: "score", updated_at: null });
  await assert.rejects(() => resultSettings(db, "all"), /Pilih tampilan hasil/);
  await assert.rejects(() => resultSettings(db, "report", null, otherProgram), /tidak memiliki akses/);
  await assert.rejects(() => db.query("select * from admission_pretest_result_settings"), /permission denied/);
  const enabled = await resultSettings(db, "report");
  assert.ok(enabled.updated_at);
  assert.deepEqual(await resultSettings(db, "report"), enabled);
  await assert.rejects(() => resultSettings(db, "hidden"), /sudah berubah/);
  await setActor(db, account, "participant");
  await assert.rejects(() => resultSettings(db, "hidden", enabled.updated_at), /tidak memiliki akses/);
  await setActor(db);
  await resultSettings(db, "hidden", enabled.updated_at);
  await db.exec("reset role");
  await setActor(db, "", "");
  const { pretest_choice_id: entry } = await submitWithPretest(db, form, "hidden@example.test", guestKey);
  await db.exec("set role anon");
  await assert.rejects(() => resultSettings(db), /permission denied/);
  const ready = await candidatePretest(db, entry, guestKey);
  assert.equal(ready.submitted, false);
  assert.equal(ready.report, null);
  const submitted = await candidatePretest(db, entry, guestKey, "submit", { 0: 1, 1: 0 }, ready.updated_at);
  assert.equal(submitted.submitted, true);
  assert.equal(submitted.status, "completed");
  assert.equal(submitted.result_mode, "hidden");
  assert.equal(submitted.score, null);
  assert.equal(submitted.report, null);
  assert.equal((await candidatePretest(db, entry, guestKey)).score, null);
  await db.exec("reset role");
  await setActor(db);
  const adminResult = await managePretest(db, entry);
  assert.equal(adminResult.score, 0);
  assert.equal(adminResult.status, "below_minimum");
  await assert.rejects(() => db.query("select admin_accept_application($1,null,'submitted',null)", [entry]), /memenuhi nilai minimum/);
  assert.equal((await db.query("select count(*)::int as total from audit_logs where action='admission.pretest.result_settings'")).rows[0].total, 2);
});

test("below-minimum pre-test blocks selection and enrollment, and audited retries keep attempt history", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db, null, null, { ...payload, selection_required: true });
  await publishPretest(db);
  await setActor(db, "", "");
  const { pretest_choice_id: entry } = await submitWithPretest(db, form, "retry@example.test", guestKey);
  const draft = await candidatePretest(db, entry, guestKey);
  assert.equal((await candidatePretest(db, entry, guestKey, "submit", { 0: 1, 1: 0 }, draft.updated_at)).status, "below_minimum");
  await setActor(db);
  const approve = () => db.query("select admin_approve_admission_selection($1,'Diawasi','submitted',null) as result", [entry]);
  await assert.rejects(approve, /memenuhi nilai minimum/);
  assert.equal((await db.query("select review_status from applicant_program_choices where id=$1", [entry])).rows[0].review_status, "submitted");
  const initial = await managePretest(db, entry);
  assert.equal(initial.guest, true);
  assert.equal(initial.history.length, 1);
  await assert.rejects(() => managePretest(db, entry, "retry", initial.updated_at, ""), /Isi alasan/);
  const retry = await managePretest(db, entry, "retry", initial.updated_at, "Pendaftar dijadwalkan ulang.");
  assert.equal(retry.attempt_no, 2);
  assert.equal(retry.history.length, 1);
  assert.equal(retry.status, "pending");
  await assert.rejects(() => managePretest(db, entry, "retry", initial.updated_at, "Permintaan ganda"), /sudah berubah/);
  const otherKey = "c".repeat(64);
  const renewed = await managePretest(db, entry, "receipt", retry.updated_at, null, receiptHash(otherKey));
  assert.equal(renewed.access_hash, undefined);
  await setActor(db, "", "");
  assert.equal(await candidatePretest(db, entry, guestKey), null);
  assert.equal((await candidatePretest(db, entry, otherKey, "submit", { 0: 0, 1: 1 }, renewed.updated_at)).status, "passed");
  await setActor(db);
  assert.equal((await managePretest(db, entry)).history.length, 2);
  const approval = (await approve()).rows[0].result;
  assert.ok(approval.selection_approved_at);
  const accepted = (await db.query("select admin_accept_application($1,null,'under_review',$2) as result", [entry, approval.review_updated_at])).rows[0].result;
  assert.ok(accepted.enrollment_id);
  assert.equal((await db.query("select count(*)::int as total from audit_logs where action in ('admission.pretest.retry','admission.pretest.receipt')")).rows[0].total, 2);
});

test("pre-tests can publish and grade 80, 200, and more questions without a fixed answer size cap", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await resultSettings(db, "report");
  let previous = null;
  for (const total of [80, 200, 480]) {
    await setActor(db);
    const questions = Array.from({ length: total }, (_, index) => ({
      ...pretestConfig.questions[0], prompt: `Soal ${index + 1}`, topic: index % 2 ? "Teori" : "Praktik", points: 1,
    }));
    previous = await publishPretest(db, { ...pretestConfig, questions }, previous);
    assert.equal(previous.questions.length, total);
    assert.equal(previous.questions.at(-1).prompt, `Soal ${total}`);

    await setActor(db, "", "");
    const key = total.toString(16).padStart(64, "0");
    const { pretest_choice_id: entry } = await submitWithPretest(db, form, `large-${total}@example.test`, key);
    const initial = await candidatePretest(db, entry, key);
    assert.equal(initial.question_count, total);
    assert.equal(initial.questions.at(-1).correct, undefined);
    const answers = Object.fromEntries(questions.map((_, index) => [index, Number(index % 4 === 0)]));
    if (total === 200) {
      await assert.rejects(() => candidatePretest(db, entry, key, "save", { [total]: 0 }, initial.updated_at), /pilihan jawaban tidak valid/);
    }
    const saved = await candidatePretest(db, entry, key, "save", answers, initial.updated_at);
    assert.equal(Object.keys(saved.answers).length, total);
    const last = await candidatePretest(db, entry, key, "autosave", {
      index: total - 1, answers, background_sync: true,
    }, saved.updated_at);
    const resumed = await candidatePretest(db, entry, key);
    assert.equal(resumed.draft_index, total - 1);
    assert.deepEqual(resumed.answers, answers);
    const result = await candidatePretest(db, entry, key, "submit", answers, last.updated_at);
    assert.equal(result.score, 75);
    assert.equal(result.status, "passed");
    assert.equal(result.answers, null);
    assert.equal(result.questions, null);
    assert.deepEqual(result.report, { correct_count: total * 3 / 4, topics: [
      { label: "Praktik", total: total / 2, earned: total / 4 },
      { label: "Teori", total: total / 2, earned: total / 2 },
    ] });
  }
});

test("account ownership and admin scope control access, diagnostics leave the decision to the panel", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await publishPretest(db, { ...pretestConfig, purpose: "diagnostic", passing_score: null });
  await setActor(db, "", "");
  const { pretest_choice_id: entry, pretest_access_key: issued } = await submitWithPretest(db, form, "diagnostic@example.test");
  assert.match(issued, /^[a-f0-9]{64}$/);
  assert.equal((await candidatePretest(db, entry, issued)).can_work, true);
  await setActor(db);
  assert.ok((await db.query("select admin_accept_application($1,null,'submitted',null) as result", [entry])).rows[0].result.enrollment_id);
  await db.query("update applicant_program_choices set review_status='rejected' where id=$1", [choice]);
  await setActor(db, "", "");
  const { pretest_choice_id: owned } = await submitWithPretest(db, form, "learner@example.test", guestKey, account);
  assert.equal(await candidatePretest(db, owned, guestKey), null);
  await setActor(db, account, "participant");
  const own = await candidatePretest(db, owned);
  assert.equal(own.purpose, "diagnostic");
  const scored = await candidatePretest(db, owned, null, "submit", { 0: 1, 1: 0 }, own.updated_at);
  assert.equal(scored.status, "completed");
  assert.equal(Number(scored.score), 0);
  await assert.rejects(() => managePretest(db, owned), /cakupan/);
  await setActor(db, actor, "admin", otherProgram);
  await assert.rejects(() => managePretest(db, owned), /cakupan/);
  await assert.rejects(() => publishPretest(db), /tidak memiliki akses/);
  await db.exec("grant select on public.applicant_program_choices to authenticated; set role authenticated;");
  assert.equal((await db.query("select status from admission_pretest_assignments where choice_id=$1", [owned])).rows.length, 0);
  await setActor(db);
  assert.equal((await db.query("select status from admission_pretest_assignments where choice_id=$1", [owned])).rows[0].status, "completed");
  await assert.rejects(() => db.query("select access_hash from admission_pretest_assignments where choice_id=$1", [owned]), /permission denied/);
});

test("selection mode gates acceptance without a separate manual selection stage", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await publishPretest(db);
  await setActor(db, "", "");
  const { pretest_choice_id: entry } = await submitWithPretest(db, form, "gated@example.test", guestKey);
  await setActor(db);
  await assert.rejects(() => db.query("select admin_accept_application($1,null,'submitted',null)", [entry]), /memenuhi nilai minimum/);
  assert.equal((await db.query("select count(*)::int as total from enrollments")).rows[0].total, 0);
});

test("a next-session place is restricted to eligible pre-tests, visible and activated atomically", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db, null, null, { ...payload, selection_required: true });
  await publishPretest(db);
  await assert.rejects(() => review(db, "accepted_next"), /hanya untuk pendaftaran/);
  await db.query("update applicant_program_choices set review_status='rejected' where id=$1", [choice]);
  await setActor(db, "", "");
  const email = "learner@example.test";
  const { pretest_choice_id: entry } = await submitWithPretest(db, form, email, null, account);
  const decide = async (status, at = null, previous = "submitted") => (
    await db.query("select admin_review_application($1,$2,'Catatan panitia',$3,$4) as result", [entry, status, previous, at])
  ).rows[0].result;
  await setActor(db);
  await assert.rejects(() => decide("accepted_next"), /mengirim pre-test/);
  await setActor(db, account, "participant");
  const test = await candidatePretest(db, entry);
  await candidatePretest(db, entry, null, "submit", { 0: 0, 1: 1 }, test.updated_at);
  await assert.rejects(() => decide("accepted_next"), /administrator/);
  await setActor(db, actor, "admin", otherProgram);
  await assert.rejects(() => decide("accepted_next"), /cakupan/);
  await setActor(db);
  await assert.rejects(() => decide("accepted_next"), /Luluskan/);
  const approved = (await db.query("select admin_approve_admission_selection($1,'ok','submitted',null) r", [entry])).rows[0].r;
  await db.query("update programs set status='archived' where id=$1", [program]);
  await assert.rejects(() => decide("accepted_next", approved.review_updated_at, "under_review"), /belum aktif/);
  await db.query("update programs set status='active' where id=$1", [program]);
  const reserved = await decide("accepted_next", approved.review_updated_at, "under_review");
  assert.equal(reserved.status, "accepted_next");
  assert.equal(reserved.enrollment_id, null);
  assert.equal(reserved.participant_id, null);
  await assert.rejects(() => decide("accepted_next", approved.review_updated_at, "under_review"), /sudah berubah/);
  await assert.rejects(() => decide("rejected", reserved.review_updated_at, "accepted_next"), /Buka kembali/);
  const status = (await db.query("select * from check_applicant_status($1,'081234567890') where choice_id=$2", [email, entry])).rows[0];
  assert.equal(status.status, "accepted_next");
  assert.equal(status.notes, undefined);
  await setActor(db, account, "participant");
  const check = (await db.query("select * from check_user_program_registration($1,$2,$3)", [account,email,program])).rows[0];
  assert.equal(check.application_status, "accepted_next");
  assert.equal(check.already_enrolled, false);
  assert.equal(check.already_applied, true);
  await setActor(db, "", "");
  await assert.rejects(() => submitWithPretest(db, form, email, null, account), /sudah tercatat/);
  const activate = () => db.query("select admin_activate_next_session($1,'siap','accepted_next',$2,$3,$4,null) r",
    [entry, reserved.review_updated_at, batch, group]);
  await db.exec("set role anon");
  await assert.rejects(activate, /permission denied/);
  await db.exec("reset role");
  await setActor(db);
  await db.query("insert into batches(id,program_id) values($1,$2)", [batch,program]);
  await db.query("insert into classes(id,program_id,batch_id,capacity) values($1,$2,$3,0)", [group,program,batch]);
  await assert.rejects(activate, /Kapasitas kelas/);
  assert.equal((await db.query("select review_status from applicant_program_choices where id=$1", [entry])).rows[0].review_status, "accepted_next");
  assert.equal((await db.query("select id from enrollments")).rows.length, 0);
  await db.query("update classes set capacity=5 where id=$1", [group]);
  await db.exec("set role authenticated");
  const result = (await activate()).rows[0].r;
  assert.equal(result.status, "accepted");
  assert.ok(result.enrollment_id);
  await assert.rejects(activate, /sudah berubah/);
  await db.exec("reset role");
  assert.equal((await db.query("select class_id from enrollments")).rows[0].class_id, group);
  assert.equal((await db.query("select id from audit_logs where details->>'status'='accepted_next'")).rows.length, 1);
});

test("reserving a later session cannot bypass a selection score, while rejection can be reopened", async (t) => {
  const db = await fixture(t);
  const form = await saveForm(db);
  await publishPretest(db);
  await setActor(db, "", "");
  const { pretest_choice_id: entry } = await submitWithPretest(db, form, "followup@example.test", guestKey);
  const test = await candidatePretest(db, entry, guestKey);
  await candidatePretest(db, entry, guestKey, "submit", { 0: 1, 1: 0 }, test.updated_at);
  await setActor(db);
  await assert.rejects(() => db.query("select admin_review_application($1,'accepted_next',null,'submitted',null)", [entry]), /nilai minimum/);
  const rejected = (await db.query("select admin_review_application($1,'rejected','Pertimbangan','submitted',null) r", [entry])).rows[0].r;
  const reopened = (await db.query("select admin_review_application($1,'under_review',null,'rejected',$2) r", [entry,rejected.review_updated_at])).rows[0].r;
  assert.equal(reopened.status, "under_review");
  assert.equal(reopened.enrollment_id, null);
});
