import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, ClipboardCheck, Download, ExternalLink, Mail, MessageCircle, RefreshCw, UserCheck } from "lucide-react";
import {
  applicantStatusLabels,
  defaultRegistrationFields,
  googleDriveShareLink,
  type AdmissionCommitmentAgreement,
  type ApplicantAnswer,
  type ApplicantStatus,
  type RegistrationFormField,
} from "../../lib/admission";
import {
  admissionMutationError,
  admissionStatusTone,
  applicationSelectionStage,
  applicationStatus,
  confirmedAdmissionResult,
  type ApplicationRow,
} from "../../lib/admissionWorkspace";
import { admissionDecisionMessage, admissionWhatsAppNumber } from "../../lib/admissionMessages";
import { formatWibDateTime, validDateKey } from "../../lib/dateRange";
import { programSectionPath } from "../../lib/programWorkspace";
import { supabase } from "../../lib/supabase";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { AdmissionDecisionDialog } from "./AdmissionDecisionDialog";
import { AdmissionWhatsAppDialog } from "./AdmissionWhatsAppDialog";
import { AdmissionPretestReview } from "./AdmissionPretestReview";
import { pretestScore, pretestStatusLabels } from "../../lib/admissionPretest";

const detailSections = [
  { key: "profile", label: "Data pendaftar" },
  { key: "answers", label: "Jawaban" },
  { key: "pretest", label: "Pre-test" },
  { key: "notes", label: "Catatan" },
] as const;
type Answer = ApplicantAnswer & { label: string; attachment: boolean };
type FieldDefinition = Pick<RegistrationFormField, "field_key" | "label"> & {
  registration_forms: { program_id: string | null };
};
type ReviewResult = ReturnType<typeof confirmedAdmissionResult>;
type ReviewPatch = Pick<ApplicationRow, "review_status" | "review_updated_at" | "participant_id" | "enrollment_id" | "notes" | "selection_approved_at">;
type ApplicationDetails = {
  selection_instructions: string | null;
  commitment_agreement: AdmissionCommitmentAgreement | null;
};
const birthDateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });

