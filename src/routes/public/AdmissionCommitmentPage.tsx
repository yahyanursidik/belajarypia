import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ClipboardCheck } from "lucide-react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { Button } from "../../components/ui/button";
import { loadPublicProgramAdmission } from "../../lib/admissionData";

type PublicAdmission = Awaited<ReturnType<typeof loadPublicProgramAdmission>>;

export function AdmissionCommitmentPage() {
  const { programId } = useParams();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const returnPath = pathname.replace(/\/komitmen\/?$/, "");
  const [admission, setAdmission] = useState<PublicAdmission | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setError(false);
    void loadPublicProgramAdmission(programId, request.signal).then(
      (data) => {
        if (request.signal.aborted) return;
        setAdmission(data);
        setLoading(false);
      },
      () => {
        if (request.signal.aborted) return;
        setError(true);
        setLoading(false);
      },
    );
    return () => request.abort();
  }, [programId, reload]);

  useEffect(() => {
    if (!loading) heading.current?.focus();
  }, [loading]);

  const form = admission?.form;
  const commitment = form?.commitment;
  const outdated = (params.has("form") && params.get("form") !== form?.id)
    || (params.has("v") && params.get("v") !== form?.updated_at);

  return (
    <div className="admission-commitment-page">
      <Button asChild variant="ghost" className="min-h-11">
        <Link to={returnPath} replace><ArrowLeft size={17} /> Kembali ke formulir</Link>
      </Button>
      {loading ? <p className="program-loading" role="status">Memuat komitmen program…</p> : (
        <article className="admission-commitment-document">
          <header>
            <span className="admission-document-icon"><ClipboardCheck size={23} aria-hidden="true" /></span>
            <div>
              {admission?.program && <p>{admission.program.name}</p>}
              <h1 ref={heading} tabIndex={-1}>{commitment && !error && !outdated ? commitment.title : "Komitmen program"}</h1>
            </div>
          </header>
          {error ? (
            <div className="admission-commitment-body">
              <p role="alert">Komitmen program belum dapat dimuat.</p>
              <Button variant="outline" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
            </div>
          ) : !commitment || outdated ? (
            <div className="admission-commitment-body">
              <p>{outdated ? "Formulir telah diperbarui. Buka formulir untuk membaca komitmen terbaru." : "Program ini belum memiliki halaman komitmen yang tersedia."}</p>
              <Button asChild><Link to={returnPath} replace>Buka formulir</Link></Button>
            </div>
          ) : (
            <div className="admission-commitment-body">
              <p className="admission-commitment-copy">{commitment.body}</p>
              <p className="admission-editor-hint">Setelah membaca, kembali ke formulir untuk memberikan persetujuan.</p>
            </div>
          )}
        </article>
      )}
    </div>
  );
}
