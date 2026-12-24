import { test } from "node:test";
import assert from "node:assert/strict";
import Papa from "papaparse";
import { admissionCommitmentPath, googleDriveShareLink } from "../src/lib/admission.ts";
import { pretestBlocksAdmission, pretestQuestionRange, pretestTopicResults, pretestWasSubmitted } from "../src/lib/admissionPretest.ts";
import {
  admissionCsvRows,
  admissionDateRange,
  applicationStatus,
  filterApplications,
  summarizeApplications,
  latestProgramForms,
  programAdmissionPublication,
  programAdmissionState,
  draftFromForm,
  findAdmissionDraftIssue,
  validateAdmissionDraft,
  confirmedAdmissionResult,
  configuredFormChanges,
  admissionPage,
} from "../src/lib/admissionWorkspace.ts";
import { fromWibDateTimeLocal, toWibDateTimeLocal } from "../src/lib/dateRange.ts";
const program = {
  id: "p1",
  code: "THS",
  name: "Tahsin",
  status: "active",
  curriculum_model: "angkatan",
  feature_flags: {},
};
const application = (id, applicant_id, program_id, review_status) => ({
  id,
  applicant_id,
  program_id,
  review_status,
  applicants: {
    full_name: 'Nama, "contoh"',
    email: "a@example.test",
    phone: "0812",
    status: "accepted",
  },
  programs: program,
});

test("candidate result distinguishes completed hidden scores from unsubmitted attempts", () => {
  assert.equal(pretestWasSubmitted({ score: null, submitted: true }), true);
  assert.equal(pretestWasSubmitted({ score: 0 }), true);
  assert.equal(pretestWasSubmitted({ score: null, submitted: false }), false);
});

test("pre-test navigation can reach the last question in large and shortened lists", () => {
  assert.deepEqual(pretestQuestionRange(80, 79), { start: 60, end: 80 });
  assert.deepEqual(pretestQuestionRange(200, 199), { start: 180, end: 200 });
  assert.deepEqual(pretestQuestionRange(179, 199), { start: 160, end: 179 });
  assert.deepEqual(pretestQuestionRange(0, 0), { start: 0, end: 0 });
});

test("pre-test queue keeps zero scores and combines weighted results within the same topic", () => {
  const below = { purpose: "selection", status: "below_minimum", score: 0 };
  const pending = { purpose: "diagnostic", status: "pending", score: null };
  const rows = [
    { ...application("c1", "a1", "p1", "submitted"), admission_pretest_assignments: below },
    { ...application("c2", "a2", "p1", "under_review"), admission_pretest_assignments: pending },
    application("c3", "a3", "p2", "submitted"),
  ];
  assert.deepEqual(filterApplications(rows, "all", "pretest_submitted", "").map((row) => row.id), ["c1"]);
  assert.deepEqual(filterApplications(rows, "all", "pretest_pending", "").map((row) => row.id), ["c2"]);
  assert.deepEqual(filterApplications(rows, "all", "pretest_below_minimum", "").map((row) => row.id), ["c1"]);
  assert.equal(pretestBlocksAdmission(below), true);
  assert.equal(pretestBlocksAdmission(pending), false);
  assert.deepEqual(pretestTopicResults([
    { topic: "Dasar", points: 3, correct: 0 }, { topic: " dasar ", points: 2, correct: 1 },
  ], { 0: 0, 1: 0 }), [{ label: "Dasar", earned: 3, total: 5 }]);
});

test("the form builder validates commitment content and links the saved version", () => {
  const draft = { ...draftFromForm(null, program, []), commitment_required: true };
  assert.deepEqual(findAdmissionDraftIssue(draft, program), { step: 1, message: "Isi judul dan isi halaman komitmen." });
  draft.commitment = { title: "Komitmen belajar", body: "Hadir sesuai jadwal." };
  assert.equal(validateAdmissionDraft(draft, program), null);
  const link = new URL(admissionCommitmentPath("/pendaftaran/p1/", {
    id: "form-1", updated_at: "2026-12-07T10:00:00.000000+00:00",
  }), "https://example.test");
  assert.equal(link.pathname, "/pendaftaran/p1/komitmen");
  assert.equal(link.searchParams.get("v"), "2026-12-07T10:00:00.000000+00:00");
});

