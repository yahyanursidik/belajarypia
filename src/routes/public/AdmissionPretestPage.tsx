import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ClipboardList } from "lucide-react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuthSession } from "../../app/providers/authSessionContext";
import { PretestCandidateResult } from "../../components/admission/PretestCandidateResult";
import { PretestQuestion } from "../../components/admission/PretestQuestion";
import { PretestQuestionPages } from "../../components/admission/PretestQuestionPages";
import { PretestReceiptLink } from "../../components/admission/PretestReceiptLink";
import { PretestSaveStatus } from "../../components/admission/PretestSaveStatus";
import { usePretestConnectivity, usePretestSession } from "../../hooks/usePretestSession";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import {
  getPretestReceipt, pretestKeyPattern, pretestPath, pretestPurposeLabels, pretestQuestionRange,
  savePretestReceipt,
} from "../../lib/admissionPretest";
import { needsSave } from "../../lib/pretestDraft";
import type { PretestSession } from "../../lib/pretestSession";

const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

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
  const { ready, error: loadError, session, retry } = usePretestSession(programId, choiceId, accessKey, user?.id, isLoading);
  const acceptedChoice = session?.snapshot().server.choice_id;

  useEffect(() => {
    if (!acceptedChoice || !accessKey) return;
    const remembered = savePretestReceipt(programId, acceptedChoice, accessKey);
    if (sharedKey && remembered) {
      setCachedKey(sharedKey);
      navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    }
  }, [accessKey, acceptedChoice, location.pathname, location.search, navigate, programId, sharedKey]);

  if (!ready) return <p className="pretest-sheet" role="status">Memuat pre-test…</p>;
  if (loadError) return <section className="pretest-sheet" role="alert"><h1>Pre-test belum dapat dimuat</h1><p>{loadError}</p>
    <Button variant="outline" onClick={retry}>Coba lagi</Button></section>;
  if (!session) return (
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

  return <PretestWorkspace session={session} programId={programId} accessKey={accessKey} reload={retry} />;
}

