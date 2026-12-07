import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { programUnitOptions } from "../src/lib/organization.ts";
import {
  filterProgramCurriculum,
  normalizeProgramFlags,
  programAdmissionReturnPath,
  programAdmissionReviewPath,
  programCurriculumReturnPath,
  programDirectoryPath,
  programRosterReturnPath,
  programSectionPath,
  programSetupItems,
  suggestProgramModuleCode,
  validProgramPage,
  validateLessonSettings,
  validateProgramUpload,
} from "../src/lib/programWorkspace.ts";
import { roundLearningScore, summarizeProgramLearning } from "../src/lib/programLearningReport.ts";
import { parseQuizImport } from "../src/lib/quiz.ts";
import { parseQuestionSource, questionImportTemplate, readQuestionImportFile } from "../src/lib/questionImport.ts";

test("program creation requires an explicit unit when several are active and keeps an assigned archived unit editable", () => {
  const arabic = { id: "arabic", status: "active" };
  const quran = { id: "quran", status: "active" };
  const old = { id: "old", status: "archived" };
  assert.deepEqual(programUnitOptions([arabic, quran, old]), { options: [arabic, quran], initialUnitId: "" });
  assert.deepEqual(programUnitOptions([arabic, old]), { options: [arabic], initialUnitId: arabic.id });
  assert.deepEqual(programUnitOptions([old]), { options: [], initialUnitId: "" });
  assert.deepEqual(programUnitOptions([arabic, old], old.id), { options: [arabic, old], initialUnitId: old.id });
});

