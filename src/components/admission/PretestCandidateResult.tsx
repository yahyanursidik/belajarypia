import type { RefObject } from "react";
import { CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";
import {
  pretestScore, pretestStatusLabels, pretestStatusTones, pretestWasSubmitted,
  type CandidatePretest, type PretestCandidateReport,
} from "../../lib/admissionPretest";
import { Button } from "../ui/button";
import { PretestReceiptLink } from "./PretestReceiptLink";

const topicList = new Intl.ListFormat("id-ID", { type: "conjunction" });

function TopicFeedback({ report }: { report: PretestCandidateReport }) {
  const focus = report.topics.filter(({ earned, total }) => earned < total)
    .sort((a, b) => a.earned / a.total - b.earned / b.total)
    .slice(0, 3).map(({ label }) => label);

  return (
    <section className="pretest-candidate-topics" aria-labelledby="pretest-candidate-topics-heading">
      <h3 id="pretest-candidate-topics-heading">Hasil per topik</h3>
      <ul>
        {report.topics.map(({ label, earned, total }) => (
          <li key={label}>
            <div><span>{label}</span><strong>{earned} / {total} poin</strong></div>
            <meter min={0} max={total} value={earned} aria-hidden="true" />
          </li>
        ))}
      </ul>
      <div className="pretest-study-feedback">
        <h4>Fokus belajar berikutnya</h4>
        <p>{focus.length ? <>Mulai dengan mengulang materi <strong>{topicList.format(focus)}</strong>, lalu kerjakan latihan serupa.</>
          : "Anda mendapat poin penuh di semua topik. Coba latihan lanjutan untuk memperdalam materi."}</p>
      </div>
    </section>
  );
}

export function PretestCandidateResult({ attempt, receipt, headingRef }: {
  attempt: CandidatePretest;
  receipt: string | null;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const submitted = pretestWasSubmitted(attempt);
  const score = submitted && attempt.result_mode !== "hidden" ? attempt.score : null;
  const report = score !== null && attempt.result_mode === "report" ? attempt.report : null;

  return (
    <section className="pretest-sheet" aria-labelledby="pretest-result-heading">
      <div className="pretest-heading">
        <h2 ref={headingRef} tabIndex={-1} id="pretest-result-heading">
          {submitted && <CheckCircle2 size={22} aria-hidden="true" />}
          {submitted ? "Pre-test terkirim" : "Pengerjaan sudah ditutup"}
        </h2>
        {score !== null && attempt.purpose === "selection" && (
          <span className={`admission-badge admission-tone-${pretestStatusTones[attempt.status]}`}>{pretestStatusLabels[attempt.status]}</span>
        )}
      </div>
      {score !== null && (
        <dl className="pretest-facts pretest-candidate-facts">
          <div><dt>Nilai Anda</dt><dd>{pretestScore(score)}</dd></div>
          {attempt.passing_score !== null && <div><dt>Nilai minimum</dt><dd>{pretestScore(attempt.passing_score)}</dd></div>}
          {report && <div><dt>Jawaban benar</dt><dd>{report.correct_count} dari {attempt.question_count} soal</dd></div>}
        </dl>
      )}
      {report && <TopicFeedback report={report} />}
      <p>{submitted && score === null
        ? "Panitia akan meninjau hasil Anda. Anda bisa memantau perkembangan pendaftaran di Cek Status."
        : score !== null && attempt.status === "below_minimum"
          ? "Hubungi panitia jika Anda ingin membahas hasil atau meminta kesempatan ulang."
          : "Pantau keputusan pendaftaran di Cek Status."}</p>
      <div className="pretest-actions">
        <Button asChild><Link to="/cek-status">Cek status pendaftaran</Link></Button>
        {receipt && <PretestReceiptLink path={receipt} />}
      </div>
    </section>
  );
}