function PretestWorkspace({ session, programId, accessKey, reload }: {
  session: PretestSession; programId: string; accessKey: string | null; reload: () => void;
}) {
  usePretestConnectivity(programId, session);
  const state = useSyncExternalStore(session.subscribe, session.snapshot);
  const { server: attempt, work, submitting, phase, online } = state;
  const busy = submitting || phase === "blocked";
  const { answers, index, started, conflicts } = work;
  const [confirm, setConfirm] = useState(false);
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const focusQuestion = useRef(false);
  const canSubmit = online && !busy && !conflicts.length && (phase === "ready" || phase === "saving");

  useEffect(() => {
    if (focusQuestion.current && started && questionHeading.current) {
      focusQuestion.current = false;
      questionHeading.current.focus();
    }
  }, [index, started]);

  useEffect(() => {
    if (!attempt.can_work) {
      setConfirm(false);
      resultHeading.current?.focus();
    }
    if (phase === "checking" || phase === "blocked" || conflicts.length) setConfirm(false);
  }, [attempt.can_work, conflicts.length, phase]);

  function go(next: number) {
    focusQuestion.current = index !== next || !started;
    session.go(next);
  }

  const questions = attempt.questions ?? [];
  const questionRange = pretestQuestionRange(questions.length, index);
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
        <PretestCandidateResult attempt={attempt} receipt={receipt} headingRef={resultHeading} />
      ) : !started ? (
        <section className="pretest-sheet" aria-labelledby="pretest-instructions">
          <h2 id="pretest-instructions">Sebelum mengerjakan</h2>
          {attempt.instructions && <p className="pretest-copy">{attempt.instructions}</p>}
          <p>{attempt.purpose === "selection" ? `Nilai minimum untuk tahap ini ${attempt.passing_score} dari 100. Panitia tetap menetapkan keputusan penerimaan.`
            : "Panitia menggunakan hasil untuk memahami pengetahuan awal dan kebutuhan belajar Anda."}</p>
          <p>Pilih satu jawaban per soal. Jawaban dan posisi soal disimpan otomatis. Jika sinyal terputus, Anda bisa tetap mengerjakan.</p>
          <p>{receipt ? "Simpan tautan pribadi untuk membuka kembali pre-test." : "Masuk dengan akun yang sama untuk melanjutkan."} Jika draf belum tersinkron, gunakan perangkat dan browser yang sama.</p>
          <div className="pretest-actions">
            <Button onClick={() => go(0)}>Mulai pre-test</Button>
            {receipt && <PretestReceiptLink path={receipt} />}
          </div>
        </section>
      ) : question && (
        <div className="pretest-workspace">
          <section className="pretest-sheet pretest-task" aria-labelledby="pretest-item-heading" aria-busy={submitting}>
            <h2 tabIndex={-1} ref={questionHeading} id="pretest-item-heading">Soal {index + 1} dari {questions.length}</h2>
            <PretestSaveStatus state={state} session={session} reload={reload} />
            <fieldset disabled={busy}>
              <PretestQuestion question={question} index={index} answer={answers[index]} onAnswer={(answer) => session.answer(index, answer)} />
            </fieldset>
            <div className="pretest-actions pretest-task-navigation">
              <Button variant="outline" disabled={index === 0 || busy} onClick={() => go(index - 1)}>Sebelumnya</Button>
              {index + 1 < questions.length ? <Button disabled={busy} onClick={() => go(index + 1)}>Berikutnya</Button>
                : firstMissing === index ? <span className="text-sm text-muted-foreground">Pilih jawaban untuk melanjutkan.</span>
                : firstMissing >= 0 ? <Button disabled={busy} onClick={() => go(firstMissing)}>Lanjut ke soal kosong</Button>
                : <Button disabled={!canSubmit} onClick={() => setConfirm(true)}>Kirim jawaban</Button>}
            </div>
          </section>
          <aside className="pretest-sheet pretest-progress" aria-labelledby="pretest-progress-heading">
            <h2 id="pretest-progress-heading"><ClipboardList size={19} aria-hidden="true" /> Progres jawaban</h2>
            <p aria-live="polite">{answered} dari {questions.length} terjawab</p>
            <progress value={answered} max={questions.length} aria-label="Jumlah soal terjawab" />
            <PretestQuestionPages total={questions.length} start={questionRange.start} disabled={busy} onChange={go} />
            <nav aria-label="Navigasi soal" className="pretest-numbers">
              {questions.slice(questionRange.start, questionRange.end).map((_, offset) => {
                const number = questionRange.start + offset;
                return <button type="button" key={number} className={answers[number] === undefined ? "" : "is-answered"}
                  disabled={busy} aria-current={index === number ? "step" : undefined} onClick={() => go(number)}
                  aria-label={`Soal ${number + 1}, ${answers[number] === undefined ? "belum dijawab" : "terjawab"}`}>{number + 1}</button>;
              })}
            </nav>
            <Button variant="outline" disabled={!online || busy || !!conflicts.length || phase === "saving" || phase === "checking"
              || (phase === "ready" && !needsSave(attempt, work))} onClick={() => void session.flush()}>
              {phase === "retry" ? "Coba sinkronkan lagi" : "Simpan draf"}
            </Button>
            {firstMissing === -1 && !online && <p>Hubungkan internet untuk mengirim jawaban akhir.</p>}
            {firstMissing === -1 && index + 1 < questions.length && <Button disabled={!canSubmit} onClick={() => setConfirm(true)}>Kirim jawaban</Button>}
            {receipt && <PretestReceiptLink path={receipt} />}
            {receipt && <p>Simpan tautan ini untuk melanjutkan jika tab tertutup.</p>}
          </aside>
        </div>
      )}
      {confirm && <Dialog title="Kirim jawaban pre-test?" onClose={() => setConfirm(false)} busy={busy}>
        <div className="pretest-preview">
          <p>Semua soal sudah terjawab. Jawaban akan dikunci dan nilainya langsung dihitung.</p>
          <div className="pretest-actions">
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Periksa lagi</Button>
            {!online && <p role="status">Hubungkan internet untuk mengirim jawaban.</p>}
            <Button disabled={!canSubmit} onClick={() => void session.submit().finally(() => setConfirm(false))}>{busy ? "Mengirim…" : "Kirim pre-test"}</Button>
          </div>
        </div>
      </Dialog>}
    </>
  );
}