test("workspace preserves directory context without accepting external or record return paths", () => {
  const directory = "/system/program?status=draft&q=tahsin&page=2";
  assert.equal(programDirectoryPath("/system", directory), directory);
  assert.equal(
    programDirectoryPath("/system", "https://example.test"),
    "/system/program",
  );
  assert.equal(
    programDirectoryPath("/system", "/system/program/another"),
    "/system/program",
  );
  assert.equal(
    programDirectoryPath("/system", "/admin/program"),
    "/system/program",
  );
  assert.equal(programDirectoryPath("/teacher/kelas", null), "/teacher/kelas");
  const path = programSectionPath("/system", "p1", "report", directory);
  assert.equal(
    new URL(path, "http://localhost").searchParams.get("returnTo"),
    directory,
  );
});
test("admission review returns to the originating program and cannot cross workspaces", () => {
  const path = "/system/program/p1/pendaftaran?langkah=undangan&returnTo=%2Fsystem%2Fprogram%3Fstatus%3Dactive";
  const review = new URL(programAdmissionReviewPath("/system", "p1", path), "http://localhost");
  assert.equal(review.pathname, "/system/pendaftaran");
  assert.equal(review.searchParams.get("program"), "p1");
  assert.equal(review.searchParams.get("returnTo"), path);
  assert.equal(programAdmissionReturnPath("/system", "p2", path), "/system/program/p2/pendaftaran");
  assert.equal(programAdmissionReturnPath("/admin", "p1", path), "/admin/program/p1/pendaftaran");
});
test("module codes use the title and skip codes already taken in the program", () => {
  const used = [{ code: "pengantar-hta" }, { code: "PENGANTAR-HTA-2" }, { code: "MP" }];
  assert.equal(suggestProgramModuleCode(" Pengantar HTA ", used), "PENGANTAR-HTA-3");
  assert.equal(suggestProgramModuleCode("العربية", used), "MP-2");
  assert.equal(suggestProgramModuleCode("Kajian Adáb", used), "KAJIAN-ADAB");
});
test("program tools preserve the original directory and review within the same workspace", () => {
  const directory = "/system/program?status=active&view=table";
  const review = "/system/konten?program=p1&status=changes_requested";
  const curriculum = programSectionPath("/system", "p1", "kurikulum", directory, review);
  const query = new URL(curriculum, "http://localhost").searchParams;
  assert.equal(query.get("returnTo"), directory);
  assert.equal(query.get("reviewReturn"), review);
  assert.equal(programCurriculumReturnPath("/system", "p1", curriculum), curriculum);
  assert.equal(programCurriculumReturnPath("/system", "p2", curriculum), "/system/program/p2/kurikulum");
  assert.equal(programCurriculumReturnPath("/system", "p1", "//outside.test"), "/system/program/p1/kurikulum");
  assert.equal(programSectionPath("/teacher/kelas", "p1", "silabus", "/teacher/kelas", review), "/teacher/kelas/program/p1/silabus");
  assert.equal(programSectionPath("/system", "p1", "report", "/learner", "https://outside.test"), "/system/program/p1/report");
  const roster = programSectionPath("/system", "p1", "peserta", directory);
  assert.equal(programRosterReturnPath("/system", roster, ["p1"]), roster);
  assert.equal(programRosterReturnPath("/system", roster, ["p2"]), undefined);
  assert.equal(programRosterReturnPath("/admin", roster), undefined);
  assert.equal(programRosterReturnPath("/system", "/system/program/p1/pendaftaran"), undefined);
});
test("curriculum search matches a stage or lesson and combines with publication status", () => {
  const modules = [
    {
      module: { code: "B-1", title: "Bahasa Arab", level_id: "dasar", levels: { name: "Tahap Dasar" } },
      lessons: [
        { code: "L-1", title: "Harf", visibility_status: "published" },
        { code: "L-2", title: "Isim", visibility_status: "draft" },
      ],
    },
    { module: { code: "B-2", title: "Latihan Lanjut" }, lessons: [] },
  ];
  assert.deepEqual(filterProgramCurriculum(modules, " dasar ", "draft")[0].lessons.map((row) => row.code), ["L-2"]);
  assert.deepEqual(filterProgramCurriculum(modules, "L-1", "all")[0].lessons.map((row) => row.code), ["L-1"]);
  assert.deepEqual(filterProgramCurriculum(modules, "Harf", "draft"), []);
  assert.equal(filterProgramCurriculum(modules, "lanjut", "all").length, 1);
  assert.equal(filterProgramCurriculum(modules, "", "locked").length, 0);
  assert.deepEqual(filterProgramCurriculum(modules, "", "all", "dasar"), [modules[0]]);
  assert.deepEqual(filterProgramCurriculum(modules, "", "all", "unassigned"), [modules[1]]);
  assert.deepEqual(filterProgramCurriculum(modules, "Harf", "published", "unassigned"), []);
});
test("report and graduation grades round to the server's two-decimal rubric boundaries", () => {
  assert.equal(roundLearningScore(89.994), 89.99);
  assert.equal(roundLearningScore(89.995), 90);
  assert.equal(roundLearningScore(1.005), 1.01);
  assert.equal(roundLearningScore(0), 0);
});
test("billing flags stay consistent and forbidden features stay disabled", () => {
  const legacy = normalizeProgramFlags({
    use_payment: true,
    payment_amount: 100000,
    use_audio_submission: true,
  });
  assert.equal(legacy.payment_type, "spp");
  assert.equal(legacy.use_payment, true);
  assert.equal(legacy.use_audio_submission, false);
  const free = normalizeProgramFlags({ ...legacy, payment_type: "free" });
  assert.equal(free.use_payment, false);
  assert.equal(free.payment_amount, 0);
});
test("setup requires published lessons and scheduled classes, without adding cohort requirements to self-paced programs", () => {
  const program = {
    description: "Deskripsi",
    syllabus: "Silabus",
    grading_rubric: [{ label: "Baik" }],
    curriculum_model: "mandiri",
  };
  const summary = {
    modules: 1,
    lessons: 2,
    publishedLessons: 0,
    quizLessons: 0,
    batches: 0,
    classes: 0,
    halaqahs: 0,
    questionBanks: 0,
    participants: 0,
  };
  const independent = programSetupItems(program, summary);
  assert.ok(!independent.some((item) => item.key === "classes"));
  assert.equal(independent.find((item) => item.key === "lessons").done, false);
  const scheduled = programSetupItems(
    { ...program, curriculum_model: "angkatan" },
    { ...summary, classes: 1 },
  );
  assert.equal(scheduled.find((item) => item.key === "classes").done, false);
});
test("lesson validation rejects invalid integers, grades, and unsafe meeting URLs", () => {
  const input = {
    title: "Materi",
    module_id: "m1",
    lesson_type: "quiz",
    release_at: "",
    external_url: "",
    passing_grade: "0",
    duration_minutes: "30",
    max_attempts: "1",
    randomized_questions_count: "0",
    max_tab_switches: "0",
    order_no: "0",
  };
  assert.equal(validateLessonSettings(input), null);
  assert.match(
    validateLessonSettings({ ...input, duration_minutes: "-1" }),
    /Durasi/,
  );
  assert.match(
    validateLessonSettings({ ...input, max_attempts: "1.5" }),
    /Percobaan/,
  );
  assert.match(
    validateLessonSettings({ ...input, passing_grade: "101" }),
    /Nilai/,
  );
  assert.match(
    validateLessonSettings({
      ...input,
      lesson_type: "live_session",
      external_url: "javascript:alert(1)",
      release_at: "2026-11-01T10:00",
    }),
    /tautan/,
  );
  assert.equal(validProgramPage("Infinity"), 1);
  assert.equal(validProgramPage("2.5"), 1);
  assert.equal(validProgramPage("2"), 2);
});
test("program upload rejects media, unsupported extensions and oversized files", () => {
  assert.equal(
    validateProgramUpload({
      name: "modul.pdf",
      type: "application/pdf",
      size: 1000,
    }),
    null,
  );
  assert.ok(
    validateProgramUpload({
      name: "rekaman.mp3",
      type: "audio/mpeg",
      size: 1000,
    }),
  );
  assert.ok(
    validateProgramUpload({ name: "palsu.pdf", type: "video/mp4", size: 1000 }),
  );
  assert.ok(
    validateProgramUpload({ name: "script.exe", type: "", size: 1000 }),
  );
  assert.match(
    validateProgramUpload({
      name: "modul.pdf",
      type: "application/pdf",
      size: 21 * 1024 * 1024,
    }),
    /20 MB/,
  );
});
test("reports exclude draft/foreign lessons and unfinished scores; zero is a real grade", () => {
  const lessons = [
    { id: "read", lesson_type: "content", visibility_status: "published" },
    { id: "exam", lesson_type: "exam", visibility_status: "published" },
    { id: "draft", lesson_type: "quiz", visibility_status: "draft" },
  ];
  const rows = [
    { lesson_id: "read", status: "completed", score: 100 },
    { lesson_id: "exam", status: "started", score: 90 },
    { lesson_id: "draft", status: "completed", score: 100 },
    { lesson_id: "foreign", status: "completed", score: 100 },
  ];
  const pending = summarizeProgramLearning(lessons, rows);
  assert.equal(pending.total, 2);
  assert.equal(pending.completed, 1);
  assert.equal(pending.percent, 50);
  assert.equal(pending.averageScore, null);
  const graded = summarizeProgramLearning(lessons, [
    ...rows,
    { lesson_id: "exam", status: "completed", score: 0 },
  ]);
  assert.equal(graded.averageScore, 0);
  assert.equal(graded.percent, 100);
  const duplicate = summarizeProgramLearning(lessons, [...rows, ...rows]);
  assert.equal(duplicate.completed, 1);
});
test("question text import requires an existing answer key and distinct nonempty choices", () => {
  assert.equal(
    parseQuizImport(
      "1. Pertanyaan\nA. Satu\nB. Dua\nKunci: B",
      "multiple_choice",
    )[0].isValid,
    true,
  );
  assert.equal(
    parseQuizImport(
      "1. Pertanyaan\nA. Satu\nB. Dua\nKunci: E",
      "multiple_choice",
    )[0].isValid,
    false,
  );
  assert.equal(
    parseQuizImport(
      "1. Pertanyaan\nA. Sama\nB. Sama\nKunci: A",
      "multiple_choice",
    )[0].isValid,
    false,
  );
});

