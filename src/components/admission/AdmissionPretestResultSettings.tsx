import { useEffect, useId, useState, type FormEvent } from "react";
import type { PretestResultMode } from "../../lib/admissionPretest";
import { pretestBackendMissing } from "../../lib/admissionPretestData";
import { admissionMutationError } from "../../lib/admissionWorkspace";
import { supabase } from "../../lib/supabase";
import { Button } from "../ui/button";

const options: { value: PretestResultMode; label: string; description: string }[] = [
  { value: "score", label: "Nilai saja", description: "Peserta melihat nilai akhir dan nilai minimum untuk seleksi." },
  { value: "report", label: "Nilai dan umpan balik per topik", description: "Peserta melihat nilai akhir, jumlah jawaban benar, poin per topik, dan saran belajar." },
  { value: "hidden", label: "Hanya panitia", description: "Peserta mendapat konfirmasi bahwa jawaban sudah diterima." },
];

type ResultSettings = { mode: PretestResultMode; updated_at: string | null };

export function AdmissionPretestResultSettings({ programId }: { programId: string }) {
  const id = useId();
  const [settings, setSettings] = useState<ResultSettings | null>(null);
  const [mode, setMode] = useState<PretestResultMode>("score");
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("admin_pretest_result_settings", { p_program_id: programId })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error || !data) throw error ?? new Error("Pengaturan hasil belum tersedia.");
        const current = data as ResultSettings;
        setSettings(current);
        setMode(current.mode);
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoadError(pretestBackendMissing(error as { code?: string })
          ? "Pengaturan hasil tersedia setelah layanan pendaftaran diperbarui."
          : "Pengaturan hasil belum dapat dimuat.");
      }
    })();
    return () => controller.abort();
  }, [programId, reload]);

  function reloadSettings() {
    setSettings(null);
    setLoadError("");
    setSaveError("");
    setSaved(false);
    setReload((value) => value + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || saving || mode === settings.mode) return;
    setSaving(true);
    setSaveError("");
    setSaved(false);
    try {
      const { data, error } = await supabase.rpc("admin_pretest_result_settings", {
        p_program_id: programId, p_mode: mode, p_expected_at: settings.updated_at,
      });
      if (error || !data) throw error ?? new Error("Pengaturan hasil belum tersimpan. Coba lagi.");
      const current = data as ResultSettings;
      setSettings(current);
      setMode(current.mode);
      setSaved(true);
    } catch (error) {
      setSaveError(admissionMutationError(error));
    } finally {
      setSaving(false);
    }
  }

  const heading = `${id}-heading`;
  const help = `${id}-help`;
  return (
    <section className="pretest-result-settings" aria-labelledby={heading}>
      <div>
        <h4 id={heading}>Tampilan hasil untuk peserta</h4>
        <p id={help}>Pilihan ini berlaku saat peserta membuka hasil, termasuk jawaban yang sudah dikirim.</p>
      </div>
      {loadError ? (
        <div className="pretest-actions" role="alert">
          <p>{loadError}</p>
          <Button type="button" variant="outline" onClick={reloadSettings}>Muat ulang</Button>
        </div>
      ) : !settings ? <p role="status">Memuat pengaturan hasil…</p> : (
        <form className="pretest-result-settings-form" onSubmit={(event) => void save(event)}>
          <fieldset className="pretest-result-modes" aria-labelledby={heading} aria-describedby={help} disabled={saving}>
            {options.map(({ value, label, description }) => (
              <label key={value}>
                <input type="radio" name={id} value={value} checked={mode === value} onChange={() => {
                  setMode(value);
                  setSaved(false);
                }} />
                <span><strong>{label}</strong><small>{description}</small></span>
              </label>
            ))}
          </fieldset>
          <div className="pretest-actions">
            <Button type="submit" variant="outline" disabled={saving || mode === settings.mode}>
              {saving ? "Menyimpan…" : "Simpan tampilan hasil"}
            </Button>
            {saved && <p role="status">Pengaturan hasil tersimpan.</p>}
          </div>
          {saveError && <div className="program-error pretest-actions" role="alert">
            <p>{saveError}</p>
            {saveError.includes("sudah berubah") && <Button type="button" variant="outline" onClick={reloadSettings}>Muat ulang</Button>}
          </div>}
        </form>
      )}
    </section>
  );
}
