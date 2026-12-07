import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, BookOpen, Plus, Trash2, Upload } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuthSession } from "../../app/providers/authSessionContext";
import { pretestPurposeLabels, pretestQuestionRange, type PretestConfig, type PretestQuestion as Question, type PretestVersion } from "../../lib/admissionPretest";
import { pretestBackendMissing, pretestSubmissionReady } from "../../lib/admissionPretestData";
import { admissionMutationError } from "../../lib/admissionWorkspace";
import { formatWibDateTime } from "../../lib/dateRange";
import { supabase } from "../../lib/supabase";
import { QuestionImportDialog } from "../programs/QuestionImportDialog";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Input } from "../ui/input";
import { AdmissionPretestResultSettings } from "./AdmissionPretestResultSettings";
import { PretestQuestion } from "./PretestQuestion";
import { PretestQuestionPages } from "./PretestQuestionPages";

const emptyConfig: PretestConfig = { title: "", instructions: "", purpose: "diagnostic", passing_score: null, questions: [] };
const newQuestion = (): Question => ({ prompt: "", topic: "", options: ["", ""], correct: -1, points: 1 });
type StoredDraft = { version: string | null; retired: string | null; draft: PretestConfig };

function issue(config: PretestConfig) {
  if (!config.title.trim()) return { message: "Isi judul pre-test." };
  const minimum = config.passing_score ?? 0;
  if (config.purpose === "selection" && (!Number.isInteger(minimum) || minimum < 1 || minimum > 100)) {
    return { message: "Nilai minimum harus bilangan bulat dari 1 sampai 100." };
  }
  if (!config.questions.length) return { message: "Tambahkan sedikitnya satu soal." };
  for (const [index, question] of config.questions.entries()) {
    const options = question.options.map((option) => option.trim().toLocaleLowerCase("id-ID"));
    if (!question.prompt.trim() || options.some((option) => !option) || new Set(options).size !== options.length
      || question.correct < 0 || question.correct >= options.length || !Number.isInteger(question.points)
      || question.points < 1 || question.points > 100) {
      return { index, message: `Lengkapi teks dan pilihan unik pada soal ${index + 1}. Pilih kunci dan masukkan bobot 1 sampai 100.` };
    }
  }
  return null;
}