test("every downloadable question template imports in its matching editor", async () => {
  for (const [destination, type] of [["bank", "multiple_choice"], ["bank", "essay"], ["pretest", "multiple_choice"]]) {
    for (const format of ["txt", "csv"]) {
      const path = questionImportTemplate(format, type, destination);
      const source = await readFile(new URL(`../public${path}`, import.meta.url), "utf8");
      const file = await readQuestionImportFile(new File([source], path.slice(1)));
      assert.equal(file.format, format);
      const result = parseQuestionSource(file.text, file.format, type, destination);
      assert.equal(result.error, undefined, path);
      assert.ok(result.questions.length >= 2, path);
      assert.ok(result.questions.every((question) => question.isValid && question.question_type === type), path);
      if (destination === "pretest") assert.ok(result.questions.every(({ topic }) => topic.trim()), path);
      if (type === "essay") assert.ok(result.questions.every(({ grading_guide }) => grading_guide.trim()), path);
    }
  }
});

test("question file reader checks format, size, encoding and empty files", async () => {
  await assert.rejects(() => readQuestionImportFile(new File(["soal"], "soal.xlsx")), /\.txt atau \.csv/);
  await assert.rejects(() => readQuestionImportFile(new File([" "], "kosong.csv")), /berkas soal kosong/i);
  await assert.rejects(() => readQuestionImportFile(new File([new Uint8Array([0xff])], "encoding.txt")), /UTF-8/);
  await assert.rejects(() => readQuestionImportFile(new File([new Uint8Array(1024 * 1024 + 1)], "besar.txt")), /1 MB/);
});

