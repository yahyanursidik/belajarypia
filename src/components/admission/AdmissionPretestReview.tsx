import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  pretestPath, pretestPurposeLabels, pretestReceipt, pretestScore, pretestStatusLabels,
  pretestStatusTones, pretestTopicResults, type PretestReview,
} from "../../lib/admissionPretest";
import { managePretestAttempt } from "../../lib/admissionPretestData";
import { admissionMutationError } from "../../lib/admissionWorkspace";
import { formatWibDateTime } from "../../lib/dateRange";
import { Button } from "../ui/button";
import { PretestReceiptLink } from "./PretestReceiptLink";

export function AdmissionPretestReview({ choiceId, programId, settingsPath, onUpdate }: {
  choiceId: string;
  programId: string;
  settingsPath: string;
  onUpdate: () => void;
}) {
  const [review, setReview] = useState<PretestReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<"retry" | "receipt" | null>(null);
  const [reason, setReason] = useState("");
  const [receipt, setReceipt] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    void managePretestAttempt(choiceId, "view", undefined, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setReview(data);
      setLoading(false);
    }, () => {
      if (controller.signal.aborted) return;
      setLoadError(true);
      setLoading(false);
    });
    return () => controller.abort();
  }, [choiceId, reload]);

  async function save() {
    if (!review || !action || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const nextReceipt = action === "receipt" ? await pretestReceipt() : null;
      const data = await managePretestAttempt(choiceId, action, {
        expectedAt: review.updated_at, reason: action === "retry" ? reason : undefined, hash: nextReceipt?.hash,
      });
      if (!data) throw new Error("Perubahan belum terkonfirmasi. Muat ulang hasil pre-test.");
      setReview(data);
      if (nextReceipt) setReceipt(pretestPath(programId, choiceId, nextReceipt.key));
      setMessage(action === "retry" ? "Kesempatan ulang dibuka. Pendaftar dapat mengerjakan dari tautan yang sama." : "Tautan baru siap disalin. Berikan hanya kepada pendaftar ini.");
      setAction(null);
      setReason("");
      onUpdate();
    } catch (problem) {
      setError(admissionMutationError(problem));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-sm text-muted-foreground" role="status">Memuat hasil pre-test…</p>;
  if (loadError) return <div className="admission-workspace-alert" role="alert"><p>Hasil pre-test belum dapat dimuat.</p>
    <Button variant="outline" size="sm" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button></div>;
  if (!review) return <p className="admission-empty">Pendaftaran ini tidak memiliki pre-test.</p>;

  const latest = review.history[0];
  return (
    <section className="admission-detail-panel pretest-review" aria-labelledby="pretest-review-title">
      <header className="pretest-heading">
        <div>
          <h4 id="pretest-review-title">{review.title}</h4>
          <p>{pretestPurposeLabels[review.purpose]} · Percobaan {review.attempt_no}</p>
        </div>
        <span className={`admission-badge admission-tone-${pretestStatusTones[review.status]}`}>{pretestStatusLabels[review.status]}</span>
      </header>
      <dl className="pretest-facts">
        {review.score !== null && <div><dt>Nilai terakhir</dt><dd>{pretestScore(review.score)}</dd></div>}
        {review.passing_score !== null && <div><dt>Nilai minimum</dt><dd>{pretestScore(review.passing_score)}</dd></div>}
        {review.score !== null && latest && <div><dt>Dikirim (WIB)</dt><dd>{formatWibDateTime(latest.submitted_at)}</dd></div>}
      </dl>
      {!latest && <p className="text-sm text-muted-foreground">Hasil muncul setelah pendaftar mengirim jawaban.</p>}
      {latest && (
        <section className="pretest-topics" aria-labelledby="pretest-topic-results">
          <h5 id="pretest-topic-results">Hasil per topik {review.score === null && `(percobaan ${latest.attempt_no})`}</h5>
          <dl>
            {pretestTopicResults(review.questions, latest.answers).map(({ label, earned, total }) => (
              <div key={label}><dt>{label}</dt><dd>{earned} / {total} poin</dd></div>
            ))}
          </dl>
        </section>
      )}
      {review.history.map((attempt) => <details key={attempt.attempt_no} className="pretest-attempt-detail">
        <summary>Percobaan {attempt.attempt_no} · {pretestScore(attempt.score)} · {formatWibDateTime(attempt.submitted_at)} WIB</summary>
        <ol>
          {review.questions.map((question, index) => {
            const selected = attempt.answers[index];
            const correct = selected === question.correct;
            return <li key={index}>
              <strong>{index + 1}. {question.prompt}</strong>
              <p>Jawaban pendaftar<br />{question.options[selected] ?? "Kosong"}</p>
              {!correct && <p>Kunci jawaban<br />{question.options[question.correct]}</p>}
              <small>{correct ? "Benar" : "Salah"} · {correct ? question.points : 0} / {question.points} poin</small>
            </li>;
          })}
        </ol>
      </details>)}
      <div className="pretest-actions">
        {review.can_update && review.status === "below_minimum" && <Button variant="outline" size="sm" disabled={busy}
          onClick={() => { setAction("retry"); setError(""); }}>Buka kesempatan ulang</Button>}
        {review.can_update && review.guest && <Button variant="outline" size="sm" disabled={busy}
          onClick={() => { setAction("receipt"); setError(""); }}>Buat tautan baru</Button>}
        <Button variant="ghost" size="sm" asChild><Link to={settingsPath} target="_blank" rel="noopener noreferrer">Pengaturan pre-test (tab baru)</Link></Button>
      </div>
      {action && <div className="pretest-review-action">
        {action === "retry" ? <label className="pretest-field">Alasan memberi kesempatan ulang (internal)
          <textarea className="field-control min-h-20" maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
        </label> : <p>Pendaftar akan membutuhkan tautan baru untuk membuka pre-test. Siapkan tautan untuk disampaikan secara pribadi.</p>}
        <div className="pretest-actions">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setAction(null)}>Batal</Button>
          <Button size="sm" disabled={busy || (action === "retry" && !reason.trim())} onClick={() => void save()}>
            {busy ? "Menyimpan…" : action === "retry" ? "Izinkan mengulang" : "Ganti tautan pribadi"}
          </Button>
        </div>
      </div>}
      {message && <p className="admission-notice" role="status">{message}</p>}
      {receipt && <PretestReceiptLink key={receipt} path={receipt} />}
      {error && <div className="program-error" role="alert">{error}{error.includes("sudah berubah") && (
        <Button variant="outline" size="sm" onClick={() => { setError(""); setReload((value) => value + 1); }}>Muat ulang hasil</Button>
      )}</div>}
    </section>
  );
}
