import { AdmissionFormEditor } from "../../components/admission/AdmissionFormEditor";
import type { AdmissionEditorStep } from "../../lib/admissionWorkspace";
import type { MvpFeatureFlags } from "../../lib/organization";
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
  return (
    <AdmissionFormEditor
      key={`${programId}/${initialStep ?? ""}`}
      programId={programId}
      initialStep={initialStep}
      onFlagsChanged={onFlagsChanged}
      onSaved={onSaved}
    />
  );
}
