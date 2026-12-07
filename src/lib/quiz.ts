export type QuizQuestionType = "multiple_choice" | "essay";
export type QuestionImportDestination = "bank" | "pretest";

type ImportQuestionFields = {
  question_text: string;
  question_type: QuizQuestionType;
  options: Array<{ label: string; text: string }>;
  correct_answer: string;
  grading_guide: string;
  points: number;
  topic: string;
  reference: string;
};

export type ParsedImportQuestion = ImportQuestionFields & {
  errors: string[];
  isValid: boolean;
};

export function importedQuestionPoints(value: string, destination: QuestionImportDestination) {
  const text = value.trim();
  if (!text) return destination === "pretest" ? 1 : 10;
  return /^\d+$/.test(text) ? Number(text) : NaN;
}

export function validateImportedQuestion(question: ImportQuestionFields, destination: QuestionImportDestination, sourceErrors: string[] = []): ParsedImportQuestion {
  const errors = [...sourceErrors];
  if (!question.question_text) errors.push("Isi pertanyaan.");
  const maxPoints = destination === "pretest" ? 100 : 2_147_483_647;
  if (!Number.isInteger(question.points) || question.points < 1 || question.points > maxPoints) {
    errors.push(destination === "pretest" ? "Poin harus bilangan bulat dari 1 sampai 100." : "Isi poin dengan bilangan bulat positif yang valid.");
  }
  if (question.question_type === "multiple_choice") {
    const labels = question.options.map(({ label }) => label);
    const choices = question.options.map(({ text }) => text.toLocaleLowerCase("id-ID"));
    if (choices.length < 2 || choices.length > 5 || choices.some((choice) => !choice)) errors.push("Isi 2 sampai 5 pilihan jawaban.");
    if (new Set(labels).size !== labels.length || new Set(choices).size !== choices.length) errors.push("Gunakan huruf dan isi pilihan yang berbeda.");
    if (!/^[A-E]$/.test(question.correct_answer) || !question.options.some((option) => option.label === question.correct_answer && option.text)) {
      errors.push("Tentukan satu kunci yang sesuai dengan pilihan terisi.");
    }
  }
  if (destination === "pretest") {
    if (question.question_type !== "multiple_choice") errors.push("Pre-test menggunakan pilihan ganda.");
    if (question.question_text.length > 1500) errors.push("Pertanyaan melebihi 1.500 karakter.");
    if (question.options.some(({ text }) => text.length > 400)) errors.push("Pilihan jawaban melebihi 400 karakter.");
    if (question.topic.length > 100) errors.push("Topik melebihi 100 karakter.");
  }
  return { ...question, errors, isValid: errors.length === 0 };
}

export function parseQuizImport(
  text: string, type: QuizQuestionType, destination: QuestionImportDestination = "bank",
): ParsedImportQuestion[] {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const starts = [...source.matchAll(/^[ \t]*(\d+)\.(?:[ \t]+(.*))?$/gm)];
  return starts.map((start, index) => {
    const segments = [{ field: "prompt", lines: [start[2] ?? ""] }];
    const lines = source.slice(start.index + start[0].length, starts[index + 1]?.index).replace(/^\n/, "").split("\n");

    for (const line of lines) {
      const value = line.trim();
      const field = /^(kunci|poin|panduan|topik)\s*:\s*(.*)$/i.exec(value);
      const option = type === "multiple_choice" ? /^([A-E])[.)]\s*(.*)$/i.exec(value) : null;
      if (field) segments.push({ field: field[1].toLowerCase(), lines: [field[2]] });
      else if (option) segments.push({ field: option[1].toUpperCase(), lines: [option[2]] });
      else segments[segments.length - 1].lines.push(value);
    }
    const valueOf = (field: string) => segments.find((segment) => segment.field === field)?.lines.join("\n").trim() ?? "";
    const errors: string[] = [];
    for (const name of ["kunci", "poin", "panduan", "topik"]) {
      if (segments.filter(({ field }) => field === name).length > 1) errors.push(`Isi ${name} satu kali per soal.`);
    }
    if (segments.some(({ field }) => field === "poin") && !valueOf("poin")) errors.push("Isi poin atau hapus baris Poin.");
    if (type === "essay" && valueOf("kunci")) errors.push("Gunakan panduan penilaian untuk soal esai.");
    if (type === "multiple_choice" && valueOf("panduan")) errors.push("Gunakan kunci untuk soal pilihan ganda.");
    return validateImportedQuestion({
      question_text: valueOf("prompt"), question_type: type,
      options: segments.filter(({ field }) => /^[A-E]$/.test(field))
        .map(({ field, lines }) => ({ label: field, text: lines.join("\n").trim() }))
        .sort((left, right) => left.label.localeCompare(right.label)),
      correct_answer: valueOf("kunci").toUpperCase(), grading_guide: valueOf("panduan"),
      points: importedQuestionPoints(valueOf("poin"), destination), topic: valueOf("topik"),
      reference: `Soal ${start[1]}`,
    }, destination, errors);
  });
}

export function quizAttemptStatusLabel(status: string) {
  const labels: Record<string, string> = {
    ongoing: "Sedang dikerjakan",
    submitted: "Terkumpul",
    pending_review: "Menunggu penilaian",
    graded: "Sudah dinilai",
    abandoned: "Dibatalkan",
  };
  return labels[status] ?? status;
}