export function AdmissionPretestEditor({ programId, bankPath }: { programId: string; bankPath: string }) {
  const { user } = useAuthSession();
  const [version, setVersion] = useState<PretestVersion | null>(null);
  const [draft, setDraft] = useState<PretestConfig>(emptyConfig);
  const [editor, setEditor] = useState<"loading" | "ready" | "stale" | "missing" | "error">("loading");
  const [receiptReady, setReceiptReady] = useState(false);
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [pageAt, setPageAt] = useState(0);
  const [confirmation, setConfirmation] = useState<"publish" | "retire" | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [previewAnswer, setPreviewAnswer] = useState<number>();
  const [importBank, setImportBank] = useState(false);
  const [importFile, setImportFile] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [focusNew, setFocusNew] = useState(false);
  const questionField = useRef<HTMLTextAreaElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const storage = `ypia:pretest-draft:${user?.id ?? "unknown"}:${programId}`;
  const active = !!version && !version.retired_at;
  const questionRange = pretestQuestionRange(draft.questions.length, pageAt);

  useEffect(() => {
    const controller = new AbortController();
    setEditor("loading");
    setError("");
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("admin_get_admission_pretest", { p_program_id: programId })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) {
          setEditor(pretestBackendMissing(error) ? "missing" : "error");
          return;
        }
        const ready = await pretestSubmissionReady(controller.signal);
        if (controller.signal.aborted) return;
        const current = data as PretestVersion | null;
        setVersion(current);
        setReceiptReady(ready);
        let saved: StoredDraft | null = null;
        try {
          saved = JSON.parse(sessionStorage.getItem(storage) ?? "null");
        } catch {
          saved = null;
        }
        const stale = saved && (saved.version !== (current?.id ?? null) || saved.retired !== (current?.retired_at ?? null));
        setDraft(saved?.draft ?? current ?? emptyConfig);
        setEditor(stale ? "stale" : "ready");
      } catch {
        if (!controller.signal.aborted) setEditor("error");
      }
    })();
    return () => controller.abort();
  }, [programId, reload, storage]);

  useEffect(() => {
    if (editor !== "ready") return;
    try {
      if (JSON.stringify(draft) === JSON.stringify(version ?? emptyConfig)) sessionStorage.removeItem(storage);
      else sessionStorage.setItem(storage, JSON.stringify({ version: version?.id ?? null, retired: version?.retired_at ?? null, draft }));
    } catch {
      // The draft remains editable in this tab.
    }
  }, [draft, editor, storage, version]);

  useEffect(() => {
    if (focusNew) {
      questionField.current?.focus();
      setFocusNew(false);
    }
  }, [focusNew]);
  useEffect(() => { if (error) errorMessage.current?.focus(); }, [error]);

  function change(patch: Partial<PretestConfig>) {
    setDraft((current) => ({ ...current, ...patch }));
    setError("");
    setMessage("");
  }

  function editQuestion(index: number, patch: Partial<Question>) {
    change({ questions: draft.questions.map((question, position) => position === index ? { ...question, ...patch } : question) });
  }

  function showQuestion(index: number) {
    setPageAt(index);
    setOpen(index);
  }

  function addQuestions(questions: Question[]) {
    showQuestion(draft.questions.length);
    setFocusNew(true);
    change({ questions: [...draft.questions, ...questions] });
  }

  function moveQuestion(index: number, step: -1 | 1) {
    const questions = [...draft.questions];
    const [question] = questions.splice(index, 1);
    questions.splice(index + step, 0, question);
    change({ questions });
    showQuestion(index + step);
  }

  function openPreview() {
    setPreview(0);
    setPreviewAnswer(undefined);
  }

  function validate(action: "preview" | "publish") {
    const invalid = issue(draft);
    if (invalid) {
      setError(invalid.message);
      if (invalid.index !== undefined) showQuestion(invalid.index);
      return;
    }
    if (action === "preview") openPreview();
    else setConfirmation("publish");
  }

  async function save() {
    if (busy || !confirmation) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("admin_publish_admission_pretest", {
        p_program_id: programId, p_expected_id: version?.id ?? null, p_expected_retired_at: version?.retired_at ?? null,
        p_config: confirmation === "retire" ? null : {
          title: draft.title, instructions: draft.instructions, purpose: draft.purpose,
          passing_score: draft.passing_score, questions: draft.questions,
        },
      });
      if (error) throw error;
      const published = data as PretestVersion | null;
      if (!published?.id) throw new Error("Penyimpanan belum terkonfirmasi. Muat ulang pengaturan pre-test.");
      setVersion(published);
      if (confirmation === "publish") setDraft(published);
      setMessage(confirmation === "publish" ? "Pre-test diterbitkan untuk pendaftar baru." : "Pre-test dinonaktifkan untuk pendaftar baru.");
    } catch (problem) {
      setError(admissionMutationError(problem));
    } finally {
      setConfirmation(null);
      setBusy(false);
    }
  }

  if (editor === "loading") return <p className="program-loading" role="status">Memuat pengaturan pre-test…</p>;
  if (editor === "missing" || editor === "error") return (
    <div className="admission-workspace-alert" role="status">
      <p>{editor === "missing" ? "Pengaturan pre-test akan tersedia setelah layanan pendaftaran diperbarui." : "Pengaturan pre-test belum dapat dimuat."}</p>
      <Button variant="outline" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
    </div>
  );

  return (
    <section className="program-panel pretest-editor" aria-labelledby="pretest-editor-heading">
      <header className="pretest-heading">
        <div>
          <h3 id="pretest-editor-heading">Pre-test pendaftaran</h3>
          <p>Soal diberikan setelah formulir terkirim. Versi baru berlaku untuk pendaftar berikutnya.</p>
        </div>
        <span className={`admission-badge admission-tone-${active ? "emerald" : "slate"}`}>{active ? "Aktif" : "Belum aktif"}</span>
      </header>
      {version && <p className="text-sm text-muted-foreground">{active ? "Terbit" : "Dinonaktifkan"} pada {formatWibDateTime(version.retired_at ?? version.published_at)} WIB.</p>}
      {!receiptReady && <p className="program-notice">Penerbitan tersedia setelah layanan tautan pre-test siap. <button type="button" className="underline" onClick={() => setReload((value) => value + 1)}>Periksa lagi</button></p>}
      {editor === "stale" && <div className="admission-workspace-alert" role="alert">
        <p>Versi tersimpan berubah sejak draf ini dibuat.</p>
        <Button variant="outline" onClick={() => { setDraft(version ?? emptyConfig); setEditor("ready"); }}>Gunakan versi tersimpan</Button>
      </div>}
      <AdmissionPretestResultSettings programId={programId} />
      <div className="pretest-editor-settings">
        <label className="pretest-field pretest-wide">Judul pre-test
          <Input value={draft.title} maxLength={120} onChange={(event) => change({ title: event.target.value })} />
        </label>
        <label className="pretest-field pretest-wide">Petunjuk untuk pendaftar (opsional)
          <textarea className="field-control min-h-24" maxLength={2000} value={draft.instructions}
            onChange={(event) => change({ instructions: event.target.value })} />
        </label>
        <label className="pretest-field">Tujuan
          <select className="field-control" value={draft.purpose} onChange={(event) => {
            const purpose = event.target.value as PretestConfig["purpose"];
            change({ purpose, passing_score: purpose === "selection" ? draft.passing_score ?? 70 : null });
          }}>
            {Object.entries(pretestPurposeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <small>{draft.purpose === "selection"
            ? "Pendaftar harus mencapai nilai minimum agar panitia dapat menyetujui seleksi atau menerima pendaftar."
            : "Panitia dapat menggunakan hasil untuk menentukan kebutuhan belajar dan penempatan kelas."}</small>
        </label>
        {draft.purpose === "selection" && <label className="pretest-field">Nilai minimum (1–100)
          <Input type="number" min={1} max={100} value={draft.passing_score ?? ""}
            onChange={(event) => change({ passing_score: event.target.value ? Number(event.target.value) : null })} />
        </label>}
      </div>
      <section className="pretest-editor-questions" aria-labelledby="pretest-questions-heading">
        <header className="pretest-heading">
          <div>
            <h4 id="pretest-questions-heading">Soal pilihan ganda</h4>
            <p>{draft.questions.length ? `${draft.questions.length} soal · ${draft.questions.reduce((points, question) => points + question.points, 0)} poin` : "Susun soal, ambil dari bank, atau impor dari template."}</p>
          </div>
          <div className="pretest-actions">
            <Button variant="outline" onClick={() => setImportBank(true)}><BookOpen size={16} />Dari bank soal</Button>
            <Button variant="outline" onClick={() => setImportFile(true)}><Upload size={16} />Impor soal</Button>
            <Button variant="outline" onClick={() => addQuestions([newQuestion()])}><Plus size={16} />Tambah soal</Button>
          </div>
        </header>
        <PretestQuestionPages total={draft.questions.length} start={questionRange.start}
          onChange={(index) => { setPageAt(index); setOpen(null); }} />
        <ol className="pretest-question-list">
          {draft.questions.slice(questionRange.start, questionRange.end).map((question, offset) => {
            const index = questionRange.start + offset;
            return <li key={index}>
              <button type="button" className="pretest-question-toggle" aria-expanded={open === index}
                aria-controls={`pretest-editor-question-${index}`} onClick={() => setOpen(open === index ? null : index)}>
                <span>Soal {index + 1}</span><strong>{question.prompt.trim() || "Pertanyaan baru"}</strong>
              </button>
              {open === index && <div id={`pretest-editor-question-${index}`} className="pretest-question-fields">
                <label className="pretest-field">Pertanyaan
                  <textarea className="field-control min-h-20" ref={questionField} maxLength={1500} value={question.prompt}
                    onChange={(event) => editQuestion(index, { prompt: event.target.value })} />
                </label>
                <div className="pretest-editor-settings">
                  <label className="pretest-field">Topik (opsional)
                    <Input maxLength={100} value={question.topic} onChange={(event) => editQuestion(index, { topic: event.target.value })} />
                    <small>Gunakan nama topik yang sama untuk mengelompokkan hasil.</small>
                  </label>
                  <label className="pretest-field">Bobot (1–100)
                    <Input type="number" min={1} max={100} value={question.points || ""}
                      onChange={(event) => editQuestion(index, { points: Number(event.target.value) })} />
                  </label>
                </div>
                <fieldset className="pretest-key-fields">
                  <legend>Pilihan jawaban</legend>
                  <p>Pilih satu jawaban benar.</p>
                  {question.options.map((option, optionIndex) => (
                    <div key={optionIndex} className="pretest-key-row">
                      <label title="Tandai sebagai jawaban benar">
                        <input type="radio" name={`key-${index}`} aria-label={`Jawaban benar pilihan ${optionIndex + 1}`}
                          checked={question.correct === optionIndex} onChange={() => editQuestion(index, { correct: optionIndex })} />
                      </label>
                      <Input value={option} maxLength={400} aria-label={`Pilihan jawaban ${optionIndex + 1}`}
                        onChange={(event) => editQuestion(index, { options: question.options.map((value, i) => i === optionIndex ? event.target.value : value) })} />
                      {question.options.length > 2 && <Button size="icon" variant="ghost" aria-label={`Hapus pilihan ${optionIndex + 1}`}
                        onClick={() => editQuestion(index, {
                          options: question.options.filter((_, i) => i !== optionIndex),
                          correct: question.correct === optionIndex ? -1 : question.correct - Number(question.correct > optionIndex),
                        })}><Trash2 size={16} /></Button>}
                    </div>
                  ))}
                  {question.options.length < 5 && <Button size="sm" variant="outline"
                    onClick={() => editQuestion(index, { options: [...question.options, ""] })}><Plus size={15} />Tambah pilihan</Button>}
                </fieldset>
                <div className="pretest-actions">
                  <Button size="icon" variant="outline" aria-label="Pindahkan soal ke atas" disabled={index === 0} onClick={() => moveQuestion(index, -1)}><ArrowUp size={17} /></Button>
                  <Button size="icon" variant="outline" aria-label="Pindahkan soal ke bawah" disabled={index === draft.questions.length - 1} onClick={() => moveQuestion(index, 1)}><ArrowDown size={17} /></Button>
                  <Button variant="ghost" onClick={() => { change({ questions: draft.questions.filter((_, i) => index !== i) }); setOpen(null); }}><Trash2 size={16} />Hapus soal</Button>
                </div>
              </div>}
            </li>;
          })}
        </ol>
      </section>
      {error && <p className="program-error" role="alert" tabIndex={-1} ref={errorMessage}>{error}</p>}
      {message && <p className="admission-notice" role="status">{message}</p>}
      <footer className="pretest-actions pretest-editor-footer">
        {active && <Button variant="ghost" disabled={editor !== "ready" || busy} onClick={() => setConfirmation("retire")}>Nonaktifkan</Button>}
        <Button variant="outline" onClick={() => validate("preview")}>Pratinjau</Button>
        <Button disabled={editor !== "ready" || !receiptReady || busy} onClick={() => validate("publish")}>
          {active ? "Terbitkan versi baru" : "Terbitkan pre-test"}
        </Button>
      </footer>
      {preview !== null && draft.questions[preview] && <Dialog title="Pratinjau pre-test" onClose={() => setPreview(null)}>
        <div className="pretest-preview">
          <p className="text-sm text-muted-foreground">Soal {preview + 1} dari {draft.questions.length}</p>
          <PretestQuestion question={draft.questions[preview]} index={preview} answer={previewAnswer} onAnswer={setPreviewAnswer} />
          <div className="pretest-actions">
            <Button variant="outline" disabled={preview === 0} onClick={() => { setPreview(preview - 1); setPreviewAnswer(undefined); }}>Sebelumnya</Button>
            <Button disabled={preview === draft.questions.length - 1} onClick={() => { setPreview(preview + 1); setPreviewAnswer(undefined); }}>Berikutnya</Button>
          </div>
        </div>
      </Dialog>}
      {confirmation && <Dialog title={confirmation === "retire" ? "Nonaktifkan pre-test?" : "Terbitkan pre-test?"}
        busy={busy} onClose={() => setConfirmation(null)}>
        <div className="pretest-preview">
          <p>{confirmation === "retire" ? "Pendaftar berikutnya tidak akan mendapat pre-test. Pendaftar yang sudah mendapat soal dapat melanjutkan." : `Pendaftar berikutnya akan mendapat ${draft.questions.length} soal. Pendaftar yang sudah mendapat soal tetap mengerjakan versi mereka.`}</p>
          <div className="pretest-actions">
            <Button variant="outline" disabled={busy} onClick={() => setConfirmation(null)}>Batal</Button>
            <Button disabled={busy} onClick={() => void save()}>{busy ? "Menyimpan…" : confirmation === "retire" ? "Nonaktifkan" : "Terbitkan"}</Button>
          </div>
        </div>
      </Dialog>}
      {importBank && <PretestBankPicker programId={programId} bankPath={bankPath} onClose={() => setImportBank(false)}
        onImport={(questions) => { setImportBank(false); addQuestions(questions); }} />}
      {importFile && <QuestionImportDialog destination="pretest" description="Tambahkan soal pilihan ganda ke draf pre-test."
        onImport={(questions) => {
          addQuestions(questions.map((question) => ({
            prompt: question.question_text, topic: question.topic,
            options: question.options.map(({ text }) => text),
            correct: question.options.findIndex(({ label }) => label === question.correct_answer), points: question.points,
          })));
          setMessage(`${questions.length} soal ditambahkan ke draf pre-test.`);
        }} onClose={() => setImportFile(false)} />}
    </section>
  );
}

type BankQuestion = {
  id: string;
  question_text: string;
  options: string[] | null;
  correct_answer: string | null;
  points: number | null;
  question_banks: { name: string };
};

function PretestBankPicker({ programId, bankPath, onImport, onClose }: {
  programId: string;
  bankPath: string;
  onImport: (questions: Question[]) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<{ id: string; question: Question }[] | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setItems(null);
    setSelected(new Set());
    void (async () => {
      const questions: { id: string; question: Question }[] = [];
      for (let offset = 0; ; offset += 250) {
        const { data, error } = await supabase.from("question_bank_items")
          .select("id,question_text,options,correct_answer,points,question_banks!inner(name,program_id)")
          .eq("question_banks.program_id", programId).eq("question_type", "multiple_choice")
          .order("id").range(offset, offset + 249).abortSignal(controller.signal).overrideTypes<BankQuestion[], { merge: false }>();
        if (controller.signal.aborted) return;
        if (error) { setError(true); return; }
        for (const item of data ?? []) {
          if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 5 || !item.correct_answer) continue;
          const correct = item.options.indexOf(item.correct_answer);
          if (correct < 0) continue;
          const points = item.points ?? 1;
          questions.push({ id: item.id, question: {
            prompt: item.question_text, topic: item.question_banks.name.slice(0, 100), options: item.options, correct,
            points: Number.isInteger(points) && points >= 1 && points <= 100 ? points : 1,
          } });
        }
        if ((data?.length ?? 0) < 250) { setItems(questions); return; }
      }
    })().catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [programId, reload]);
  const filtered = items?.filter(({ question }) => `${question.topic} ${question.prompt}`.toLocaleLowerCase("id-ID").includes(query.trim().toLocaleLowerCase("id-ID")));
  const allFilteredSelected = !!filtered?.length && filtered.every(({ id }) => selected.has(id));
  return (
    <Dialog title="Ambil dari bank soal" onClose={onClose}>
      <div className="pretest-preview">
        <label className="pretest-field">Cari soal atau nama bank
          <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="pretest-actions">
          <Button asChild size="sm" variant="ghost"><Link to={bankPath} target="_blank" rel="noopener noreferrer">Kelola Bank Soal (tab baru)</Link></Button>
          <Button size="sm" variant="ghost" disabled={!items} onClick={() => setReload((value) => value + 1)}>Muat ulang soal</Button>
          {!!filtered?.length && <Button size="sm" variant="outline" onClick={() => setSelected((current) => {
            const next = new Set(current);
            for (const { id } of filtered) {
              if (allFilteredSelected) next.delete(id);
              else next.add(id);
            }
            return next;
          })}>{allFilteredSelected ? "Lepas pilihan hasil pencarian" : "Pilih semua hasil pencarian"}</Button>}
        </div>
        {error ? <div className="admission-workspace-alert" role="alert">
          <p>Bank soal belum dapat dimuat.</p><Button variant="outline" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
        </div> : !filtered ? <p role="status">Memuat soal…</p> : !filtered.length ?
          <p className="text-sm text-muted-foreground">{items?.length ? "Tidak ada soal yang cocok." : "Belum ada soal pilihan ganda dengan kunci jawaban di bank program ini."}</p> : (
            <div className="pretest-bank-list">
              {filtered.map(({ id, question }) => <label key={id}>
                <input type="checkbox" checked={selected.has(id)} onChange={(event) => {
                  const checked = event.target.checked;
                  setSelected((current) => {
                    const next = new Set(current);
                    if (checked) next.add(id);
                    else next.delete(id);
                    return next;
                  });
                }} />
                <span><strong>{question.prompt}</strong><small>{question.topic}</small></span>
              </label>)}
            </div>
          )}
        <div className="pretest-actions">
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button disabled={!selected.size} onClick={() => onImport((items ?? []).filter(({ id }) => selected.has(id)).map(({ question }) => question))}>
            Tambahkan {selected.size || ""} soal
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