export function AdmissionReviewDialog({ row, basePath, returnTo, refreshing, onRefresh, onClose, onNext, onSaved }: {
  row: ApplicationRow;
  basePath: string;
  returnTo: string;
  refreshing: boolean;
  onRefresh: () => void;
  onClose: () => void;
  onNext?: () => void;
  onSaved: (patch: ReviewPatch, message: string) => void;
}) {
  const [section, setSection] = useState<(typeof detailSections)[number]["key"]>("profile");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [details, setDetails] = useState<ApplicationDetails | null>(null);
  const [detailsError, setDetailsError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [answerError, setAnswerError] = useState("");
  const [labelError, setLabelError] = useState(false);
  const [actionError, setActionError] = useState("");
  const [attachmentError, setAttachmentError] = useState("");
  const [reload, setReload] = useState(0);
  const [decision, setDecision] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloadId, setDownloadId] = useState("");
  const [accountMissing, setAccountMissing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const status = applicationStatus(row);
  const selectionStage = applicationSelectionStage(row);
  const agreement = details?.commitment_agreement;
  const pretest = row.admission_pretest_assignments;
  const notes = notesDraft ?? row.notes ?? "";
  const dirtyNotes = notes.trim() !== (row.notes ?? "").trim();
  const notesRequired = status === "revision_requested" || status === "rejected";
  const applicant = row.applicants;
  const phone = admissionWhatsAppNumber(applicant.phone);
  const template = admissionDecisionMessage(row);
  const birthDate = applicant.birth_date && validDateKey(applicant.birth_date)
    ? birthDateFormat.format(new Date(applicant.birth_date))
    : "Belum diisi";
  const participantParams = new URLSearchParams({ tab: "academic", returnTo });

  useEffect(() => {
    const controller = new AbortController();
    setAnswerError("");
    setLabelError(false);
    setDetailsError(false);
    setLoading(true);
    void (async () => {
      try {
        const [answerResult, detailResult] = await Promise.all([
          supabase.from("applicant_answers")
            .select("*")
            .eq("applicant_id", row.applicant_id)
            .order("created_at").order("id")
            .abortSignal(controller.signal)
            .overrideTypes<ApplicantAnswer[], { merge: false }>(),
          supabase.from("applicant_program_choices").select("*")
            .eq("id", row.id)
            .limit(1)
            .abortSignal(controller.signal)
            .overrideTypes<ApplicationDetails[], { merge: false }>(),
        ]);
        if (controller.signal.aborted) return;
        const applicationDetails = detailResult.data?.[0] ?? null;
        setDetails(applicationDetails);
        setDetailsError(!!detailResult.error || !applicationDetails);
        if (answerResult.error) throw answerResult.error;
        const data = answerResult.data ?? [];
        const fields = data.some((answer) => !answer.question_snapshot) ? await supabase.from("registration_form_fields")
            .select("field_key,label,registration_forms!inner(program_id)")
            .or(`program_id.eq.${row.program_id},program_id.is.null`, { referencedTable: "registration_forms" })
            .abortSignal(controller.signal)
            .overrideTypes<FieldDefinition[], { merge: false }>() : null;
        if (controller.signal.aborted) return;
        const definitions = fields?.data ?? [];
        const shared = new Map(definitions.filter((field) => field.registration_forms.program_id === null)
          .map((field) => [field.field_key, field]));
        const specific = new Map(definitions.filter((field) => field.registration_forms.program_id === row.program_id)
          .map((field) => [field.field_key, field]));
        setAnswers(data.map((answer) => {
          const key = answer.form_field_key;
          const definition = specific.get(key) ?? shared.get(key) ?? defaultRegistrationFields.find((field) => field.field_key === key);
          return {
            ...answer,
            label: answer.question_snapshot?.label ?? definition?.label ?? (/^q_[a-f0-9]{32}$/.test(key) ? "Pertanyaan arsip" : key.replace(/[_-]/g, " ")),
            attachment: !!answer.value_text?.startsWith("applicants/"),
          };
        }).sort((a, b) => (a.question_snapshot?.order_no ?? 0) - (b.question_snapshot?.order_no ?? 0)));
        setLabelError(!!fields?.error);
      } catch {
        if (!controller.signal.aborted) setAnswerError("Jawaban pendaftaran belum dapat dimuat.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [row.id, row.applicant_id, row.program_id, reload]);

  function saved(result: ReviewResult, message: string, savedNotes: string) {
    setNotesDraft(null);
    setFeedback(message);
    setActionError("");
    if (result.account_linked === false) setAccountMissing(true);
    onSaved({
      review_status: result.status as ApplicantStatus,
      review_updated_at: result.review_updated_at ?? row.review_updated_at,
      notes: savedNotes.trim() || null,
      participant_id: result.participant_id ?? row.participant_id,
      enrollment_id: result.enrollment_id ?? row.enrollment_id,
      selection_approved_at: result.status === "revision_requested" || result.status === "rejected"
        ? null : result.selection_approved_at ?? row.selection_approved_at,
    }, message);
  }

  async function saveNotes() {
    setBusy(true);
    setActionError("");
    setFeedback("");
    try {
      const { data, error } = await supabase.rpc("admin_review_application", {
        p_choice_id: row.id,
        p_status: status,
        p_notes: notes,
        p_expected_status: row.review_status ?? null,
        p_expected_updated_at: row.review_updated_at ?? null,
      });
      if (error) throw error;
      const result = confirmedAdmissionResult(data);
      if (result.choice_id !== row.id || result.status !== status)
        throw new Error("Server belum mengonfirmasi catatan pendaftaran ini.");
      saved(result, "Catatan internal tersimpan.", notes);
    } catch (problem) {
      setActionError(admissionMutationError(problem));
    } finally {
      setBusy(false);
    }
  }

  async function download(answer: Answer) {
    if (!answer.value_text || downloadId) return;
    setDownloadId(answer.id);
    setAttachmentError("");
    try {
      const { data, error } = await supabase.storage.from("admission_documents")
        .createSignedUrl(answer.value_text, 60, { download: true });
      if (error || !data?.signedUrl) throw new Error("Lampiran belum dapat diunduh.");
      const anchor = document.createElement("a");
      anchor.href = data.signedUrl;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.click();
    } catch {
      setAttachmentError(answer.id);
    } finally {
      setDownloadId("");
    }
  }

  return (
    <Dialog title="Detail pendaftaran" onClose={onClose} busy={busy} className="admission-detail-dialog">
      <div className="admission-applicant-heading">
        <span className="admission-avatar" aria-hidden="true">{applicant.full_name.trim().slice(0, 1).toUpperCase()}</span>
        <div>
          <h3>{applicant.full_name}</h3>
          <p>{row.programs?.name ?? "Program tidak tersedia"}</p>
          <span className={`admission-badge admission-tone-${admissionStatusTone[status]}`}>{applicantStatusLabels[status]}</span>
        </div>
      </div>
      {feedback && <p className="admission-notice" role="status">{feedback}</p>}
      {template && (
        <section className="admission-message-panel" aria-label="Pemberitahuan keputusan">
          <div>
            <strong>Pesan untuk pendaftar</strong>
            <p>{status === "accepted_next" ? "Saat sesi berikutnya siap, pilih Proses penempatan untuk mengaktifkan penerimaan."
              : status === "rejected" ? "Pesan menjelaskan bahwa pendaftar akan masuk rombongan belajar pada sesi berikutnya."
              : "Sampaikan kabar penerimaan dan langkah persiapan belajar."}</p>
          </div>
          <Button variant="outline" disabled={refreshing || busy} onClick={() => setMessageOpen(true)}>
            <MessageCircle size={16} />Tinjau pesan WhatsApp
          </Button>
        </section>
      )}
      {status === "accepted" && (
        <div className="admission-accepted">
          <UserCheck size={20} aria-hidden="true" />
          <div>
            <strong>Pendaftaran diterima</strong>
            <p>{accountMissing ? "Profil peserta belum terhubung ke akun login." : "Buka profil untuk melihat kelas dan progres belajar."}</p>
            <Button size="sm" variant="outline" asChild>
              <Link to={row.participant_id ? `${basePath}/peserta/${row.participant_id}?${participantParams}`
                : `${basePath}/peserta?q=${encodeURIComponent(applicant.email)}`}>
                {row.participant_id ? "Buka profil peserta" : "Cari peserta"}<ArrowRight size={14} />
              </Link>
            </Button>
          </div>
        </div>
      )}
      <nav className={`admission-detail-nav${pretest ? " admission-detail-nav-with-pretest" : ""}`} aria-label="Bagian detail pendaftaran">
        {detailSections.filter(({ key }) => key !== "pretest" || pretest).map(({ key, label }) => (
          <button key={key} type="button" aria-pressed={section === key} aria-controls="admission-detail-section"
            onClick={() => setSection(key)}>{label}</button>
        ))}
      </nav>
      <div id="admission-detail-section">
        {section === "profile" && (
          <section className="admission-detail-panel" aria-label="Identitas dan program">
            {pretest && <div className="pretest-profile-summary">
              <div><h4>Pre-test pendaftaran</h4><p>{pretestStatusLabels[pretest.status]}{pretest.score !== null && ` · ${pretestScore(pretest.score)}`}</p></div>
              <Button size="sm" variant="outline" onClick={() => setSection("pretest")}>Lihat pre-test</Button>
            </div>}
            {selectionStage && (
              <div className="admission-selection-panel">
                <ClipboardCheck size={21} aria-hidden="true" />
                <div>
                  <h4>{selectionStage === "approved" ? "Lolos seleksi" : "Menunggu seleksi"}</h4>
                  <p>{row.selection_approved_at
                    ? `Disetujui pada ${formatWibDateTime(row.selection_approved_at)} WIB.`
                    : "Buka Proses pendaftaran untuk mencatat keputusan seleksi."}</p>
                  {details?.selection_instructions && (
                    <details className="admission-commitment-preview">
                      <summary>Petunjuk seleksi saat mendaftar</summary>
                      <p className="admission-commitment-copy">{details.selection_instructions}</p>
                    </details>
                  )}
                </div>
              </div>
            )}
            <dl className="admission-profile-facts">
              <div><dt>Email</dt><dd>{applicant.email}</dd></div>
              <div><dt>WhatsApp</dt><dd>{applicant.phone || "Belum diisi"}</dd></div>
              <div><dt>Domisili</dt><dd>{applicant.city || "Belum diisi"}</dd></div>
              <div><dt>Jenis kelamin</dt><dd>{applicant.gender === "male" ? "Laki-laki" : applicant.gender === "female" ? "Perempuan" : applicant.gender || "Belum diisi"}</dd></div>
              <div><dt>Tanggal lahir</dt><dd>{birthDate}</dd></div>
              <div><dt>Masuk ke program (WIB)</dt><dd>{formatWibDateTime(row.created_at)}</dd></div>
              {row.review_updated_at && <div><dt>Terakhir diperbarui (WIB)</dt><dd>{formatWibDateTime(row.review_updated_at)}</dd></div>}
              {row.preferred_schedule && <div><dt>Jadwal pilihan</dt><dd>{row.preferred_schedule}</dd></div>}
            </dl>
            {status === "revision_requested" && (
              <p className="program-notice">Hubungi pendaftar untuk menjelaskan isian yang perlu diperbaiki. Lanjutkan tinjauan setelah pendaftar memberi tanggapan.</p>
            )}
            <div className="admission-detail-actions">
              {phone && !template && <Button size="sm" variant="outline" asChild>
                <a href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} />Hubungi via WhatsApp</a>
              </Button>}
              {applicant.email && <Button size="sm" variant="outline" asChild>
                <a href={`mailto:${encodeURIComponent(applicant.email)}`}><Mail size={15} />Kirim email</a>
              </Button>}
              {row.programs && <Button size="sm" variant="outline" asChild>
                <Link to={programSectionPath(basePath, row.program_id, "detail-program")}><BookOpen size={15} />Detail program</Link>
              </Button>}
            </div>
          </section>
        )}
        {section === "answers" && (
          <section aria-label="Jawaban formulir" className="admission-detail-panel">
            {loading && <p role="status" className="text-sm text-muted-foreground">Memuat jawaban…</p>}
            {(answerError || labelError || detailsError) && (
              <div className="admission-workspace-alert" role="alert">
                <p>{answerError || (detailsError ? "Rincian seleksi dan komitmen belum dapat dimuat." : "Sebagian judul pertanyaan belum dapat dimuat.")}</p>
                <Button size="sm" variant="outline" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
              </div>
            )}
            {agreement && (
              <section className="admission-answer admission-agreement">
                <h4><ClipboardCheck size={17} aria-hidden="true" /> Persetujuan komitmen</h4>
                <strong>{agreement.title}</strong>
                <p>Disetujui pada {formatWibDateTime(agreement.agreed_at)} WIB.</p>
                <details className="admission-commitment-preview">
                  <summary>Lihat isi yang disetujui</summary>
                  <p className="admission-commitment-copy">{agreement.body}</p>
                </details>
              </section>
            )}
            {!loading && !answerError && (answers.length === 0
              ? <p className="admission-empty">Tidak ada jawaban tambahan.</p>
              : answers.map((answer) => {
                const driveLink = answer.value_text ? googleDriveShareLink(answer.value_text) : null;
                return (
                <article key={answer.id} className="admission-answer">
                  <h4>{answer.label}</h4>
                  {answer.attachment ? (
                    <>
                      <Button variant="outline" size="sm" disabled={!!downloadId} onClick={() => void download(answer)}>
                        <Download size={14} />{downloadId === answer.id ? "Menyiapkan…" : "Unduh lampiran"}
                      </Button>
                      {attachmentError === answer.id && <p className="program-error mt-2" role="alert">Lampiran belum dapat diunduh. Coba lagi.</p>}
                    </>
                  ) : driveLink ? (
                    <Button variant="outline" size="sm" asChild>
                      <a href={driveLink} target="_blank" rel="noopener noreferrer">Buka tautan Google Drive <ExternalLink size={14} /></a>
                    </Button>
                  ) : typeof answer.value_json === "boolean" ? (
                    <span className={`admission-badge admission-tone-${answer.value_json ? "emerald" : "slate"}`}>
                      {answer.value_json ? "Dicentang" : "Tidak dicentang"}
                    </span>
                  ) : <p>{answer.value_text ?? (answer.value_json == null ? "Belum diisi" :
                    typeof answer.value_json === "string" ? answer.value_json : JSON.stringify(answer.value_json))}</p>}
                </article>
                );
              }))}
          </section>
        )}
        {section === "pretest" && pretest && <AdmissionPretestReview key={status} choiceId={row.id} programId={row.program_id}
          settingsPath={`${programSectionPath(basePath, row.program_id, "pendaftaran")}?bagian=pre-test`} onUpdate={onRefresh} />}
        {section === "notes" && (
          <section className="admission-detail-panel" aria-label="Catatan peninjauan">
            <label className="admission-section-title" htmlFor="admission-notes">Catatan internal</label>
            <textarea id="admission-notes" className="field-control min-h-28" maxLength={4000} value={notes}
              onChange={(event) => setNotesDraft(event.target.value)} disabled={busy}
              aria-describedby="admission-notes-help" placeholder="Catatan pemeriksaan untuk pengelola…" />
            <p className="admission-match-count" id="admission-notes-help">{notes.length}/4.000 · Hanya terlihat oleh pengelola</p>
            {notesRequired && !notes.trim() && <p className="program-error">Catatan keputusan wajib diisi untuk status ini.</p>}
            <div className="admission-detail-actions">
              <Button size="sm" variant="outline" onClick={() => void saveNotes()}
                disabled={busy || refreshing || !dirtyNotes || (notesRequired && !notes.trim())}>
                {busy ? "Menyimpan…" : "Simpan catatan"}
              </Button>
              {dirtyNotes && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setNotesDraft(null)}>Batalkan perubahan</Button>}
            </div>
          </section>
        )}
      </div>
      {actionError && <p className="program-error" role="alert">{actionError}</p>}
      {answerError && section !== "answers" && (
        <div className="admission-workspace-alert" role="alert">
          <p>{answerError}</p>
          <Button size="sm" variant="outline" onClick={() => setSection("answers")}>Buka jawaban</Button>
        </div>
      )}
      <div className="admission-detail-footer">
        <Button variant="ghost" size="icon" disabled={refreshing || busy} onClick={onRefresh} aria-label="Muat ulang status pendaftaran">
          <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
        </Button>
        <Button variant="outline" disabled={busy} onClick={onClose}>Kembali ke antrean</Button>
        {onNext && <Button variant="outline" disabled={busy || dirtyNotes || refreshing} onClick={onNext}>Berikutnya <ArrowRight size={15} /></Button>}
        {status !== "accepted" && (
          <Button disabled={busy || loading || refreshing || !!answerError || !row.programs} onClick={() => setDecision(true)}>
            {status === "rejected" ? "Buka kembali review" : status === "accepted_next" ? "Proses penempatan" : "Proses pendaftaran"}
          </Button>
        )}
      </div>
      {messageOpen && template && <AdmissionWhatsAppDialog key={template} row={row} template={template} onClose={() => setMessageOpen(false)} />}
      {decision && (
        <AdmissionDecisionDialog row={row} initialNotes={notes} basePath={basePath}
          onClose={() => setDecision(false)}
          onSaved={(result, message, savedNotes) => {
            setDecision(false);
            saved(result, message, savedNotes);
          }} />
      )}
    </Dialog>
  );
}