test("CSV accepts UTF-8 and spreadsheet separators, quoted commas, and multi-line cells", () => {
  const csv = "\uFEFFsep=;\r\npertanyaan;pilihan_a;pilihan_b;kunci;poin;topik\r\n" +
    '"Huruf, suara, dan contoh?\r\nPilih satu.";ب;ت;b;8;"Bacaan; dasar"\r\n';
  const { error, questions } = parseQuestionSource(csv, "csv", "multiple_choice", "pretest");
  assert.equal(error, undefined);
  assert.equal(questions[0].isValid, true);
  assert.equal(questions[0].question_text, "Huruf, suara, dan contoh?\r\nPilih satu.");
  assert.equal(questions[0].correct_answer, "B");
  assert.equal(questions[0].points, 8);
  assert.equal(questions[0].topic, "Bacaan; dasar");
  assert.match(parseQuestionSource('pertanyaan,panduan,poin\n"Kutipan belum selesai,panduan,12', "csv", "essay", "bank").error, /tanda kutip/);
  assert.match(parseQuestionSource("pertanyaan,panduan,poin\nSoal,Panduan,10", "csv", "multiple_choice", "bank").error, /Judul kolom/);
});

test("question import reports malformed keys, empty and duplicate choices, and pre-test limits before saving", () => {
  const source = "Data latihan\n\n1. Pilih jawaban\nA. Satu\nB. Dua\nKunci: B\nPoin: 25\nTopik: Dasar\n" +
    "2. Salah format\nA. Sama\nB. sama\nKunci: A dan B\nPoin: 125\n3.\nA. Tiga\nB.\nKunci: B";
  const { questions, notice } = parseQuestionSource(source, "txt", "multiple_choice", "pretest");
  assert.match(notice, /nomor soal pertama/);
  assert.equal(questions[0].isValid, true);
  assert.equal(questions[1].reference, "Soal 2");
  assert.equal(questions[1].errors.length, 3);
  assert.ok(questions[2].errors.some((error) => /pertanyaan/.test(error)));
  assert.ok(questions[2].errors.some((error) => /pilihan jawaban/.test(error)));
  const multiline = parseQuizImport("1. Jelaskan prosesnya.\nGunakan satu contoh.\nPanduan: Sertakan alasan.\nPoin: 7", "essay")[0];
  assert.equal(multiline.question_text, "Jelaskan prosesnya.\nGunakan satu contoh.");
  assert.equal(multiline.isValid, true);
  const malformedCsv = parseQuestionSource("pertanyaan,pilihan_a,pilihan_b,kunci,poin\nSumber,Satu,Dua,A,1,asing", "csv", "multiple_choice", "bank");
  assert.equal(malformedCsv.questions[0].isValid, false);
  assert.match(malformedCsv.questions[0].errors[0], /di luar kolom/);
});
