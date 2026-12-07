import { useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ClipboardCheck, ExternalLink, Plus, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { getRegistrationWindowState, type GroupSettings } from "../../lib/admission";
import {
  admissionFieldLabels,
  admissionGroupBuckets,
  admissionGroupLabels,
  admissionPlatformLabels,
  admissionWindowLabels,
  requiresConfiguredForm,
  validHttpLink,
  type AdmissionEditorStep,
  type AdmissionField,
  type FormDraft,
  type GroupBucket,
} from "../../lib/admissionWorkspace";
import { formatWibDateTime, fromWibDateTimeLocal, toWibDateTimeLocal } from "../../lib/dateRange";

type UpdateDraft = (patch: Partial<FormDraft>) => void;
type ScheduleKey = "registration_open_at" | "registration_close_at";
const scheduleFields = [
  { key: "registration_open_at", label: "Dibuka pada", clear: "Kosongkan waktu buka" },
  { key: "registration_close_at", label: "Ditutup pada", clear: "Kosongkan waktu tutup" },
] as const;

const questionPresets = {
  blank: { name: "Pertanyaan kosong", label: "", field_type: "text", is_required: false, help_text: "" },
  motivation: { name: "Motivasi", label: "Motivasi mengikuti program", field_type: "textarea", is_required: true, help_text: "" },
  checkbox: { name: "Pernyataan dengan kotak centang", label: "Saya dapat mengikuti jadwal program", field_type: "checkbox", is_required: false, help_text: "" },
  drive: {
    name: "Tautan Google Drive", label: "Dokumen pendukung", field_type: "google_drive", is_required: false,
    help_text: "Tempel tautan berbagi dan berikan akses baca kepada pengelola program.",
  },
} as const;

export function AdmissionSettingsFields({ draft, update, configurationReady }: {
  draft: FormDraft;
  update: UpdateDraft;
  configurationReady: boolean;
}) {
  const id = useId();
  const changeSchedule = (key: ScheduleKey, local: string) =>
    update({ [key]: fromWibDateTimeLocal(local) });

  return (
    <div className="admission-editor-stack">
      <fieldset className="admission-editor-fieldset">
        <legend>Cara pendaftaran</legend>
        <div className="admission-mode-options">
          {[
            { direct: false, label: "Formulir dan tinjauan", description: "Calon peserta mengisi formulir. Admin meninjau pengajuannya." },
            { direct: true, label: "Daftar langsung", description: "Peserta mendaftar lewat halaman program di katalog." },
          ].map(({ direct, label, description }) => (
            <label key={label} className="admission-mode-option">
              <input type="radio" name={`${id}-mode`} checked={draft.direct === direct} onChange={() => update({ direct })} />
              <span><strong>{label}</strong><small>{description}</small></span>
            </label>
          ))}
        </div>
      </fieldset>

      {draft.direct && <p className="program-notice">Formulir disimpan sebagai draf selama daftar langsung aktif. Pertanyaan dan undangan bisa dipakai lagi saat mode formulir diaktifkan.</p>}

      {!draft.direct && configurationReady && (
        <fieldset className="admission-editor-fieldset">
          <legend>Seleksi dan persetujuan</legend>
          <label className="admission-form-toggle">
            <input type="checkbox" checked={draft.selection_required} onChange={(event) => update({ selection_required: event.target.checked })} />
            <span>
              <strong>Wajib lolos seleksi sebelum diterima</strong>
              <small>Admin menyetujui hasil seleksi sebelum menerima pendaftar dan menentukan kelas.</small>
            </span>
          </label>
          {draft.selection_required && (
            <label className="admission-long-field">
              Petunjuk seleksi untuk calon peserta
              <textarea className="field-control min-h-24" maxLength={2000} value={draft.selection_instructions}
                onChange={(event) => update({ selection_instructions: event.target.value })}
                placeholder="Siapkan portofolio dan tunggu jadwal wawancara dari pengelola." />
            </label>
          )}
        </fieldset>
      )}

      <div className="admission-form-grid-fields">
        <label>
          Judul formulir
          <Input value={draft.title} maxLength={180} required onChange={(event) => update({ title: event.target.value })} />
        </label>
        <label>
          Status formulir
          <select className="field-control" disabled={draft.direct} value={draft.direct ? "draft" : draft.status}
            onChange={(event) => update({ status: event.target.value as FormDraft["status"] })}>
            <option value="draft">Draf</option>
            <option value="active">Aktif</option>
            <option value="archived">Diarsipkan</option>
          </select>
        </label>
        <label className="admission-field-wide">
          Instruksi untuk calon peserta
          <textarea className="field-control min-h-24" maxLength={4000} value={draft.description}
            onChange={(event) => update({ description: event.target.value })}
            placeholder="Contoh: Siapkan nomor WhatsApp aktif sebelum mengisi formulir." />
        </label>
      </div>

      <fieldset className="admission-editor-fieldset admission-schedule">
        <legend>Periode formulir</legend>
        <p id={`${id}-schedule`} className="admission-editor-hint">Waktu menggunakan WIB. Kosongkan batas waktu yang tidak diperlukan.</p>
        <div className="admission-form-grid-fields">
          {scheduleFields.map(({ key, label, clear }) => (
            <div className="admission-date-field" key={key}>
              <label htmlFor={`${id}-${key}`}>{label}</label>
              <Input id={`${id}-${key}`} type="datetime-local" aria-describedby={`${id}-schedule`}
                value={toWibDateTimeLocal(draft[key])} onChange={(event) => changeSchedule(key, event.target.value)} />
              {draft[key] && <Button type="button" variant="ghost" size="sm" onClick={() => update({ [key]: null })}>{clear}</Button>}
            </div>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function AdmissionQuestionsFields({ draft, update, configurationReady }: {
  draft: FormDraft;
  update: UpdateDraft;
  configurationReady: boolean;
}) {
  const pendingFocus = useRef<string | null>(null);
  const questionInputs = useRef(new Map<string, HTMLInputElement>());
  const [removeKey, setRemoveKey] = useState<string | null>(null);
  const [preset, setPreset] = useState<keyof typeof questionPresets>("blank");
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    const field = questionInputs.current.get(pendingFocus.current);
    field?.focus();
    pendingFocus.current = null;
  }, [draft.fields.length]);
  function addQuestion() {
    const field_key = `q_${crypto.randomUUID().replaceAll("-", "")}`;
    pendingFocus.current = field_key;
    const { label, field_type, is_required, help_text } = questionPresets[preset];
    update({ fields: [...draft.fields, { field_key, label, field_type, is_required, help_text, options_json: null, order_no: draft.fields.length }] });
  }
  function changeQuestion(index: number, patch: Partial<AdmissionField>) {
    update({ fields: draft.fields.map((field, position) => position === index ? { ...field, ...patch } : field) });
  }
  function moveQuestion(index: number, offset: number) {
    const fields = [...draft.fields];
    const [current] = fields.splice(index, 1);
    fields.splice(index + offset, 0, current);
    setRemoveKey(null);
    update({ fields });
  }

  return (
    <div className="admission-editor-stack">
      <p className="admission-editor-hint">Formulir sudah memuat nama, email, WhatsApp, jenis kelamin, tanggal lahir, dan kota. Gunakan bagian ini untuk pertanyaan khusus program.</p>
      <div className="admission-question-add">
        <label className="admission-long-field">
          Templat pertanyaan
          <select className="field-control" value={preset} onChange={(event) => setPreset(event.target.value as keyof typeof questionPresets)}>
            {Object.entries(questionPresets).filter(([, template]) => configurationReady || !requiresConfiguredForm(template.field_type))
              .map(([key, template]) => <option value={key} key={key}>{template.name}</option>)}
          </select>
        </label>
        <Button type="button" onClick={addQuestion} disabled={draft.fields.length >= 100}><Plus size={16} />Tambah pertanyaan</Button>
      </div>
      {draft.fields.length > 0 && <p className="admission-editor-hint" role="status">{draft.fields.length} pertanyaan tambahan</p>}
      {draft.fields.map((field, index) => (
        <section className="admission-question-card" key={field.field_key}>
          <header>
            <h4>Pertanyaan {index + 1}</h4>
            <div className="program-workspace-actions">
              <Button type="button" size="icon" variant="ghost" disabled={index === 0} aria-label={`Naikkan pertanyaan ${index + 1}`} onClick={() => moveQuestion(index, -1)}><ArrowUp size={16} /></Button>
              <Button type="button" size="icon" variant="ghost" disabled={index === draft.fields.length - 1} aria-label={`Turunkan pertanyaan ${index + 1}`} onClick={() => moveQuestion(index, 1)}><ArrowDown size={16} /></Button>
              <Button type="button" size="icon" variant="ghost" className="program-destructive-action" aria-label={`Hapus pertanyaan ${index + 1}`} onClick={() => setRemoveKey(field.field_key)}><Trash2 size={16} /></Button>
            </div>
          </header>
          {removeKey === field.field_key && (
            <div className="admission-remove-confirm">
              <p>Hapus pertanyaan ini dari formulir? Jawaban yang sudah masuk tetap tersimpan.</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setRemoveKey(null)}>Batal</Button>
              <Button type="button" size="sm" onClick={() => {
                update({ fields: draft.fields.filter((item) => item.field_key !== field.field_key) });
                setRemoveKey(null);
              }}>Hapus dari draf</Button>
            </div>
          )}
          <div className="admission-form-grid-fields">
            <label>
              Teks pertanyaan
              <Input ref={(element) => {
                if (element) questionInputs.current.set(field.field_key, element);
                else questionInputs.current.delete(field.field_key);
              }} value={field.label} required
                onChange={(event) => changeQuestion(index, { label: event.target.value })}
                placeholder="Contoh: Apa tujuan Anda mengikuti program ini?" />
            </label>
            <label>
              Jenis jawaban
              <select className="field-control" value={field.field_type} onChange={(event) => {
                const field_type = event.target.value as AdmissionField["field_type"];
                changeQuestion(index, { field_type, options_json: field_type === "select" ? ["", ""] : null });
              }}>
                {(Object.keys(admissionFieldLabels) as AdmissionField["field_type"][])
                  .filter((value) => configurationReady || value === field.field_type || !requiresConfiguredForm(value))
                  .map((value) => <option value={value} key={value}>{admissionFieldLabels[value]}</option>)}
              </select>
            </label>
            {field.field_type === "select" && (
              <label className="admission-field-wide">
                Pilihan jawaban, satu per baris
                <textarea className="field-control min-h-24" value={(field.options_json ?? []).join("\n")}
                  onChange={(event) => changeQuestion(index, { options_json: event.target.value.split("\n") })} />
              </label>
            )}
            {configurationReady && <label className="admission-field-wide">
              Petunjuk jawaban (opsional)
              <Input maxLength={500} value={field.help_text ?? ""}
                onChange={(event) => changeQuestion(index, { help_text: event.target.value })} />
            </label>}
            <label className="admission-checkbox">
              <input type="checkbox" checked={field.is_required} onChange={(event) => changeQuestion(index, { is_required: event.target.checked })} />
              {field.field_type === "checkbox" ? "Wajib dicentang" : "Wajib dijawab"}
            </label>
          </div>
        </section>
      ))}
      {configurationReady && <fieldset className="admission-editor-fieldset admission-commitment-editor">
        <legend>Komitmen program</legend>
        <label className="admission-form-toggle">
          <input type="checkbox" checked={draft.commitment_required} onChange={(event) => update({ commitment_required: event.target.checked })} />
          <span>
            <strong>Wajib menyetujui komitmen saat mendaftar</strong>
            <small>Formulir akan menampilkan tautan ke halaman komitmen dan kotak persetujuan.</small>
          </span>
        </label>
        {draft.commitment_required && (
          <div className="admission-editor-stack">
            <label className="admission-long-field">
              Judul halaman komitmen
              <Input value={draft.commitment.title} maxLength={180} required
                onChange={(event) => update({ commitment: { ...draft.commitment, title: event.target.value } })} />
            </label>
            <label className="admission-long-field">
              Isi komitmen program
              <textarea className="field-control min-h-40" value={draft.commitment.body} maxLength={12000} required
                onChange={(event) => update({ commitment: { ...draft.commitment, body: event.target.value } })}
                placeholder="Tuliskan jadwal, ketentuan kehadiran, dan tanggung jawab peserta." />
            </label>
          </div>
        )}
      </fieldset>}
    </div>
  );
}

export function AdmissionGroupsFields({ draft, update, usage, savedGroups, usageUnavailable, onRetry }: {
  draft: FormDraft;
  update: UpdateDraft;
  usage: ReadonlyMap<GroupBucket, ReadonlyMap<number, number>>;
  savedGroups: GroupSettings;
  usageUnavailable: boolean;
  onRetry: () => void;
}) {
  const groups = draft.group_settings;
  const setGroups = (patch: Partial<GroupSettings>) => update({ group_settings: { ...groups, ...patch } });

  return (
    <div className="admission-editor-stack">
      <p className="admission-editor-hint">
        {draft.direct ? "Undangan ini digunakan saat mode formulir aktif." : "Pendaftar dapat meminta tautan undangan setelah formulir berhasil dikirim."}
      </p>
      <div className="admission-form-grid-fields">
        <label>
          Platform grup
          <select className="field-control" value={groups.platform}
            onChange={(event) => setGroups({ platform: event.target.value as GroupSettings["platform"] })}>
            {Object.entries(admissionPlatformLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </label>
        {groups.platform !== "none" && (
          <label className="admission-checkbox admission-separate-group">
            <input type="checkbox" checked={groups.separated_gender} onChange={(event) => setGroups({ separated_gender: event.target.checked })} />
            Pisahkan grup ikhwan dan akhwat
          </label>
        )}
      </div>

      {usageUnavailable && groups.platform !== "none" && (
        <div className="program-notice flex flex-wrap items-center justify-between gap-3" role="status">
          <span>Jumlah pemakaian belum dapat dimuat. Tautan tersimpan dikunci sementara.</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>Muat ulang pemakaian</Button>
        </div>
      )}

      {groups.platform === "none" && <p className="admission-editor-empty">Undangan grup dimatikan. Tautan yang sudah disimpan dapat digunakan kembali saat platform dipilih.</p>}
      {groups.platform !== "none" && admissionGroupBuckets(groups).map((bucket) => {
        const counts = usage.get(bucket);
        const protectedThrough = usageUnavailable ? savedGroups[bucket].length - 1 : Math.max(-1, ...Array.from(counts?.keys() ?? []));
        const list = groups[bucket];
        return (
          <section className="admission-group-bucket" key={bucket}>
            <div className="admission-step-actions">
              <h4>{admissionGroupLabels[bucket]}</h4>
              <Button type="button" variant="outline" size="sm" disabled={list.length >= 100}
                onClick={() => setGroups({ [bucket]: [...list, { name: "", link: "", click_limit: 500 }] })}><Plus size={16} />Tambah tautan</Button>
            </div>
            {groups.separated_gender && bucket === "general_groups" &&
              <p className="admission-editor-hint">Grup umum digunakan jika pendaftar tidak punya grup khusus.</p>}
            {!list.length && <p className="admission-editor-empty">Belum ada tautan {admissionGroupLabels[bucket].toLowerCase()}.</p>}
            {list.map((group, index) => {
              const used = counts?.get(index) ?? 0;
              const locked = used > 0 || (usageUnavailable && index < savedGroups[bucket].length);
              const updateGroup = (patch: Partial<typeof group>) =>
                setGroups({ [bucket]: list.map((entry, position) => position === index ? { ...entry, ...patch } : entry) });
              return (
                <article className="admission-group-card" key={index}>
                  <header>
                    <h5>{group.name.trim() || `Tautan ${index + 1}`}</h5>
                    <span>{usageUnavailable ? "—" : used}{group.click_limit ? ` / ${group.click_limit}` : ""} pemakaian</span>
                    <Button type="button" variant="ghost" size="icon" className="program-destructive-action"
                      disabled={index <= protectedThrough} aria-label={`Hapus tautan ${admissionGroupLabels[bucket].toLowerCase()} ${index + 1}`}
                      onClick={() => setGroups({ [bucket]: list.filter((_, position) => position !== index) })}><Trash2 size={16} /></Button>
                  </header>
                  <div className="admission-form-grid-fields">
                    <label>
                      Nama grup
                      <Input value={group.name} onChange={(event) => updateGroup({ name: event.target.value })} placeholder="Contoh: Grup Angkatan 1" />
                    </label>
                    <label>
                      Batas pendaftar yang mendapat tautan
                      <Input type="number" min={0} max={999999999} value={group.click_limit ?? 500}
                        onChange={(event) => updateGroup({ click_limit: Number(event.target.value) })} />
                    </label>
                    <label className="admission-field-wide">
                      Tautan undangan
                      <Input type="url" value={group.link} disabled={locked}
                        onChange={(event) => updateGroup({ link: event.target.value })}
                        placeholder={groups.platform === "whatsapp" ? "https://chat.whatsapp.com/…" : "https://t.me/…"} />
                    </label>
                  </div>
                  <div className="admission-group-foot">
                    <p className="admission-editor-hint">{used
                      ? "Tautan sudah dipakai. Tambahkan tautan baru untuk peserta berikutnya."
                      : index <= protectedThrough ? "Posisi tautan ini dijaga agar urutan undangan yang sudah dibagikan tetap sama."
                        : "Isi 0 untuk tanpa batas. Saat penuh, sistem mencoba tautan berikutnya dalam daftar ini."}</p>
                    {validHttpLink(group.link.trim()) && <Button asChild size="sm" variant="outline">
                      <a href={group.link.trim()} target="_blank" rel="noreferrer"><ExternalLink size={15} />Uji tautan</a>
                    </Button>}
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

export function AdmissionDraftReview({ draft, goTo }: { draft: FormDraft; goTo: (step: AdmissionEditorStep) => void }) {
  const groups = draft.group_settings;
  return (
    <div className="admission-editor-stack">
      <section className="admission-review-card">
        <div className="admission-step-actions">
          <h4>{draft.title}</h4>
          <Button type="button" variant="outline" size="sm" onClick={() => goTo(0)}>Ubah pengaturan</Button>
        </div>
        {draft.description && <p className="admission-review-description">{draft.description}</p>}
        <dl>
          <div><dt>Cara daftar</dt><dd>{draft.direct ? "Daftar langsung" : "Formulir dan tinjauan"}</dd></div>
          {!draft.direct && <div><dt>Tahap seleksi</dt><dd>{draft.selection_required ? "Persetujuan seleksi wajib" : "Tinjauan pendaftaran"}</dd></div>}
          <div><dt>Status formulir</dt><dd>{draft.direct ? "Draf" : admissionWindowLabels[getRegistrationWindowState(draft)]}</dd></div>
          <div><dt>Dibuka pada</dt><dd>{draft.registration_open_at ? `${formatWibDateTime(draft.registration_open_at)} WIB` : "Tanpa batas awal"}</dd></div>
          <div><dt>Ditutup pada</dt><dd>{draft.registration_close_at ? `${formatWibDateTime(draft.registration_close_at)} WIB` : "Tanpa batas akhir"}</dd></div>
        </dl>
        {!draft.direct && draft.selection_required && draft.selection_instructions && (
          <p className="admission-review-description">{draft.selection_instructions}</p>
        )}
      </section>
      {!draft.direct && (
        <>
          <section className="admission-review-card">
            <div className="admission-step-actions">
              <h4>Yang dilihat calon peserta</h4>
              <Button type="button" size="sm" variant="outline" onClick={() => goTo(1)}>Ubah pertanyaan</Button>
            </div>
            <p className="admission-editor-hint">Data diri tampil pertama. Pertanyaan tambahan mengikuti urutan berikut.</p>
            {draft.fields.length > 0 ? <ol className="admission-preview-fields">
              {draft.fields.map((field) => <li key={field.field_key}>
                <strong>{field.label}</strong>
                <small>{admissionFieldLabels[field.field_type]} · {field.is_required ? "Wajib" : "Opsional"}</small>
                {field.help_text && <small>{field.help_text}</small>}
                {field.field_type === "select" && <ul>{field.options_json?.map((option, index) => <li key={index}>{option}</li>)}</ul>}
              </li>)}
            </ol> : <p className="admission-editor-hint">Formulir hanya meminta data diri.</p>}
          </section>
          {draft.commitment_required && (
            <details className="admission-review-card admission-commitment-preview">
              <summary><ClipboardCheck size={17} aria-hidden="true" /> {draft.commitment.title}</summary>
              <p className="admission-review-description">{draft.commitment.body}</p>
              <p className="admission-editor-hint">Pendaftar wajib mencentang persetujuan setelah membaca komitmen.</p>
            </details>
          )}
          <section className="admission-review-card">
            <div className="admission-step-actions">
              <h4>Setelah formulir berhasil dikirim</h4>
              <Button type="button" size="sm" variant="outline" onClick={() => goTo(2)}>Ubah undangan</Button>
            </div>
            {groups.platform === "none" ? <p className="admission-editor-hint">Layar konfirmasi tampil tanpa undangan grup.</p> : (
              <div className="admission-invite-preview">
                <strong>Bergabung dengan Grup {admissionPlatformLabels[groups.platform]}</strong>
                <p>Pendaftar dapat meminta salah satu tautan sesuai grup dan kapasitas yang tersedia.</p>
                <ul>
                  {admissionGroupBuckets(groups).filter((bucket) => groups[bucket].length > 0).map((bucket) =>
                    <li key={bucket}>{admissionGroupLabels[bucket]} · {groups[bucket].length} tautan</li>,
                  )}
                </ul>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
