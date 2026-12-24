import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, CheckCircle2, ClipboardCheck, Clock3, ExternalLink, RotateCcw, XCircle } from "lucide-react";
import { Dialog } from "../ui/dialog";
import { WizardSteps } from "../ui/wizard-steps";
import { Button } from "../ui/button";
import { applicantStatusLabels } from "../../lib/admission";
import {
  admissionMutationError,
  applicationSelectionStage,
  applicationStatus,
  confirmedAdmissionResult,
  type ApplicationRow,
} from "../../lib/admissionWorkspace";
import type { Batch, ClassGroup, Halaqah } from "../../lib/enrollment";
import { programSectionPath } from "../../lib/programWorkspace";
import { supabase } from "../../lib/supabase";
import { pretestBlocksAdmission, pretestScore, pretestStatusLabels } from "../../lib/admissionPretest";
const actions = [
  {
    value: "approve_selection",
    label: "Luluskan seleksi",
    description: "Buka tahap keputusan penerimaan untuk pendaftar ini.",
    icon: ClipboardCheck,
    tone: "emerald",
  },
  {
    value: "under_review",
    label: "Mulai review",
    description: "Tandai pendaftaran sedang diperiksa.",
    icon: Clock3,
    tone: "violet",
  },
  {
    value: "revision_requested",
    label: "Perlu revisi",
    description: "Catat data yang perlu diperbaiki dan hubungi pendaftar.",
    icon: RotateCcw,
    tone: "amber",
  },
  {
    value: "accepted",
    label: "Terima & daftarkan",
    description: "Hubungkan pendaftar dengan profil peserta dan program.",
    icon: CheckCircle2,
    tone: "emerald",
  },
  {
    value: "accepted_next",
    label: "Terima untuk sesi berikutnya",
    description: "Catat penerimaan tanpa mendaftarkan peserta ke kelas saat ini.",
    icon: CalendarClock,
    tone: "blue",
  },
  {
    value: "rejected",
    label: "Tolak pendaftaran",
    description: "Tutup pengajuan dengan catatan internal.",
    icon: XCircle,
    tone: "rose",
  },
] as const;
type DecisionAction = (typeof actions)[number]["value"];
export function AdmissionDecisionDialog({
  row,
  initialNotes,
  basePath,
  onClose,
  onSaved,
}: {
  row: ApplicationRow;
  initialNotes: string;
  basePath: string;
  onClose: () => void;
  onSaved: (
    result: ReturnType<typeof confirmedAdmissionResult>,
    message: string,
    savedNotes: string,
  ) => void;
}) {
  const previous = applicationStatus(row);
  const selectionPending = applicationSelectionStage(row) === "pending";
  const test = row.admission_pretest_assignments;
  const pretestBlocked = pretestBlocksAdmission(test);
  const reserved = previous === "accepted_next";
  const [step, setStep] = useState(0);
  const [action, setAction] = useState<DecisionAction | "">(previous === "under_review" || reserved || (test && previous !== "rejected") ? "" : "under_review");
  const [notes, setNotes] = useState(initialNotes);
  const notesInput = useRef<HTMLTextAreaElement>(null);
  const [missingNotes, setMissingNotes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [placementError, setPlacementError] = useState("");
  const [retry, setRetry] = useState(0);
  const [groups, setGroups] = useState<{
    batches: Batch[];
    classes: ClassGroup[];
    halaqahs: Halaqah[];
  }>({ batches: [], classes: [], halaqahs: [] });
  const [placement, setPlacement] = useState({
    batch: "",
    classId: "",
    halaqah: "",
  });
  const scheduled = row.programs?.curriculum_model === "angkatan";
  const accepting = action === "accepted";
  const withPlacement = accepting && scheduled;
  const steps = withPlacement
    ? ["Keputusan", "Penempatan", "Tinjau"]
    : ["Keputusan", "Tinjau"];
  useEffect(() => {
    if (!withPlacement) return;
    const controller = new AbortController();
    setLoading(true);
    setPlacementError("");
    void (async () => {
      try {
        const [batches, classes, halaqahs] = await Promise.all([
          supabase
            .from("batches")
            .select("id,program_id,code,name,status")
            .eq("program_id", row.program_id)
            .eq("status", "active")
            .order("name")
            .abortSignal(controller.signal),
          supabase
            .from("classes")
            .select("id,program_id,batch_id,code,name,status")
            .eq("program_id", row.program_id)
            .eq("status", "active")
            .order("name")
            .abortSignal(controller.signal),
          supabase
            .from("halaqahs")
            .select("id,class_id,code,name,status,classes!inner(program_id)")
            .eq("classes.program_id", row.program_id)
            .eq("status", "active")
            .order("name")
            .abortSignal(controller.signal),
        ]);
        if (controller.signal.aborted) return;
        if (batches.error || classes.error || halaqahs.error) throw new Error();
        setGroups({
          batches: batches.data ?? [],
          classes: classes.data ?? [],
          halaqahs: halaqahs.data ?? [],
        });
      } catch {
        if (!controller.signal.aborted)
          setPlacementError("Pilihan kelas belum dapat dimuat. Coba lagi.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [withPlacement, row.program_id, retry]);
  const canAccept =
    ["submitted", "under_review", "revision_requested", "accepted_next"].includes(previous) &&
    row.programs?.status === "active" && !selectionPending && !pretestBlocked;
  const decisionLabel = action === "approve_selection" ? "Lolos seleksi" : action ? applicantStatusLabels[action] : "";
  const options = actions.filter(({ value }) => {
    if (previous === "rejected") return value === "under_review";
    if (reserved) return value === "accepted" || value === "under_review";
    if (value === "accepted_next") return !!test;
    if (value === "approve_selection") return selectionPending;
    return value !== previous;
  });
  const groupReminder = !!test && action === "rejected";
  const availableClasses = groups.classes.filter((group) => (group.batch_id ?? "") === placement.batch);
  const availableHalaqahs = groups.halaqahs.filter((group) => group.class_id === placement.classId);
  const requiresNotes = action === "revision_requested" || action === "rejected";
  function next() {
    setError("");
    if (!action) return;
    if (requiresNotes && !notes.trim()) {
      setMissingNotes(true);
      notesInput.current?.focus();
      notesInput.current?.scrollIntoView({ block: "center" });
      return;
    }
    if (withPlacement && step === 1 && (loading || placementError)) return;
    setStep((value) => value + 1);
  }
  async function save() {
    if (!action) return;
    setError("");
    setBusy(true);
    try {
      const common = {
        p_choice_id: row.id,
        p_notes: notes,
        p_expected_status: row.review_status ?? null,
        p_expected_updated_at: row.review_updated_at ?? null,
      };
      const { data, error } = await (accepting
        ? supabase.rpc(reserved ? "admin_activate_next_session" : "admin_accept_application", {
            ...common,
            p_batch_id: placement.batch || null,
            p_class_id: placement.classId || null,
            p_halaqah_id: placement.halaqah || null,
          })
        : action === "approve_selection"
          ? supabase.rpc("admin_approve_admission_selection", common)
          : supabase.rpc("admin_review_application", {
            ...common,
            p_status: action,
          }));
      if (error) throw error;
      const result = confirmedAdmissionResult(data, accepting);
      if (result.choice_id !== row.id || result.status !== (action === "approve_selection" ? "under_review" : action)
        || (action === "approve_selection" && !result.selection_approved_at))
        throw new Error("Server belum mengonfirmasi keputusan yang dipilih.");
      onSaved(
        result,
        accepting
          ? (result.enrollment_action === "unchanged" ? "Pendaftaran diterima. Peserta sudah terdaftar di program." : "Pendaftaran diterima dan peserta terdaftar di program.")
          : action === "approve_selection"
            ? "Seleksi disetujui. Pendaftaran siap untuk keputusan penerimaan."
            : action === "accepted_next"
              ? "Diterima untuk sesi berikutnya. Penempatan kelas dapat diproses saat sesi dibuka."
            : `Keputusan tersimpan. Status pendaftaran ${decisionLabel.toLocaleLowerCase("id-ID")}.`,
        notes,
      );
    } catch (error) {
      setError(admissionMutationError(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Proses pendaftaran"
      busy={busy}
      onClose={onClose}
      className="admission-decision-dialog"
    >
      <WizardSteps steps={steps} current={step} />
      <p className="admission-choice-summary">
        {row.applicants.full_name}
        <span>{row.programs?.name}</span>
        {test && <span>Pre-test · {pretestStatusLabels[test.status]}{test.score !== null && ` · ${pretestScore(test.score)}`}</span>}
      </p>
      {error && (
        <p className="program-error" role="alert">
          {error}
        </p>
      )}
      <fieldset disabled={busy} className="admission-wizard-content">
        {step === 0 && (
          <div className="space-y-4">
            <div
              className="admission-decision-options"
              role="radiogroup"
              aria-label="Keputusan pendaftaran"
            >
              {options.map((item) => (
                <label
                  className={`admission-decision-option admission-tone-${item.tone}`}
                  key={item.value}
                >
                  <input
                    type="radio"
                    name="admission-decision"
                    checked={action === item.value}
                    disabled={
                      (item.value === "approve_selection" && pretestBlocked) ||
                      (item.value === "accepted_next" && (!canAccept || test?.score == null)) ||
                      (item.value === "accepted" && !canAccept)
                    }
                    onChange={() => { setAction(item.value); setMissingNotes(false); }}
                  />
                  <item.icon size={20} aria-hidden="true" />
                  <span>
                    <strong>{item.value === "under_review" && previous !== "submitted" ? "Buka kembali review"
                      : item.value === "accepted" && reserved ? "Aktifkan penerimaan"
                      : item.value === "accepted" && test ? "Terima untuk sesi ini"
                      : item.value === "rejected" && test ? "Tolak untuk sesi ini" : item.label}</strong>
                    <small>{item.value === "rejected" && test ? "Panitia akan memasukkan pendaftar ke rombongan belajar pada sesi berikutnya."
                      : item.value === "under_review" && reserved ? "Batalkan keputusan sesi berikutnya dan tinjau ulang pengajuan."
                      : item.description}</small>
                  </span>
                </label>
              ))}
            </div>
            {test && test.score === null ? <p className="program-notice">Tunggu pre-test dikirim sebelum menerima untuk sesi berikutnya.{pretestBlocked && " Untuk seleksi, nilai minimum juga wajib terpenuhi."}</p>
              : pretestBlocked ? <p className="program-notice">Pendaftar harus memenuhi nilai minimum pre-test sebelum dapat diterima. Lihat status pada bagian Pre-test.</p> : selectionPending && (
              <p className="program-notice">Luluskan tahap seleksi untuk membuka pilihan penerimaan.</p>
            )}
            {row.programs?.status !== "active" && (
              <div className="program-notice">
                <p>Aktifkan program sebelum menerima peserta.</p>
                <Link to={programSectionPath(basePath, row.program_id, "detail-program")} target="_blank" rel="noopener noreferrer">
                  Buka program di tab baru
                </Link>
              </div>
            )}
            <label className="grid gap-2 text-sm font-medium">
              Catatan keputusan{" "}
              {requiresNotes ? "(wajib)" : "(opsional)"}
              <textarea
                className="field-control min-h-24"
                ref={notesInput}
                required={requiresNotes}
                aria-invalid={missingNotes}
                aria-describedby={missingNotes ? "admission-notes-error" : undefined}
                maxLength={4000}
                value={notes}
                onChange={(event) => { setNotes(event.target.value); setMissingNotes(false); }}
                placeholder="Catatan internal untuk pengelola…"
              />
            </label>
            {missingNotes && <p id="admission-notes-error" className="program-error" role="alert">Catatan keputusan wajib diisi.</p>}
            <p className="text-xs text-muted-foreground">
              Pendaftar dapat melihat status pengajuan. Catatan hanya terlihat oleh pengelola.
            </p>
          </div>
        )}
        {withPlacement && step === 1 && (
          <div className="space-y-4">
            {loading ? (
              <p role="status">Memuat pilihan kelas…</p>
            ) : placementError ? (
              <div className="program-error" role="alert">
                <p>{placementError}</p>
                <div className="admission-detail-actions mt-2">
                  <Button variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>Coba lagi</Button>
                  <Button variant="outline" size="sm" onClick={() => {
                    setPlacement({ batch: "", classId: "", halaqah: "" });
                    setStep(2);
                  }}>Tentukan penempatan nanti</Button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Penempatan bisa dilengkapi dari profil peserta setelah penerimaan.
                </p>
                <label className="grid gap-2 text-sm font-medium">
                  Angkatan
                  <select
                    className="field-control"
                    disabled={!groups.batches.length}
                    value={placement.batch}
                    onChange={(event) =>
                      setPlacement({
                        batch: event.target.value,
                        classId: "",
                        halaqah: "",
                      })
                    }
                  >
                    <option value="">{groups.batches.length ? "Tentukan nanti" : "Belum ada angkatan aktif"}</option>
                    {groups.batches.map((group) => (
                      <option key={group.id} value={group.id}>
                        {group.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-medium">
                  Kelas
                  <select
                    className="field-control"
                    disabled={!availableClasses.length}
                    value={placement.classId}
                    onChange={(event) =>
                      setPlacement((current) => ({
                        ...current,
                        classId: event.target.value,
                        halaqah: "",
                      }))
                    }
                  >
                    <option value="">{availableClasses.length ? "Tentukan nanti" : placement.batch ? "Belum ada kelas aktif" : "Pilih angkatan atau tentukan nanti"}</option>
                    {availableClasses.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-medium">
                  Halaqah
                  <select
                    className="field-control"
                    disabled={!availableHalaqahs.length}
                    value={placement.halaqah}
                    onChange={(event) =>
                      setPlacement((current) => ({
                        ...current,
                        halaqah: event.target.value,
                      }))
                    }
                  >
                    <option value="">{placement.classId && !availableHalaqahs.length ? "Belum ada halaqah aktif" : "Tanpa halaqah"}</option>
                    {availableHalaqahs.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.name}
                        </option>
                      ))}
                  </select>
                </label>
                {!groups.classes.length && (
                  <Button asChild size="sm" variant="outline">
                    <Link to={programSectionPath(basePath, row.program_id, "angkatan-kelas")} target="_blank" rel="noopener noreferrer">
                      Kelola kelas di tab baru <ExternalLink size={14} />
                    </Link>
                  </Button>
                )}
              </>
            )}
          </div>
        )}
        {step === steps.length - 1 && (
          <section className="program-review">
            <h3>Tinjau keputusan</h3>
            <dl>
              <div>
                <dt>Keputusan</dt>
                <dd>{decisionLabel}</dd>
              </div>
              {withPlacement && (
                <>
                  <div>
                    <dt>Angkatan</dt>
                    <dd>
                      {groups.batches.find(
                        (group) => group.id === placement.batch,
                      )?.name ?? "Tentukan nanti"}
                    </dd>
                  </div>
                  <div>
                    <dt>Kelas</dt>
                    <dd>
                      {groups.classes.find(
                        (group) => group.id === placement.classId,
                      )?.name ?? "Tentukan nanti"}
                    </dd>
                  </div>
                  <div>
                    <dt>Halaqah</dt>
                    <dd>
                      {groups.halaqahs.find(
                        (group) => group.id === placement.halaqah,
                      )?.name ?? "Tanpa halaqah"}
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt>Catatan internal</dt>
                <dd>{notes || "Tanpa catatan"}</dd>
              </div>
            </dl>
            {accepting && (
              <p className="program-notice mt-3">
                Penempatan ini berlaku untuk pendaftaran baru ke program.
              </p>
            )}
            {(action === "accepted_next" || groupReminder) && (
              <p className="program-notice mt-3">
                {groupReminder ? "Pendaftar belum diterima pada sesi ini dan akan dimasukkan ke rombongan belajar sesi berikutnya."
                  : "Pendaftar diterima untuk sesi berikutnya. Aktifkan penerimaan saat kelas siap."}
                {" "}Nama akan muncul di filter Rombel sesi berikutnya. WhatsApp belum dikirim.
              </p>
            )}
            {reserved && action === "under_review" && <p className="program-notice">Keputusan diterima untuk sesi berikutnya akan dibatalkan.</p>}
          </section>
        )}
        <div className="wizard-footer">
          <Button
            variant="outline"
            onClick={() => (step ? setStep((value) => value - 1) : onClose())}
          >
            {step ? "Kembali" : "Batal"}
          </Button>
          <Button
            disabled={!action || (withPlacement && step === 1 && (loading || !!placementError))}
            onClick={() => (step === steps.length - 1 ? void save() : next())}
          >
            {busy
              ? "Menyimpan…"
              : step === steps.length - 1
                ? "Simpan keputusan"
                : "Lanjut"}
          </Button>
        </div>
      </fieldset>
    </Dialog>
  );
}
