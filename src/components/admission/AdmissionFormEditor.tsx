import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { WizardSteps } from "../ui/wizard-steps";
import { useAuthSession } from "../../app/providers/authSessionContext";
import { admissionCommitmentPath } from "../../lib/admission";
import { admissionConfigurationReady, loadAdmissionGroupClaims, loadProgramAdmissionForms, type AdmissionGroupClaim } from "../../lib/admissionData";
import {
  admissionEditorSteps,
  admissionMutationError,
  admissionWindowLabels,
  configuredFormChanges,
  draftFromForm,
  findAdmissionDraftIssue,
  programAdmissionPublication,
  type AdmissionEditorStep,
  type AdmissionField,
  type AdmissionForm,
  type AdmissionProgram,
  type FormDraft,
  type GroupBucket,
} from "../../lib/admissionWorkspace";
import type { MvpFeatureFlags } from "../../lib/organization";
import { supabase } from "../../lib/supabase";
import { AdmissionDraftReview, AdmissionGroupsFields, AdmissionQuestionsFields, AdmissionSettingsFields } from "./AdmissionFormSteps";

type EditorData = { program: AdmissionProgram; forms: AdmissionForm[]; savedDraft: FormDraft; configurationReady: boolean };
type StoredDraft = { draft: FormDraft; step?: AdmissionEditorStep };

function readStoredDraft(key: string): StoredDraft | null {
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || "null") as StoredDraft | FormDraft | null;
    if (!cached) return null;
    const entry = "draft" in cached ? cached : { draft: cached };
    const { draft } = entry;
    return draft && typeof draft.title === "string" && typeof draft.description === "string" &&
      Array.isArray(draft.fields) && Array.isArray(draft.group_settings?.general_groups) &&
      Array.isArray(draft.group_settings?.ikhwan_groups) && Array.isArray(draft.group_settings?.akhwat_groups) ? entry : null;
  } catch {
    return null;
  }
}

const stepNotes = [
  "Pilih cara mendaftar dan atur kapan formulir dapat diisi.",
  "Susun pertanyaan dan halaman komitmen sesuai kebutuhan program.",
  "Kelola undangan WhatsApp atau Telegram untuk pendaftar.",
  "Periksa perubahan sebelum menerapkannya pada pendaftaran program.",
];

