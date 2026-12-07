import { useId, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import { parseQuestionSource, questionImportTemplate, readQuestionImportFile, type QuestionImportFormat } from "../../lib/questionImport";
import type { ParsedImportQuestion, QuestionImportDestination, QuizQuestionType } from "../../lib/quiz";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ProgramDialog } from "./ProgramDialog";

const pageSize = 8;

export function QuestionImportDialog({ destination, description, remaining, onImport, onClose }: {
  destination: QuestionImportDestination;
  description: string;
  remaining?: number;
  onImport: (questions: ParsedImportQuestion[]) => void | Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const submitting = useRef(false);
  const [source, setSource] = useState("");
  const [format, setFormat] = useState<QuestionImportFormat>("txt");
  const [type, setType] = useState<QuizQuestionType>("multiple_choice");
  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [invalidOnly, setInvalidOnly] = useState(false);
  const parsed = useMemo(() => parseQuestionSource(source, format, type, destination), [destination, format, source, type]);
  const valid = useMemo(() => parsed.questions.filter((question) => question.isValid), [parsed]);
  const invalidCount = parsed.questions.length - valid.length;
  const filtered = invalidOnly && invalidCount ? parsed.questions.filter((question) => !question.isValid) : parsed.questions;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const shown = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const tooMany = remaining !== undefined && valid.length > remaining;
  const actionLabel = destination === "pretest" ? "Tambahkan" : "Impor";

  function changeSource(text: string) {
    setSource(text);
    setPage(1);
    setInvalidOnly(false);
    setFileError("");
    setSaveError("");
  }

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setSaveError("");
    setReading(true);
    try {
      const { format, text } = await readQuestionImportFile(file);
      setFormat(format);
      setFileName(file.name);
      changeSource(text);
    } catch (problem) {
      setFileError(problem instanceof Error ? problem.message : "Berkas soal belum dapat dibaca.");
    } finally {
      setReading(false);
    }
  }

  async function submit() {
    if (submitting.current || reading || fileError || parsed.error || !valid.length || tooMany) return;
    submitting.current = true;
    setBusy(true);
    setSaveError("");
    try {
      await onImport(valid);
      onClose();
    } catch (problem) {
      setSaveError(problem instanceof Error ? problem.message : "Soal belum dapat diimpor. Coba lagi.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <ProgramDialog title="Impor soal" description={description} wide busy={busy} error={saveError} onClose={onClose}>
      <form className="question-import" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="question-import-layout">
          <section className="question-import-section" aria-labelledby={`${id}-source`}>
            <h3 id={`${id}-source`}>Sumber soal</h3>
            <div className="question-import-settings">
              {destination === "bank" && <label>Jenis soal
                <select className="field-control" value={type} onChange={(event) => {
                  setType(event.target.value as QuizQuestionType);
                  changeSource(source);
                }}>
                  <option value="multiple_choice">Pilihan ganda</option><option value="essay">Esai</option>
                </select>
              </label>}
              <label>Format sumber
                <select className="field-control" value={format} onChange={(event) => {
                  setFormat(event.target.value as QuestionImportFormat);
                  changeSource(source);
                }}>
                  <option value="txt">Teks (.txt)</option><option value="csv">Spreadsheet (.csv)</option>
                </select>
              </label>
            </div>
            <div className="question-import-template">
              <Button type="button" variant="outline" asChild>
                <a href={questionImportTemplate(format, type, destination)} download><Download size={16} aria-hidden="true" /> Unduh template {format.toUpperCase()}</a>
              </Button>
              <p>{format === "csv" ? "Isi template di spreadsheet dan simpan sebagai CSV UTF-8. Pertahankan judul kolom."
                : type === "essay" ? "Awali soal dengan nomor dan titik. Baris Panduan dan Poin dapat diisi sesuai kebutuhan."
                  : `Awali soal dengan nomor dan titik. Gunakan pilihan A sampai E dan satu baris Kunci.${destination === "pretest" ? " Isi Topik untuk mengelompokkan hasil." : ""}`}</p>
            </div>
            <label>Pilih berkas TXT atau CSV
              <Input type="file" accept=".txt,.csv,text/plain,text/csv" disabled={reading}
                onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void loadFile(file); }} />
            </label>
            {reading && <p role="status">Membaca berkas…</p>}
            {fileName && <p className="question-import-muted" role="status">Sumber dimuat dari {fileName}.</p>}
            {fileError && <p className="program-error" role="alert">{fileError}</p>}
            <label>Teks sumber soal
              <textarea className="field-control question-import-source" disabled={reading}
                rows={8} value={source} onChange={(event) => { setFileName(""); changeSource(event.target.value); }}
                placeholder="Tempel isi template atau pilih berkas di atas." />
            </label>
          </section>
          <section className="question-import-section question-import-review" aria-labelledby={`${id}-preview`}>
            <div className="question-import-preview-heading">
              <h3 id={`${id}-preview`}>Pratinjau</h3>
              {parsed.questions.length > 0 && <p role="status">{valid.length} valid{invalidCount > 0 ? ` · ${invalidCount} perlu diperbaiki` : ""}</p>}
            </div>
            {remaining !== undefined && <p className="question-import-muted">Sisa kapasitas pre-test {remaining} soal.</p>}
            {parsed.notice && <p className="question-import-muted" role="status">{parsed.notice}</p>}
            {parsed.error ? <p className="program-error" role="alert">{parsed.error}</p> : parsed.questions.length ? <>
              {invalidCount > 0 && <label className="question-import-check">
                <input type="checkbox" checked={invalidOnly} onChange={(event) => { setInvalidOnly(event.target.checked); setPage(1); }} />
                Tampilkan soal yang perlu diperbaiki
              </label>}
              <ol className="question-import-items">
                {shown.map((question, index) => <li key={`${currentPage}-${index}`}>
                  <div className="question-import-item-meta">
                    <span>{question.reference}</span>
                    {Number.isInteger(question.points) && question.points > 0 && <span>{question.points} poin</span>}
                  </div>
                  <p className="font-semibold whitespace-pre-wrap">{question.question_text || "Pertanyaan kosong"}</p>
                  {destination === "pretest" && question.topic && <p className="question-import-muted">{question.topic}</p>}
                  {question.options.length > 0 && <ul className="question-import-choices">
                    {question.options.map((option, optionIndex) => <li key={optionIndex}>
                      <span>{option.label}. {option.text}</span>{option.label === question.correct_answer && <strong>Kunci</strong>}
                    </li>)}
                  </ul>}
                  {question.grading_guide && <p className="question-import-muted whitespace-pre-wrap">Panduan penilaian<br />{question.grading_guide}</p>}
                  {question.errors.length > 0 && <ul className="question-import-issues">
                    {question.errors.map((error) => <li key={error}>{error}</li>)}
                  </ul>}
                </li>)}
              </ol>
              {pages > 1 && <nav className="question-import-actions" aria-label="Halaman pratinjau">
                <Button type="button" variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Sebelumnya</Button>
                <span className="question-import-muted">{currentPage} / {pages}</span>
                <Button type="button" variant="outline" size="sm" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Berikutnya</Button>
              </nav>}
            </> : <p className="question-import-muted">Soal dan kunci jawaban akan tampil setelah sumber diisi.</p>}
            {tooMany && <p role="alert" className="program-error">Kurangi soal valid hingga {remaining} agar sesuai kapasitas pre-test.</p>}
          </section>
        </div>
        <footer className="question-import-footer">
          {invalidCount > 0 && valid.length > 0 && <p className="question-import-muted">{invalidCount} soal yang perlu diperbaiki akan dilewati.</p>}
          <div className="question-import-actions">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
            <Button type="submit" disabled={busy || reading || !!fileError || !valid.length || tooMany}>
              {busy ? "Menyimpan…" : `${actionLabel} ${valid.length || ""} soal${valid.length && invalidCount ? " valid" : ""}`}
            </Button>
          </div>
        </footer>
      </form>
    </ProgramDialog>
  );
}