test("ordinary form edits stay usable while new configuration waits for backend readiness", () => {
  const saved = draftFromForm(null, program, []);
  const field = { field_key: "motivation", field_type: "textarea", label: "Motivasi", is_required: true, order_no: 0, options_json: null };
  assert.equal(configuredFormChanges({ ...saved, title: "Judul baru", fields: [field] }, saved), false);
  assert.equal(configuredFormChanges({ ...saved, selection_required: true }, saved), true);
  assert.equal(configuredFormChanges({ ...saved, commitment_required: true }, saved), true);
  assert.equal(configuredFormChanges({ ...saved, fields: [{ ...field, field_type: "google_drive" }] }, saved), true);
});

test("Drive answers accept shared Drive and Docs URLs and selection filters use application records", () => {
  const shared = "https://drive.google.com/drive/folders/drive-test";
  assert.equal(googleDriveShareLink(` ${shared} `), shared);
  assert.equal(googleDriveShareLink("https://docs.google.com/document/d/test/edit"), "https://docs.google.com/document/d/test/edit");
  assert.equal(googleDriveShareLink("http://drive.google.com/drive/folders/drive-test"), null);
  assert.equal(googleDriveShareLink("https://example.test/portfolio"), null);
  const selection = { ...application("c1", "a1", "p1", "under_review"), selection_required: true };
  const passed = { ...selection, id: "c2", selection_approved_at: "2026-12-07T10:00:00Z" };
  const normal = application("c3", "a3", "p1", "submitted");
  assert.deepEqual(filterApplications([selection, passed, normal], "p1", "selection_pending", ""), [selection]);
  assert.deepEqual(filterApplications([selection, passed, normal], "p1", "selection_approved", ""), [passed]);
});
test("per-program decisions override aggregate applicant state and counts distinguish choices from people", () => {
  const rows = [
    application("c1", "a1", "p1", "submitted"),
    application("c2", "a1", "p2", "accepted"),
  ];
  assert.equal(applicationStatus(rows[0]), "submitted");
  assert.deepEqual(summarizeApplications(rows), {
    total: 2,
    people: 1,
    pending: 1,
    submitted: 1,
    under_review: 0,
    revision_requested: 0,
    accepted: 1,
    accepted_next: 0,
    rejected: 0,
  });
  assert.equal(
    filterApplications(rows, "p1", "pending", "a@example").length,
    1,
  );
  assert.equal(filterApplications(rows, "p2", "pending", "").length, 0);
  assert.equal(filterApplications(rows, "p1", "pending", "+62 812").length, 1);
  assert.equal(filterApplications(rows, "all", "all", "%_(),").length, 0);
});
test("latest form is deterministic and inactive/direct modes are not counted as open forms", () => {
  const forms = [
    { id: "f1", program_id: "p1", status: "active", created_at: "2026-01-01" },
    { id: "f2", program_id: "p1", status: "draft", created_at: "2026-02-01" },
  ];
  assert.equal(latestProgramForms(forms).get("p1").id, "f2");
  assert.equal(
    programAdmissionState({ ...program, status: "draft" }, forms[0]),
    "inactive",
  );
  assert.equal(
    programAdmissionState(
      { ...program, feature_flags: { use_direct_enrollment: true } },
      forms[0],
    ),
    "direct",
  );
});
test("the queue date range uses each choice's arrival date in WIB", () => {
  const applicationBeforeMidnight = {
    ...application("c1", "a1", "p1", "submitted"),
    created_at: "2026-12-03T16:59:59Z",
  };
  const applicationAfterMidnight = {
    ...applicationBeforeMidnight,
    id: "c2",
    created_at: "2026-12-03T17:00:00Z",
    applicants: { ...applicationBeforeMidnight.applicants, submitted_at: "2026-12-02T00:00:00Z" },
  };
  const rows = [applicationBeforeMidnight, applicationAfterMidnight];
  const matching = filterApplications(rows, "p1", "all", "", admissionDateRange("2026-12-04", "2026-12-04"));
  assert.deepEqual(matching.map((row) => row.id), ["c2"]);
  const csv = Papa.unparse(admissionCsvRows(matching), { escapeFormulae: true });
  const [header, entry] = Papa.parse(csv).data;
  assert.equal(header.at(-1), "Masuk ke program (WIB)");
  assert.equal(entry.at(-1), "4 Des 2026, 00.00");
  const invalidRange = admissionDateRange("2026-12-05", "2026-12-04");
  assert.match(invalidRange.error, /setelah tanggal awal/);
  assert.deepEqual(filterApplications(rows, "p1", "all", "", invalidRange), []);
  assert.match(admissionDateRange("2026-02-30", "").error, /tidak valid/);
});
test("form validation rejects reversed windows, duplicate options, missing groups and unsafe links", () => {
  const draft = draftFromForm(null, program, []);
  assert.equal(validateAdmissionDraft(draft, program), null);
  assert.match(
    validateAdmissionDraft(
      {
        ...draft,
        registration_open_at: "2026-11-02",
        registration_close_at: "2026-11-01",
      },
      program,
    ),
    /setelah/,
  );
  assert.match(
    validateAdmissionDraft(
      {
        ...draft,
        fields: [
          {
            field_key: "x",
            label: "Pilihan",
            field_type: "select",
            options_json: ["A", "a"],
          },
        ],
      },
      program,
    ),
    /berbeda/,
  );
  assert.match(
    validateAdmissionDraft(
      {
        ...draft,
        group_settings: { ...draft.group_settings, platform: "whatsapp" },
      },
      program,
    ),
    /Tambahkan/,
  );
  assert.match(
    validateAdmissionDraft(
      {
        ...draft,
        group_settings: {
          ...draft.group_settings,
          platform: "whatsapp",
          general_groups: [
            { name: "Grup", link: "javascript:alert(1)", click_limit: 1 },
          ],
        },
      },
      program,
    ),
    /HTTP/,
  );
});
test("draft flow validates earlier steps before advancing and uses WIB independently of the device", () => {
  const draft = draftFromForm(null, program, []);
  const instant = fromWibDateTimeLocal("2026-12-04T12:30");
  assert.equal(instant, "2026-12-04T05:30:00.000Z");
  assert.equal(toWibDateTimeLocal(instant), "2026-12-04T12:30");
  assert.equal(fromWibDateTimeLocal("2026-02-30T12:30"), null);
  const badTime = { ...draft, registration_open_at: instant, registration_close_at: instant };
  assert.equal(findAdmissionDraftIssue(badTime, program, 1)?.step, 0);
  const badField = {
    ...draft,
    fields: [{ field_key: "q1", label: "", field_type: "text", order_no: 0, is_required: false, options_json: null }],
  };
  assert.equal(findAdmissionDraftIssue(badField, program, 1), null);
  assert.equal(findAdmissionDraftIssue(badField, program, 2)?.step, 1);
  const badLimit = {
    ...draft,
    group_settings: {
      ...draft.group_settings,
      platform: "telegram",
      general_groups: [{ name: "Grup", link: "https://t.me/example", click_limit: 1000000000 }],
    },
  };
  assert.equal(findAdmissionDraftIssue(badLimit, program)?.step, 2);
});
test("public links follow saved enrollment mode and the form available to applicants", () => {
  const now = new Date("2026-12-04T05:30:00Z");
  const latestDraft = { id: "draft", program_id: program.id, title: "Draf", status: "draft", created_at: "2026-12-02" };
  const active = { id: "active", program_id: program.id, title: "Pendaftaran", status: "active", created_at: "2026-12-01" };
  const global = { ...active, id: "global", program_id: null };
  assert.equal(programAdmissionPublication(program, [latestDraft], now).path, null);
  assert.deepEqual(programAdmissionPublication(program, [latestDraft, active], now),
    { state: "open", path: "/pendaftaran/p1", form: active });
  assert.equal(programAdmissionPublication(program, [latestDraft, global], now).form.id, "global");
  assert.equal(programAdmissionPublication({ ...program, feature_flags: { use_direct_enrollment: true } }, [active], now).path, "/katalog/p1");
  assert.equal(programAdmissionPublication({ ...program, status: "archived" }, [active], now).path, null);
});
test("confirmed acceptance requires both participant and enrollment, while notes can acknowledge legacy accepted applications", () => {
  assert.throws(() => confirmedAdmissionResult({}, true), /mengonfirmasi/);
  assert.throws(
    () =>
      confirmedAdmissionResult({ choice_id: "c", status: "accepted" }, true),
    /peserta/,
  );
  assert.equal(
    confirmedAdmissionResult({ choice_id: "c", status: "accepted" }).status,
    "accepted",
  );
  assert.equal(
    confirmedAdmissionResult(
      {
        choice_id: "c",
        status: "accepted",
        participant_id: "p",
        enrollment_id: "e",
      },
      true,
    ).enrollment_id,
    "e",
  );
  assert.equal(admissionPage("Infinity"), 1);
  assert.equal(admissionPage("-1"), 1);
  assert.equal(admissionPage("2"), 2);
});

test("an older active form remains visible when a newer draft exists until explicit archival", () => {
  const forms = [
    { id: "f1", program_id: "p1", status: "active", created_at: "2026-01-01" },
    { id: "f2", program_id: "p1", status: "draft", created_at: "2026-02-01" },
  ];
  assert.equal(programAdmissionState(program, forms[1], forms), "open");
});
