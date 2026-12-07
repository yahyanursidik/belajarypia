import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, ClipboardList } from "lucide-react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuthSession } from "../../app/providers/authSessionContext";
import { PretestQuestion } from "../../components/admission/PretestQuestion";
import { PretestReceiptLink } from "../../components/admission/PretestReceiptLink";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import {
  getPretestReceipt, pretestKeyPattern, pretestPath, pretestPurposeLabels, pretestScore, pretestStatusLabels,
  pretestStatusTones, savePretestReceipt, type CandidatePretest, type PretestAnswerMap,
} from "../../lib/admissionPretest";
import { admissionMutationError } from "../../lib/admissionWorkspace";
import { supabase } from "../../lib/supabase";

const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function draftKey(attempt: CandidatePretest) {
  return `ypia:pretest-answers:${attempt.choice_id}:${attempt.attempt_no}`;
}

function restoreDraft(attempt: CandidatePretest): PretestAnswerMap {
  try {
    const item = JSON.parse(sessionStorage.getItem(draftKey(attempt)) ?? "null");
    if (item?.version === attempt.updated_at && item.answers && typeof item.answers === "object") return item.answers;
  } catch {
    // Server drafts remain available when browser storage is unavailable.
  }
  return attempt.answers ?? {};
}

export function AdmissionPretestPage() {
  const { programId } = useParams();
  const [search] = useSearchParams();
  const rawChoice = search.get("pengajuan");
  const choiceId = rawChoice && uuidPattern.test(rawChoice) ? rawChoice : null;
  return (
    <div className="pretest-page">
      <Button asChild variant="ghost" className="pretest-back"><Link to="/cek-status"><ArrowLeft size={17} />Cek status pendaftaran</Link></Button>
      {programId && uuidPattern.test(programId) && (!rawChoice || choiceId)
        ? <PretestAttemptScreen key={`${programId}/${choiceId ?? "latest"}`} programId={programId} choiceId={choiceId} />
        : <section className="pretest-sheet"><h1>Pre-test tidak tersedia</h1><p>Buka kembali pre-test dari halaman Cek Status atau gunakan tautan pribadi yang Anda simpan.</p></section>}
    </div>
  );
}

