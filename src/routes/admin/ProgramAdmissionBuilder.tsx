import { Link, useLocation, useSearchParams } from "react-router-dom";
import { AdmissionFormEditor } from "../../components/admission/AdmissionFormEditor";
import { AdmissionPretestEditor } from "../../components/admission/AdmissionPretestEditor";
import type { AdmissionEditorStep } from "../../lib/admissionWorkspace";
import type { MvpFeatureFlags } from "../../lib/organization";
import { programSectionPath } from "../../lib/programWorkspace";
export function ProgramAdmissionBuilder({
  programId,
  initialStep,
  onFlagsChanged,
  onSaved,
}: {
  programId: string;
  initialStep?: AdmissionEditorStep;
  onFlagsChanged?: (flags: Partial<MvpFeatureFlags>) => void;
  onSaved?: () => void;
}) {
  const location = useLocation();
  const [params] = useSearchParams();
  const pretest = params.get("bagian") === "pre-test";
  const base = location.pathname.startsWith("/system/") ? "/system" : "/admin";
  const formParams = new URLSearchParams(params);
  formParams.delete("bagian");
  const pretestParams = new URLSearchParams(formParams);
  pretestParams.delete("langkah");
  pretestParams.set("bagian", "pre-test");
  return (
    <div className="pretest-settings-layout">
      <nav className="program-secondary-nav pretest-admin-nav" aria-label="Pengaturan pendaftaran program">
        <Link to={{ pathname: location.pathname, search: formParams.toString() }} aria-current={!pretest ? "page" : undefined}>Formulir &amp; undangan</Link>
        <Link to={{ pathname: location.pathname, search: pretestParams.toString() }} aria-current={pretest ? "page" : undefined}>Pre-test</Link>
      </nav>
      {pretest ? <AdmissionPretestEditor key={programId} programId={programId} bankPath={programSectionPath(base, programId, "bank-soal")} /> : <AdmissionFormEditor
        key={`${programId}/${initialStep ?? ""}`}
        programId={programId}
        initialStep={initialStep}
        onFlagsChanged={onFlagsChanged}
        onSaved={onSaved}
      />}
    </div>
  );
}
