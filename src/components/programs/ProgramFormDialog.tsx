import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Save } from "lucide-react";
import { useAuthSession } from "../../app/providers/authSessionContext";
import type { StaffProfile } from "../../lib/academic";
import {
  programUnitOptions,
  type MvpFeatureFlags,
  type Program,
  type ProgramStatus,
  type Unit,
} from "../../lib/organization";
import { normalizeProgramFlags, programModelLabel, programStatusLabels } from "../../lib/programWorkspace";
import { supabase } from "../../lib/supabase";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Input } from "../ui/input";
import { WizardSteps } from "../ui/wizard-steps";
import { ProgramUnitField } from "./ProgramUnitField";

const steps = [
  { title: "Identitas", description: "Pilih unit pengelola dan isi informasi yang mengenalkan program kepada peserta." },
  { title: "Pembelajaran", description: "Tentukan cara peserta belajar dan siapa yang mendampingi mereka." },
  { title: "Fitur & biaya", description: "Atur biaya dan fitur yang digunakan program." },
  { title: "Tinjau", description: "Periksa pengaturan sebelum menyimpan." },
];
const reviewStep = steps.length - 1;
const deliveryModes = { online: "Daring", offline: "Tatap muka", hybrid: "Gabungan" };
const featureGroups = [
  {
    title: "Pendaftaran",
    options: [
      { key: "use_direct_enrollment", label: "Daftar langsung dari katalog", hint: "Untuk seleksi, gunakan formulir dan atur pre-test di tab Pendaftaran." },
      { key: "use_custom_enrollment_number", label: "Nomor peserta kustom", hint: "Gunakan pola nomor pendaftaran yang disiapkan untuk program." },
    ],
  },
  {
    title: "Hasil belajar",
    options: [
      { key: "use_certificate", label: "Sertifikat", hint: "Siapkan penerbitan sertifikat bagi peserta yang memenuhi syarat kelulusan." },
    ],
  },
] as const;

type UnitOption = Pick<Unit, "id" | "name" | "code" | "status" | "organizations">;
type Options<T> = { status: "loading" | "ready" | "error"; items: T[] };
type InvalidField = "unit" | "name" | "code" | "payment";
type FormErrors = Partial<Record<InvalidField, string>>;

