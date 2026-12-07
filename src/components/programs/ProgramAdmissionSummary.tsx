import { useEffect, useState } from "react";
import { ArrowRight, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { admissionCommitmentPath } from "../../lib/admission";
import { loadProgramAdmissionForms } from "../../lib/admissionData";
import { admissionWindowLabels, programAdmissionPublication, type AdmissionForm } from "../../lib/admissionWorkspace";
import { formatWibDateTime } from "../../lib/dateRange";
import type { Program } from "../../lib/organization";
import { Button } from "../ui/button";

export function ProgramAdmissionSummary({ program, settingsPath, invitePath, reviewPath }: {
  program: Program;
  settingsPath: string;
  invitePath: string;
  reviewPath: string;
}) {
  const [forms, setForms] = useState<AdmissionForm[] | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const needsForms = program.status === "active" && !program.feature_flags?.use_direct_enrollment;
  useEffect(() => {
    if (!needsForms) return;
    const controller = new AbortController();
    setError(false);
    setForms(null);
    void loadProgramAdmissionForms(program.id, controller.signal).then(
      ({ programForms, globalForms }) => { if (!controller.signal.aborted) setForms([...programForms, ...globalForms]); },
      () => { if (!controller.signal.aborted) setError(true); },
    );
    return () => controller.abort();
  }, [program.id, needsForms, reload]);

  const publication = !needsForms || forms ? programAdmissionPublication(program, forms ?? []) : null;
  const pretestPath = `${settingsPath}${settingsPath.includes("?") ? "&" : "?"}bagian=pre-test`;
  return (
    <section className="program-panel program-overview-card">
      <header>
        <h2>Pendaftaran publik</h2>
        {publication && <span className={`admission-badge admission-tone-${["open", "direct"].includes(publication.state) ? "emerald" : "slate"}`}>
          {admissionWindowLabels[publication.state]}
        </span>}
      </header>
      {error && !publication ? <div className="program-overview-inline" role="status">
        <p>Status publik belum dapat dimuat.</p>
        <Button size="sm" variant="outline" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
      </div> : !publication ? <p className="program-overview-copy" role="status">Memuat status publik…</p> : (
        <div className="program-overview-detail">
          {publication.form ? <>
            <p className="program-overview-copy">{publication.form.program_id ? publication.form.title : `Formulir umum · ${publication.form.title}`}</p>
            {publication.form.selection_required && <p className="program-overview-copy">Persetujuan seleksi wajib sebelum penerimaan.</p>}
            {(publication.form.registration_open_at || publication.form.registration_close_at) && <dl className="program-profile-facts">
              <div><dt>Dibuka</dt><dd>{publication.form.registration_open_at ? `${formatWibDateTime(publication.form.registration_open_at)} WIB` : "Tanpa batas awal"}</dd></div>
              <div><dt>Ditutup</dt><dd>{publication.form.registration_close_at ? `${formatWibDateTime(publication.form.registration_close_at)} WIB` : "Tanpa batas akhir"}</dd></div>
            </dl>}
          </> : <p className="program-overview-copy">{publication.state === "direct"
            ? "Peserta mendaftar melalui katalog program."
            : publication.state === "inactive" ? "Program perlu aktif sebelum pendaftaran dibuka."
              : "Siapkan formulir atau pilih daftar langsung untuk membuka pendaftaran."}</p>}
          {publication.path && <a className="program-overview-text-link" href={publication.path} target="_blank" rel="noreferrer">
            {publication.form ? "Buka formulir publik" : "Buka katalog"} <ExternalLink size={15} aria-hidden="true" />
          </a>}
          {publication.path && publication.form?.commitment && (
            <a className="program-overview-text-link" href={admissionCommitmentPath(publication.path, publication.form)}
              target="_blank" rel="noopener noreferrer">
              Buka komitmen program <ExternalLink size={15} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
      <footer className="program-workspace-actions">
        <Button variant="outline" size="sm" asChild><Link to={settingsPath}>Atur pendaftaran <ArrowRight size={15} /></Link></Button>
        <Button variant="ghost" size="sm" asChild><Link to={pretestPath}>Atur pre-test</Link></Button>
        <Button variant="ghost" size="sm" asChild><Link to={reviewPath}>Tinjau pendaftar</Link></Button>
        {publication?.state !== "direct" && <Button variant="ghost" size="sm" asChild><Link to={invitePath}>Undangan grup</Link></Button>}
      </footer>
    </section>
  );
}