function PretestAttemptScreen({ programId, choiceId }: { programId: string; choiceId: string | null }) {
  const { isLoading, user } = useAuthSession();
  const location = useLocation();
  const navigate = useNavigate();
  const shared = new URLSearchParams(location.hash.slice(1)).get("akses");
  const sharedKey = shared && pretestKeyPattern.test(shared) ? shared : null;
  const [cachedKey, setCachedKey] = useState(() => getPretestReceipt(programId, choiceId));
  const accessKey = sharedKey ?? cachedKey;
  const [attempt, setAttempt] = useState<CandidatePretest | null>(null);
  const [answers, setAnswers] = useState<PretestAnswerMap>({});
  const [index, setIndex] = useState(0);
  const [started, setStarted] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const focusQuestion = useRef(false);

  useEffect(() => {
    if (isLoading) return;
    const controller = new AbortController();
    setReady(false);
    setLoadError("");
    setError("");
    setAttempt(null);
    setStarted(false);
    if (!user?.id && !accessKey) {
      setReady(true);
      return;
    }
    void supabase.rpc("admission_pretest_candidate", {
      p_program_id: programId, p_choice_id: choiceId, p_access_key: accessKey,
      p_action: "view", p_answers: null, p_expected_at: null,
    }).abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return;
      if (error) setLoadError("Pre-test belum dapat dimuat. Coba lagi.");
      else if (data) {
        const candidate = data as CandidatePretest;
        const stored = candidate.can_work ? restoreDraft(candidate) : {};
        setAttempt(candidate);
        setAnswers(stored);
        setStarted(candidate.status === "in_progress" || Object.keys(stored).length > 0);
        setIndex(candidate.questions ? Math.max(0, candidate.questions.findIndex((_, index) => stored[index] === undefined)) : 0);
      }
      setReady(true);
    }, () => {
      if (controller.signal.aborted) return;
      setLoadError("Pre-test belum dapat dimuat. Periksa koneksi Anda.");
      setReady(true);
    });
    return () => controller.abort();
  }, [accessKey, choiceId, isLoading, programId, reload, user?.id]);

  useEffect(() => {
    if (!attempt || !accessKey) return;
    const remembered = savePretestReceipt(programId, attempt.choice_id, accessKey);
    if (sharedKey && remembered) {
      setCachedKey(sharedKey);
      navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    }
  }, [accessKey, attempt, location.pathname, location.search, navigate, programId, sharedKey]);

  useEffect(() => {
    if (!attempt || !attempt.can_work) return;
    try {
      sessionStorage.setItem(draftKey(attempt), JSON.stringify({ version: attempt.updated_at, answers }));
    } catch {
      // The user can save the current draft on the server.
    }
  }, [answers, attempt]);

  useEffect(() => {
    if (focusQuestion.current && started && questionHeading.current) {
      focusQuestion.current = false;
      questionHeading.current.focus();
    }
  }, [index, started]);

  function go(next: number) {
    focusQuestion.current = index !== next || !started;
    setIndex(next);
    setStarted(true);
    setError("");
  }

  async function save(action: "save" | "submit") {
    if (!attempt || busy) return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("admission_pretest_candidate", {
        p_program_id: programId, p_choice_id: attempt.choice_id, p_access_key: accessKey,
        p_action: action, p_answers: answers, p_expected_at: attempt.updated_at,
      });
      if (error) throw error;
      if (!data) throw new Error("Tautan akses sudah berubah. Buka tautan terbaru atau hubungi panitia.");
      const candidate = data as CandidatePretest;
      setAttempt(candidate);
      if (action === "submit" && candidate.score !== null) {
        try { sessionStorage.removeItem(draftKey(attempt)); } catch { /* The submitted result is stored on the server. */ }
        setAnswers({});
        requestAnimationFrame(() => resultHeading.current?.focus());
      } else setMessage("Draf tersimpan. Anda dapat melanjutkan dari Cek Status atau tautan pribadi.");
    } catch (problem) {
      setError(admissionMutationError(problem));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  if (!ready) return <p className="pretest-sheet" role="status">Memuat pre-test…</p>;
  if (loadError) return <section className="pretest-sheet" role="alert"><h1>Pre-test belum dapat dimuat</h1><p>{loadError}</p>
    <Button variant="outline" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button></section>;
  if (!attempt) return (
    <section className="pretest-sheet">
      <h1>Buka pre-test Anda</h1>
      <p>{accessKey ? "Tautan ini sudah tidak berlaku atau tidak sesuai dengan pendaftaran Anda." : "Gunakan tautan pribadi yang muncul setelah Anda mengirim pendaftaran."}</p>
      <p>{user ? "Jika Anda mendaftar dengan akun, pastikan akun yang masuk sama. Jika tautan hilang, minta panitia membuat tautan baru." : "Jika Anda mendaftar dengan akun, masuk dengan akun yang sama. Jika tautan hilang, hubungi panitia program."}</p>
      <div className="pretest-actions">
        {!user && <Button asChild><Link to="/auth/login" state={{ from: pretestPath(programId, choiceId) }}>Masuk ke akun pendaftaran</Link></Button>}
        <Button asChild variant="outline"><Link to="/cek-status">Kembali ke Cek Status</Link></Button>
      </div>
    </section>
  );

  const questions = attempt.questions ?? [];
  const answered = questions.filter((_, index) => answers[index] !== undefined).length;
  const firstMissing = questions.findIndex((_, index) => answers[index] === undefined);
  const receipt = accessKey ? pretestPath(programId, attempt.choice_id, accessKey) : null;
  const question = questions[index];
  return (
    <>
      <header className="pretest-page-header">
        <p>{attempt.program_name}</p>
        <h1>{attempt.title}</h1>
        <p>{pretestPurposeLabels[attempt.purpose]} · {attempt.question_count} soal pilihan ganda</p>
      </header>
      {!attempt.can_work ? (
        <section className="pretest-sheet" aria-labelledby="pretest-result-heading">
          {attempt.score !== null ? <>
            <div className="pretest-heading">
              <h2 ref={resultHeading} tabIndex={-1} id="pretest-result-heading"><CheckCircle2 size={22} aria-hidden="true" /> Pre-test terkirim</h2>
              <span className={`admission-badge admission-tone-${pretestStatusTones[attempt.status]}`}>{pretestStatusLabels[attempt.status]}</span>
            </div>
            <dl className="pretest-facts">
              <div><dt>Nilai Anda</dt><dd>{pretestScore(attempt.score)}</dd></div>
              {attempt.passing_score !== null && <div><dt>Nilai minimum</dt><dd>{pretestScore(attempt.passing_score)}</dd></div>}
            </dl>
            <p>{attempt.status === "below_minimum" ? "Nilai Anda belum memenuhi syarat pre-test. Hubungi panitia jika membutuhkan penjelasan atau kesempatan ulang."
              : "Panitia dapat melihat hasil Anda. Pantau keputusan pendaftaran di Cek Status."}</p>
          </> : <>
            <h2 id="pretest-result-heading">Pengerjaan sudah ditutup</h2>
            <p>Lihat status pengajuan Anda untuk mengetahui keputusan pendaftaran.</p>
          </>}
          <div className="pretest-actions">
            <Button asChild><Link to="/cek-status">Cek status pendaftaran</Link></Button>
            {receipt && <PretestReceiptLink path={receipt} />}
          </div>
        </section>
      ) : !started ? (
        <section className="pretest-sheet" aria-labelledby="pretest-instructions">
          <h2 id="pretest-instructions">Sebelum mengerjakan</h2>
          {attempt.instructions && <p className="pretest-copy">{attempt.instructions}</p>}
          <p>{attempt.purpose === "selection" ? `Nilai minimum untuk tahap ini ${attempt.passing_score} dari 100. Panitia tetap menetapkan keputusan penerimaan.`
            : "Panitia menggunakan hasil untuk memahami pengetahuan awal dan kebutuhan belajar Anda."}</p>
          <p>Pilih satu jawaban untuk setiap soal. Simpan draf jika ingin melanjutkan nanti.</p>
          <div className="pretest-actions">
            <Button onClick={() => go(0)}>Mulai pre-test</Button>
            {receipt && <PretestReceiptLink path={receipt} />}
          </div>
        </section>
      ) : question && (
        <div className="pretest-workspace">
          <section className="pretest-sheet pretest-task" aria-labelledby="pretest-item-heading" aria-busy={busy}>
            <h2 tabIndex={-1} ref={questionHeading} id="pretest-item-heading">Soal {index + 1} dari {questions.length}</h2>
            <fieldset disabled={busy}>
              <PretestQuestion question={question} index={index} answer={answers[index]} onAnswer={(answer) => {
                setAnswers((current) => ({ ...current, [index]: answer }));
                setMessage("");
                setError("");
              }} />
            </fieldset>
            <div className="pretest-actions pretest-task-navigation">
              <Button variant="outline" disabled={index === 0 || busy} onClick={() => go(index - 1)}>Sebelumnya</Button>
              {index + 1 < questions.length ? <Button disabled={busy} onClick={() => go(index + 1)}>Berikutnya</Button>
                : firstMissing === index ? <span className="text-sm text-muted-foreground">Pilih jawaban untuk melanjutkan.</span>
                : firstMissing >= 0 ? <Button disabled={busy} onClick={() => go(firstMissing)}>Lanjut ke soal kosong</Button>
                : <Button disabled={busy} onClick={() => setConfirm(true)}>Kirim jawaban</Button>}
            </div>
          </section>
          <aside className="pretest-sheet pretest-progress" aria-labelledby="pretest-progress-heading">
            <h2 id="pretest-progress-heading"><ClipboardList size={19} aria-hidden="true" /> Progres jawaban</h2>
            <p aria-live="polite">{answered} dari {questions.length} terjawab</p>
            <progress value={answered} max={questions.length} aria-label="Jumlah soal terjawab" />
            <nav aria-label="Navigasi soal" className="pretest-numbers">
              {questions.map((_, number) => <button type="button" key={number} className={answers[number] === undefined ? "" : "is-answered"}
                disabled={busy} aria-current={index === number ? "step" : undefined} onClick={() => go(number)}
                aria-label={`Soal ${number + 1}, ${answers[number] === undefined ? "belum dijawab" : "terjawab"}`}>{number + 1}</button>)}
            </nav>
            <Button variant="outline" disabled={busy} onClick={() => void save("save")}>{busy ? "Memproses…" : "Simpan draf"}</Button>
            {firstMissing === -1 && index + 1 < questions.length && <Button disabled={busy} onClick={() => setConfirm(true)}>Kirim jawaban</Button>}
            {receipt && <PretestReceiptLink path={receipt} />}
            {message && <p className="admission-notice" role="status">{message}</p>}
            {error && <div className="program-error" role="alert">{error}{error.includes("sudah berubah") && (
              <Button size="sm" variant="outline" onClick={() => setReload((value) => value + 1)}>Muat draf tersimpan</Button>
            )}</div>}
          </aside>
        </div>
      )}
      {confirm && <Dialog title="Kirim jawaban pre-test?" onClose={() => setConfirm(false)} busy={busy}>
        <div className="pretest-preview">
          <p>Semua soal sudah terjawab. Jawaban akan dikunci dan nilainya langsung dihitung.</p>
          <div className="pretest-actions">
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Periksa lagi</Button>
            <Button disabled={busy} onClick={() => void save("submit")}>{busy ? "Mengirim…" : "Kirim pre-test"}</Button>
          </div>
        </div>
      </Dialog>}
    </>
  );
}
