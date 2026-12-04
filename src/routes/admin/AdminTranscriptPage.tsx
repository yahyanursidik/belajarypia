import { useParams, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { TranscriptView } from "../../components/TranscriptView";
import { programRosterReturnPath } from "../../lib/programWorkspace";

export function AdminTranscriptPage() {
  const { enrollmentId, participantId } = useParams();
  const navigate = useNavigate(); const location=useLocation(); const [params]=useSearchParams();
  const basePath=location.pathname.startsWith("/system")?"/system":"/admin";
  const requested=params.get("directory")??"";
  const directory = programRosterReturnPath(basePath, requested) ??
    (requested === `${basePath}/peserta` || requested.startsWith(`${basePath}/peserta?`) ? requested : `${basePath}/peserta`);
  const returnTo = programRosterReturnPath(basePath, params.get("returnTo"));

  if (!enrollmentId) {
    return <div className="p-12 text-center text-red-500">ID Enrollment tidak ditemukan</div>;
  }

  return (
    <div className="animate-in fade-in duration-300">
      <TranscriptView enrollmentId={enrollmentId} onBack={() => navigate(returnTo ?? (
        participantId ? `${basePath}/peserta/${participantId}?${new URLSearchParams({ tab: "academic", returnTo: directory })}` : directory
      ))} />
    </div>
  );
}