export function AdmissionFormEditor({ programId, initialStep, onFlagsChanged, onSaved }: {
  programId: string;
  initialStep?: AdmissionEditorStep;
  onFlagsChanged?: (flags: Partial<MvpFeatureFlags>) => void;
  onSaved?: () => void;
}) {
  const { user } = useAuthSession();
  const storageKey = `ypia:admission-draft:${user?.id ?? "unknown"}:${programId}`;
  const [editor, setEditor] = useState<EditorData | null>(null);
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const [step, setStep] = useState<AdmissionEditorStep>(initialStep ?? 0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [claims, setClaims] = useState<AdmissionGroupClaim[]>([]);
  const [claimsError, setClaimsError] = useState(false);
  const [reload, setReload] = useState(0);
  const [discardConfirm, setDiscardConfirm] = useState(false);
  const ignoreStored = useRef(false);
  const focusStep = useRef(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const saveRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setLoadError("");
    void (async () => {
      try {
        const [programResult, { programForms, globalForms }] = await Promise.all([
          supabase.from("programs").select("id,code,name,status,curriculum_model,feature_flags")
            .eq("id", programId).abortSignal(signal).single(),
          loadProgramAdmissionForms(programId, signal),
        ]);
        if (signal.aborted) return;
        if (programResult.error || !programResult.data) throw programResult.error ?? new Error();
        const program = programResult.data as AdmissionProgram;
        const forms = [...programForms, ...globalForms];
        const readiness = admissionConfigurationReady(forms, signal);
        const form = programForms[0] ?? null;
        let fields: AdmissionField[] = [];
        let recordedClaims: AdmissionGroupClaim[] = [];
        let usageFailed = false;
        if (form) {
          const [fieldResult, claimsResult] = await Promise.all([
            supabase.from("registration_form_fields").select("*").eq("form_id", form.id)
              .order("order_no").order("id").abortSignal(signal),
            loadAdmissionGroupClaims(form.id, signal).then((claims) => ({ claims, failed: false }), () => ({ claims: [], failed: true })),
          ]);
          if (signal.aborted) return;
          if (fieldResult.error) throw fieldResult.error;
          fields = (fieldResult.data ?? []) as AdmissionField[];
          recordedClaims = claimsResult.claims;
          usageFailed = claimsResult.failed;
        }

        const savedDraft = draftFromForm(form, program, fields);
        const configurationReady = await readiness;
        if (signal.aborted) return;
        const stored = ignoreStored.current ? null : readStoredDraft(storageKey);
        ignoreStored.current = false;
        setEditor({ program, forms, savedDraft, configurationReady });
        setDraft(stored ? { ...savedDraft, ...stored.draft } : savedDraft);
        setClaims(recordedClaims);
        setClaimsError(usageFailed);
        if (stored?.step !== undefined && Object.hasOwn(admissionEditorSteps, stored.step) && initialStep === undefined) setStep(stored.step);
      } catch {
        if (!signal.aborted) setLoadError("Pengaturan pendaftaran belum dapat dimuat.");
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [programId, storageKey, reload, initialStep]);

  useEffect(() => () => saveRequest.current?.abort(), []);

  const dirty = Boolean(draft && editor && JSON.stringify(draft) !== JSON.stringify(editor.savedDraft));
  const stale = Boolean(draft && editor && (
    draft.id !== editor.savedDraft.id || draft.updated_at !== editor.savedDraft.updated_at
  ));
  useEffect(() => {
    if (!draft || loading || loadError) return;
    try {
      if (dirty) sessionStorage.setItem(storageKey, JSON.stringify({ draft, step }));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The form can still be saved when session storage is unavailable.
    }
  }, [draft, loading, loadError, dirty, storageKey, step]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useLayoutEffect(() => {
    if (!focusStep.current || loading) return;
    focusStep.current = false;
    stepHeading.current?.focus({ preventScroll: true });
    stepHeading.current?.scrollIntoView({ block: "start" });
  }, [step, error, loading]);

  const usage = useMemo(() => {
    const buckets = new Map<GroupBucket, Map<number, number>>();
    for (const claim of claims) {
      const counts = buckets.get(claim.group_bucket) ?? new Map<number, number>();
      counts.set(claim.group_index, (counts.get(claim.group_index) ?? 0) + 1);
      buckets.set(claim.group_bucket, counts);
    }
    return buckets;
  }, [claims]);

  function change(patch: Partial<FormDraft>) {
    setDraft((current) => current ? { ...current, ...patch } : current);
    setError("");
    setMessage("");
  }

  function showStep(next: AdmissionEditorStep, issue = "") {
    if (next === step && issue === error) {
      stepHeading.current?.focus();
      return;
    }
    focusStep.current = true;
    setStep(next);
    setError(issue);
    setDiscardConfirm(false);
  }

  function goToStep(next: AdmissionEditorStep) {
    if (!draft || !editor || busy) return;
    const issue = next > step ? findAdmissionDraftIssue(draft, editor.program, next) : null;
    if (issue) showStep(issue.step, issue.message);
    else showStep(next);
  }

  function resetDraft() {
    if (!editor) return;
    setDraft(editor.savedDraft);
    setDiscardConfirm(false);
    setMessage("Versi tersimpan dimuat kembali.");
    showStep(0);
  }

  async function save() {
    if (!draft || !editor || busy || stale) return;
    if (!editor.configurationReady && configuredFormChanges(draft, editor.savedDraft)) {
      setError("Simpan perubahan seleksi, komitmen, dan jenis pertanyaan baru setelah layanan pendaftaran diperbarui.");
      return;
    }
    const problem = findAdmissionDraftIssue(draft, editor.program);
    if (problem) {
      showStep(problem.step, problem.message);
      return;
    }
    saveRequest.current?.abort();
    const controller = new AbortController();
    saveRequest.current = controller;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("admin_save_admission_form", {
        p_program_id: programId,
        p_form_id: draft.id,
        p_expected_updated_at: draft.updated_at,
        p_payload: {
          title: draft.title,
          description: draft.description,
          status: draft.status,
          direct: draft.direct,
          ...(editor.configurationReady ? {
            selection_required: draft.selection_required,
            selection_instructions: draft.selection_instructions,
            commitment: draft.commitment_required ? draft.commitment : null,
          } : {}),
          registration_open_at: draft.registration_open_at,
          registration_close_at: draft.registration_close_at,
          group_settings: draft.group_settings,
        },
        p_fields: draft.fields.map((field, index) => ({ ...field, order_no: index })),
      }).abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error) throw error;
      if (!data?.form_id || !data?.updated_at) throw new Error("Server belum mengonfirmasi formulir. Muat ulang sebelum mengulang.");
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // The refreshed server version remains the source of truth.
      }
      ignoreStored.current = true;
      showStep(0);
      focusStep.current = false;
      setLoading(true);
      setMessage("Pengaturan pendaftaran tersimpan.");
      onFlagsChanged?.(data.feature_flags ?? { use_direct_enrollment: draft.direct });
      onSaved?.();
      setReload((value) => value + 1);
    } catch (problem) {
      if (!controller.signal.aborted) setError(admissionMutationError(problem));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setError("");
      setMessage("Tautan publik disalin.");
    } catch {
      setError("Salin alamat dari kolom Tautan publik.");
    }
  }

  if (loading) return <p role="status" className="program-loading">Memuat pengaturan pendaftaran…</p>;
  if (loadError || !editor || !draft) return (
    <div className="admission-empty">
      <p role="alert" className="program-error">{loadError || "Program belum tersedia."}</p>
      <Button variant="outline" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
    </div>
  );

  const publication = programAdmissionPublication(editor.program, editor.forms);
  const publicUrl = publication.path ? new URL(publication.path, window.location.origin).toString() : null;
  const replacesActive = editor.forms.some((form) => form.program_id === programId && form.status === "active" && form.id !== editor.savedDraft.id);
  const reviewIssues = findAdmissionDraftIssue(draft, editor.program);

  return (
    <section className="program-panel admission-form-editor">
      <div className="admission-live-panel">
        <div>
          <h3>Pendaftaran publik</h3>
          <p>
            <span className={`admission-badge admission-tone-${["open", "direct"].includes(publication.state) ? "emerald" : "slate"}`}>
              {admissionWindowLabels[publication.state]}
            </span>
            {publication.form && <span className="admission-editor-hint">
              {publication.form.program_id ? publication.form.title : `Formulir umum · ${publication.form.title}`}
            </span>}
            {publication.form?.selection_required && <span className="admission-badge admission-tone-violet">Seleksi wajib</span>}
          </p>
          {!publication.path && <p className="admission-editor-hint">
            {publication.state === "inactive" ? "Aktifkan program agar pendaftaran dapat dibuka." : "Tautan tersedia setelah pengaturan pendaftaran diaktifkan dan disimpan."}
          </p>}
        </div>
        {publication.path && publicUrl && (
          <div className="admission-public-link">
            <label>
              Tautan publik
              <Input readOnly value={publicUrl} onFocus={(event) => event.currentTarget.select()} />
            </label>
            <div className="program-workspace-actions">
              <Button type="button" size="sm" variant="outline" onClick={() => void copyLink(publicUrl)}><Copy size={15} />Salin tautan</Button>
              <Button size="sm" variant="outline" asChild><a href={publication.path} target="_blank" rel="noreferrer">
                {publication.state === "direct" ? "Buka katalog" : "Buka formulir"} <ExternalLink size={15} />
              </a></Button>
              {publication.form?.commitment && (
                <Button size="sm" variant="outline" asChild>
                  <a href={admissionCommitmentPath(publication.path, publication.form)} target="_blank" rel="noopener noreferrer">
                    Buka komitmen <ExternalLink size={15} />
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="admission-editor-status">
        <p role="status">{message || (dirty ? "Draf lokal belum diterapkan" : draft.id ? "Pengaturan tersimpan" : "Siapkan formulir pertama")}</p>
        {dirty && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setDiscardConfirm(true)}>Buang draf lokal</Button>}
      </div>
      {!editor.configurationReady && (
        <p className="program-notice">Pengaturan seleksi, komitmen, dan jenis pertanyaan baru tersedia setelah layanan pendaftaran diperbarui.</p>
      )}

      {stale && <div className="program-notice" role="status">Versi server sudah berubah sejak draf ini dibuat. Periksa isian draf, lalu buang draf lokal untuk memakai versi terbaru.</div>}
      {discardConfirm && (
        <div className="admission-remove-confirm">
          <p>Buang perubahan lokal dan gunakan pengaturan yang tersimpan di server?</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setDiscardConfirm(false)}>Pertahankan draf</Button>
          <Button type="button" size="sm" onClick={resetDraft}>Gunakan versi tersimpan</Button>
        </div>
      )}

      <WizardSteps steps={admissionEditorSteps} current={step} disabled={busy} onSelect={(index) => goToStep(index as AdmissionEditorStep)} />
      <fieldset disabled={busy} className="admission-wizard-content">
        <div className="admission-editor-heading">
          <h3 ref={stepHeading} tabIndex={-1} aria-describedby={error ? "admission-step-error" : undefined}>{admissionEditorSteps[step]}</h3>
          <p>{step === 1 && !editor.configurationReady ? "Susun pertanyaan sesuai kebutuhan program." : stepNotes[step]}</p>
        </div>
        {error && <div id="admission-step-error" className="program-error flex flex-wrap items-center justify-between gap-2" role="alert">
          <span>{error}</span>
          {/muat ulang/i.test(error) && <Button type="button" variant="outline" size="sm" onClick={() => setReload((value) => value + 1)}>Muat ulang versi server</Button>}
        </div>}
        {step === 0 && <AdmissionSettingsFields draft={draft} update={change} configurationReady={editor.configurationReady} />}
        {step === 1 && <AdmissionQuestionsFields draft={draft} update={change} configurationReady={editor.configurationReady} />}
        {step === 2 && <AdmissionGroupsFields draft={draft} update={change} usage={usage} savedGroups={editor.savedDraft.group_settings}
          usageUnavailable={claimsError} onRetry={() => setReload((value) => value + 1)} />}
        {step === 3 && (
          <>
            {reviewIssues && <div className="program-notice flex flex-wrap items-center justify-between gap-2">
              <span>{reviewIssues.message}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => showStep(reviewIssues.step, reviewIssues.message)}>Perbaiki isian</Button>
            </div>}
            {replacesActive && <p className="program-notice">Menyimpan perubahan akan mengarsipkan formulir aktif sebelumnya dalam program ini.</p>}
            <AdmissionDraftReview draft={draft} goTo={goToStep} />
          </>
        )}
        <div className="admission-editor-footer">
          {step > 0 && <Button type="button" variant="outline" onClick={() => goToStep((step - 1) as AdmissionEditorStep)}>Kembali</Button>}
          <span>Langkah {step + 1} dari {admissionEditorSteps.length}</span>
          <Button type="button" disabled={busy || (step === 3 && (stale || (!dirty && Boolean(draft.id))))}
            onClick={() => step === 3 ? void save() : goToStep((step + 1) as AdmissionEditorStep)}>
            {busy ? "Menyimpan…" : step === 3 ? "Simpan pengaturan" : `Lanjut ke ${admissionEditorSteps[step + 1].toLowerCase()}`}
          </Button>
        </div>
      </fieldset>
    </section>
  );
}
