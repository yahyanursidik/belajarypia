import Papa from "papaparse";
import { importedQuestionPoints, parseQuizImport, validateImportedQuestion, type ParsedImportQuestion, type QuestionImportDestination, type QuizQuestionType } from "./quiz.ts";

export type QuestionImportFormat = "txt" | "csv";
const questionImportMaxBytes = 1024 * 1024;

const choiceLetters = ["A", "B", "C", "D", "E"];
const choiceColumns = choiceLetters.map((letter) => `pilihan_${letter.toLowerCase()}`);

export function questionImportTemplate(format: QuestionImportFormat, type: QuizQuestionType, destination: QuestionImportDestination) {
  const name = destination === "pretest" ? "template-impor-pre-test" : type === "essay" ? "template-impor-soal-esai" : "template-impor-soal";
  return `/${name}.${format}`;
}

export async function readQuestionImportFile(file: File): Promise<{ format: QuestionImportFormat; text: string }> {
  const format = file.name.split(".").at(-1)?.toLowerCase();
  if (format !== "txt" && format !== "csv") throw new Error("Pilih berkas .txt atau .csv.");
  if (file.size > questionImportMaxBytes) throw new Error("Ukuran berkas maksimal 1 MB. Bagi soal ke beberapa berkas.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error("Berkas tidak dapat dibaca. Simpan sebagai TXT atau CSV UTF-8 lalu pilih kembali.");
  }
  if (!text.trim()) throw new Error("Berkas soal kosong. Isi template lalu pilih kembali.");
  return { format, text };
}

export function parseQuestionSource(
  text: string, format: QuestionImportFormat, type: QuizQuestionType, destination: QuestionImportDestination,
): { questions: ParsedImportQuestion[]; error?: string; notice?: string } {
  const source = text.replace(/^\uFEFF/, "");
  if (!source.trim()) return { questions: [] };
  if (new TextEncoder().encode(source).length > questionImportMaxBytes) return { questions: [], error: "Ukuran sumber maksimal 1 MB. Bagi soal menjadi beberapa berkas." };
  if (source.includes("\0")) return { questions: [], error: "Sumber harus berupa teks UTF-8." };
  if (format === "txt") {
    const questions = parseQuizImport(source, type, destination);
    if (!questions.length) return { questions, error: "Awali setiap soal dengan nomor dan titik, misalnya 1. Pertanyaan." };
    const notice = /^\s*\d+\.(?:[ \t]|\r?\n|$)/.test(source) ? undefined : "Teks sebelum nomor soal pertama akan dilewati.";
    return { questions, notice };
  }

  const separator = /^sep=([,;])[ \t]*(?:\r?\n|$)/i.exec(source);
  const csv = separator ? source.slice(separator[0].length) : source;
  const header = csv.trimStart().split(/\r?\n/, 1)[0];
  const delimiter = separator?.[1] ?? (header.includes(";") && !header.includes(",") ? ";" : ",");
  const { data, errors } = Papa.parse<string[]>(csv, { delimiter, skipEmptyLines: "greedy" });
  if (errors.length) return { questions: [], error: "Format CSV belum terbaca. Periksa tanda kutip atau isi kembali template CSV." };
  const [headers = [], ...records] = data;
  const names = headers.map((name) => name.trim().toLowerCase());
  const allowed = ["pertanyaan", "poin", ...(type === "essay" ? ["panduan"] : ["kunci", ...choiceColumns]),
    ...(destination === "pretest" ? ["topik"] : [])];
  if (!names.includes("pertanyaan") || (type === "multiple_choice" && (
    !names.includes("kunci") || choiceColumns.filter((column) => names.includes(column)).length < 2
  )) || names.some((name) => !allowed.includes(name)) || new Set(names).size !== names.length) {
    return { questions: [], error: "Judul kolom CSV tidak sesuai dengan jenis soal. Unduh template yang sesuai dan pertahankan baris judulnya." };
  }
  if (!records.length) return { questions: [], error: "Isi setidaknya satu baris soal di bawah judul kolom." };

  return { questions: records.map((record, index) => {
    const cell = (name: string) => record[names.indexOf(name)]?.trim() ?? "";
    const options = type === "essay" ? [] : choiceLetters.map((label, i) => ({ label, text: cell(choiceColumns[i]) })).filter(({ text }) => text);
    return validateImportedQuestion({
      question_text: cell("pertanyaan"), question_type: type, options,
      correct_answer: cell("kunci").toUpperCase(), grading_guide: cell("panduan"),
      points: importedQuestionPoints(cell("poin"), destination), topic: cell("topik"),
      reference: `Baris data ${index + 1}`,
    }, destination, record.slice(names.length).some((value) => value.trim()) ? ["Ada data di luar kolom template pada baris ini."] : []);
  }) };
}