export function ProgramFormDialog({
  program,
  onClose,
  onSaved,
}: {
  program?: Program | null;
  onClose: () => void;
  onSaved: (program: Program) => void;
}) {
  const { permissions } = useAuthSession();
  const canManageUnits = permissions.includes("units.manage");
  const assignedUnitId = program?.unit_id;
  const [step, setStep] = useState(0);
  const [furthestStep, setFurthestStep] = useState(0);
  const [units, setUnits] = useState<Options<UnitOption>>({ status: "loading", items: [] });
  const [staff, setStaff] = useState<Options<StaffProfile>>({ status: "loading", items: [] });
  const [unitRevision, setUnitRevision] = useState(0);
  const [staffRevision, setStaffRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [saveError, setSaveError] = useState("");
  const [focusRequest, setFocusRequest] = useState<{ field?: InvalidField }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const saveAlert = useRef<HTMLParagraphElement>(null);
  const unitSettingsOpened = useRef(false);
  const formId = useId();
  const [form, setForm] = useState(() => ({
    unit_id: assignedUnitId ?? "",
    name: program?.name ?? "",
    code: program?.code ?? "",
    description: program?.description ?? "",
    program_type: program?.program_type ?? "general",
    curriculum_model: program?.curriculum_model ?? "mandiri",
    delivery_mode: program?.delivery_mode ?? "online",
    status: program?.status ?? ("draft" as ProgramStatus),
    teacher_user_id: program?.teacher_user_id ?? "",
    feature_flags: normalizeProgramFlags(program?.feature_flags),
  }));

  useEffect(() => {
    const controller = new AbortController();
    void supabase.from("units")
      .select("id,name,code,status,organizations(name)")
      .order("name").order("code")
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (error) {
          setUnits((current) => ({ ...current, status: "error" }));
          return;
        }
        const { options, initialUnitId } = programUnitOptions((data ?? []) as unknown as UnitOption[], assignedUnitId);
        setUnits({ status: "ready", items: options });
        if (initialUnitId) setForm((current) => current.unit_id ? current : { ...current, unit_id: initialUnitId });
      });
    return () => controller.abort();
  }, [assignedUnitId, unitRevision]);

  useEffect(() => {
    const controller = new AbortController();
    void supabase.from("profiles")
      .select("id,full_name,email,user_roles!inner(roles!inner(code))")
      .eq("status", "active")
      .in("user_roles.roles.code", ["teacher", "mentor", "admin", "super_admin"])
      .order("full_name")
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (controller.signal.aborted) return;
        setStaff(error ? { status: "error", items: [] } : { status: "ready", items: (data ?? []) as StaffProfile[] });
      });
    return () => controller.abort();
  }, [staffRevision]);

  const reloadUnits = useCallback(() => {
    setUnits((current) => ({ ...current, status: "loading" }));
    setFieldErrors((current) => ({ ...current, unit: undefined }));
    setUnitRevision((current) => current + 1);
  }, []);

  useEffect(() => {
    function refreshAfterSettings() {
      if (!unitSettingsOpened.current || document.visibilityState !== "visible") return;
      unitSettingsOpened.current = false;
      reloadUnits();
    }
    window.addEventListener("focus", refreshAfterSettings);
    document.addEventListener("visibilitychange", refreshAfterSettings);
    return () => {
      window.removeEventListener("focus", refreshAfterSettings);
      document.removeEventListener("visibilitychange", refreshAfterSettings);
    };
  }, [reloadUnits]);

  useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.field) {
      document.getElementById(formId + "-" + focusRequest.field)?.focus();
    } else {
      heading.current?.closest(".workspace-dialog__body")?.scrollTo({ top: 0 });
      heading.current?.focus({ preventScroll: true });
    }
  }, [focusRequest, formId]);

  useEffect(() => {
    if (saveError) saveAlert.current?.focus();
  }, [saveError]);

  const selectedUnit = units.items.find((unit) => unit.id === form.unit_id);
  const teacher = staff.items.find((person) => person.id === form.teacher_user_id);
  const teacherName = teacher?.full_name || teacher?.email || (form.teacher_user_id ? "Pengampu saat ini" : "Belum ditentukan");
  const model = programModelLabel(form.curriculum_model);
  const deliveryMode = deliveryModes[form.delivery_mode as keyof typeof deliveryModes] ?? form.delivery_mode;
  const hasSpp = form.feature_flags.payment_type === "spp";

  function inputId(name: string) {
    return formId + "-" + name;
  }

  function field(key: "name" | "code" | "description" | "curriculum_model" | "delivery_mode" | "teacher_user_id") {
    return {
      value: form[key],
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const value = event.target.value;
        setForm((current) => ({ ...current, [key]: value }));
        if (key === "name" || key === "code") clearFieldError(key);
      },
    };
  }

  function clearFieldError(name: InvalidField) {
    setFieldErrors((current) => current[name] ? { ...current, [name]: undefined } : current);
  }

  function changeFlag<K extends keyof MvpFeatureFlags>(key: K, value: MvpFeatureFlags[K]) {
    setForm((current) => ({ ...current, feature_flags: { ...current.feature_flags, [key]: value } }));
  }

  function showStep(index: number, field?: InvalidField) {
    setStep(index);
    setFocusRequest({ field });
  }

  function validate(through: number) {
    const errors: FormErrors = {};
    if (units.status !== "ready" || !selectedUnit) {
      errors.unit = units.status === "loading"
        ? "Tunggu hingga pilihan unit selesai dimuat."
        : units.status === "error" ? "Muat ulang pilihan unit untuk melanjutkan." : "Pilih unit pengelola untuk melanjutkan.";
    }
    if (!form.name.trim()) errors.name = "Isi nama program.";
    if (!form.code.trim()) errors.code = "Isi kode program.";
    if (through >= 2 && hasSpp && (!Number.isInteger(form.feature_flags.payment_amount) || Number(form.feature_flags.payment_amount) < 1)) {
      errors.payment = "Isi nominal SPP dalam rupiah utuh, minimal Rp1.";
    }
    setFieldErrors(errors);
    const firstField = (["unit", "name", "code", "payment"] as const).find((key) => errors[key]);
    if (firstField) showStep(firstField === "payment" ? 2 : 0, firstField);
    return !firstField;
  }

  function goToStep(index: number) {
    if (busy || index === step) return;
    setSaveError("");
    if (index > step && !validate(index - 1)) return;
    showStep(index);
    setFurthestStep((current) => Math.max(index, current));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (step < reviewStep) {
      goToStep(step + 1);
      return;
    }
    setSaveError("");
    if (!validate(reviewStep)) return;
    setBusy(true);
    try {
      const payload = {
        ...form,
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        description: form.description.trim() || null,
        teacher_user_id: form.teacher_user_id || null,
        feature_flags: normalizeProgramFlags(form.feature_flags),
        status: program ? form.status : "draft",
      };
      const request = program
        ? supabase.from("programs").update(payload).eq("id", program.id)
        : supabase.from("programs").insert(payload);
      const { data, error } = await request.select("*,units(code,name)").single();
      if (error) {
        if (error.code === "23505") {
          setFieldErrors({ code: "Kode ini sudah digunakan di unit yang dipilih. Gunakan kode lain." });
          showStep(0, "code");
          return;
        }
        if (error.code === "42501" || error.code === "PGRST116") {
          setSaveError("Akun Anda belum memiliki akses untuk menyimpan program di unit ini.");
          return;
        }
        if (error.message.includes("Nonaktifkan pre-test")) {
          setSaveError("Nonaktifkan pre-test di tab Pendaftaran sebelum memilih daftar langsung.");
          return;
        }
        throw error;
      }
      if (!data?.id) throw new Error("Program belum tersimpan.");
      onSaved(data as Program);
    } catch {
      setSaveError("Program belum tersimpan. Coba simpan lagi.");
    } finally {
      setBusy(false);
    }
  }

  const reviewSections: { step: number; rows: [string, string][] }[] = [
    { step: 0, rows: [
      ["Unit", selectedUnit?.name ?? program?.units?.name ?? "Belum dipilih"],
      ["Nama program", form.name.trim()],
      ["Kode", form.code.trim().toUpperCase()],
      ["Deskripsi", form.description.trim() || "Belum diisi"],
    ] },
    { step: 1, rows: [
      ["Model belajar", model],
      ["Bentuk pertemuan", deliveryMode],
      ["Pengampu", teacherName],
    ] },
    { step: 2, rows: [
      ["Biaya", hasSpp ? "SPP Rp" + Number(form.feature_flags.payment_amount).toLocaleString("id-ID") : "Gratis"],
      ["Fitur aktif", featureGroups.flatMap(({ options }) => options.filter(({ key }) => form.feature_flags[key]).map(({ label }) => label)).join(", ") || "Belum ada"],
      ["Status program", program ? programStatusLabels[form.status] : "Draf"],
    ] },
  ];

  return (
    <Dialog
      title={program ? "Pengaturan program" : "Buat program"}
      busy={busy}
      onClose={onClose}
      initialFocus={heading}
      className="program-setup-dialog"
      footer={
        <>
          <Button type="button" variant="outline" disabled={busy} onClick={() => step ? goToStep(step - 1) : onClose()}>
            {step > 0 && <ArrowLeft size={16} aria-hidden="true" />}
            {step > 0 ? "Kembali" : "Batal"}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {busy ? "Menyimpan…" : step < reviewStep ? "Lanjut" : program ? "Simpan perubahan" : "Simpan draf"}
            {!busy && (step < reviewStep ? <ArrowRight size={16} aria-hidden="true" /> : <Save size={16} aria-hidden="true" />)}
          </Button>
        </>
      }
    >
      <WizardSteps steps={steps.map(({ title }) => title)} current={step} lastSelectable={furthestStep} disabled={busy} onSelect={goToStep} />
      <form id={formId} className="program-setup-form" onSubmit={(event) => void save(event)} noValidate>
        <div className="program-setup-heading">
          <h3 ref={heading} tabIndex={-1}>{steps[step].title}</h3>
          <p>{steps[step].description}</p>
        </div>
        {saveError && <p ref={saveAlert} tabIndex={-1} className="program-error" role="alert">{saveError}</p>}

        {step === 0 && (
          <div className="program-form-grid">
            <ProgramUnitField
              id={inputId("unit")} units={units.items} status={units.status}
              value={form.unit_id} error={fieldErrors.unit} canManage={canManageUnits}
              onChange={(unit_id) => {
                setForm((current) => ({ ...current, unit_id }));
                clearFieldError("unit");
              }}
              onReload={reloadUnits}
              onOpenSettings={() => { unitSettingsOpened.current = true; }}
            />
            <div className="program-setup-field">
              <label className="program-setup-label" htmlFor={inputId("name")}>Nama program <span aria-hidden="true">*</span></label>
              <Input id={inputId("name")} required {...field("name")} placeholder="Tahsin Dasar"
                aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? inputId("name-error") : undefined} />
              {fieldErrors.name && <p className="program-setup-field-error" id={inputId("name-error")} role="alert">{fieldErrors.name}</p>}
            </div>
            <div className="program-setup-field">
              <label className="program-setup-label" htmlFor={inputId("code")}>Kode program <span aria-hidden="true">*</span></label>
              <Input id={inputId("code")} required {...field("code")} placeholder="THS-01" className="uppercase"
                spellCheck={false} autoCapitalize="characters" aria-invalid={Boolean(fieldErrors.code)}
                aria-describedby={inputId("code-hint") + (fieldErrors.code ? " " + inputId("code-error") : "")} />
              <p className="program-setup-hint" id={inputId("code-hint")}>Gunakan kode yang unik dalam unit ini.</p>
              {fieldErrors.code && <p className="program-setup-field-error" id={inputId("code-error")} role="alert">{fieldErrors.code}</p>}
            </div>
            <div className="program-form-wide program-setup-field">
              <label className="program-setup-label" htmlFor={inputId("description")}>Deskripsi <small>Opsional</small></label>
              <textarea id={inputId("description")} className="field-control min-h-24" {...field("description")}
                placeholder="Apa yang akan dipelajari peserta?" />
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="program-form-grid">
            <div className="program-setup-field">
              <label className="program-setup-label" htmlFor={inputId("model")}>Model belajar</label>
              <select id={inputId("model")} className="field-control" {...field("curriculum_model")} aria-describedby={inputId("model-hint")}>
                <option value="mandiri">Mandiri</option>
                <option value="angkatan">Terjadwal (angkatan)</option>
                {!["mandiri", "angkatan"].includes(form.curriculum_model) && <option value={form.curriculum_model}>{model}</option>}
              </select>
              <p id={inputId("model-hint")} className="program-setup-hint">
                {form.curriculum_model === "angkatan"
                  ? "Peserta belajar bersama dalam angkatan dan kelas."
                  : form.curriculum_model === "mandiri"
                    ? "Peserta mengakses materi sesuai ritme belajarnya masing-masing."
                    : "Pilih Mandiri atau Terjadwal untuk mengubah model belajar yang tersimpan."}
              </p>
            </div>
            <div className="program-setup-field">
              <label className="program-setup-label" htmlFor={inputId("delivery")}>Bentuk pertemuan</label>
              <select id={inputId("delivery")} className="field-control" {...field("delivery_mode")}>
                {Object.entries(deliveryModes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                {!Object.hasOwn(deliveryModes, form.delivery_mode) && <option value={form.delivery_mode}>{deliveryMode}</option>}
              </select>
            </div>
            <div className="program-form-wide program-setup-field">
              <label className="program-setup-label" htmlFor={inputId("teacher")}>Pengampu <small>Opsional</small></label>
              <select id={inputId("teacher")} className="field-control" disabled={staff.status !== "ready"} {...field("teacher_user_id")}>
                <option value="">{staff.status === "loading" ? "Memuat pengampu…" : "Tentukan nanti"}</option>
                {form.teacher_user_id && !teacher && <option value={form.teacher_user_id}>Pengampu saat ini</option>}
                {staff.items.map((person) => <option key={person.id} value={person.id}>{person.full_name || person.email}</option>)}
              </select>
              {staff.status === "error" && (
                <div className="program-setup-retry" role="alert">
                  <span>Daftar pengampu belum dapat dimuat. Pengaturan lain bisa dilanjutkan.</span>
                  <Button type="button" variant="outline" onClick={() => {
                    setStaff({ status: "loading", items: [] });
                    setStaffRevision((current) => current + 1);
                  }}>Coba lagi</Button>
                </div>
              )}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div className="program-form-grid">
              <div className="program-setup-field">
                <label className="program-setup-label" htmlFor={inputId("billing")}>Biaya program</label>
                <select id={inputId("billing")} className="field-control" value={form.feature_flags.payment_type} onChange={(event) => {
                  changeFlag("payment_type", event.target.value === "spp" ? "spp" : "free");
                  clearFieldError("payment");
                }}>
                  <option value="free">Gratis</option>
                  <option value="spp">Berbayar (SPP)</option>
                </select>
              </div>
              {hasSpp && (
                <div className="program-setup-field">
                  <label className="program-setup-label" htmlFor={inputId("payment")}>Nominal SPP (Rp) <span aria-hidden="true">*</span></label>
                  <Input id={inputId("payment")} required type="number" min={1} step={1} inputMode="numeric"
                    placeholder="150000" value={form.feature_flags.payment_amount || ""}
                    aria-invalid={Boolean(fieldErrors.payment)} aria-describedby={fieldErrors.payment ? inputId("payment-error") : undefined}
                    onChange={(event) => {
                      changeFlag("payment_amount", Number(event.target.value));
                      clearFieldError("payment");
                    }} />
                  {fieldErrors.payment && <p className="program-setup-field-error" id={inputId("payment-error")} role="alert">{fieldErrors.payment}</p>}
                </div>
              )}
            </div>
            {featureGroups.map(({ title, options }) => (
              <fieldset className="program-setup-features" key={title}>
                <legend className="program-setup-label">{title}</legend>
                <div className="program-feature-options">
                  {options.map(({ key, label, hint }) => (
                    <label key={key}>
                      <input type="checkbox" checked={form.feature_flags[key]} onChange={(event) => changeFlag(key, event.target.checked)} />
                      <span>
                        <strong>{label}</strong>
                        <small className="program-setup-hint">{hint}</small>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            {program && (
              <div className="program-setup-field">
                <label className="program-setup-label" htmlFor={inputId("status")}>Status program</label>
                <select id={inputId("status")} className="field-control" value={form.status} onChange={(event) =>
                  setForm((current) => ({ ...current, status: event.target.value as ProgramStatus }))
                }>
                  {Object.entries(programStatusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                </select>
              </div>
            )}
          </div>
        )}

        {step === reviewStep && (
          <div className="program-setup-review">
            {reviewSections.map(({ step, rows }) => (
              <section key={step}>
                <header>
                  <h4>{steps[step].title}</h4>
                  <Button type="button" variant="ghost" disabled={busy} aria-label={"Ubah " + steps[step].title.toLowerCase()} onClick={() => goToStep(step)}>Ubah</Button>
                </header>
                <dl>
                  {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                </dl>
              </section>
            ))}
            {!program && <p className="program-choice-summary">Program disimpan sebagai draf. Buka kurikulum, pendaftaran, atau pengaturan untuk melanjutkan penyiapan.</p>}
            {program && form.unit_id !== program.unit_id && <p className="program-notice">Hak kelola admin unit akan mengikuti unit yang dipilih.</p>}
            {program && form.curriculum_model !== program.curriculum_model && <p className="program-notice">Kelas dan materi yang sudah dibuat tetap tersimpan setelah model belajar diubah.</p>}
            {program && form.status !== program.status && (
              <p className="program-notice">
                {form.status === "active" ? "Program aktif bisa diakses peserta yang terdaftar." : "Akses belajar peserta ditutup saat program berstatus draf atau diarsipkan."}
              </p>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}
