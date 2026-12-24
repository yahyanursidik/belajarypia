import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import Papa from "papaparse";
import {
  ArrowLeft, ArrowRight, BookOpen, CalendarClock, ClipboardList, Clock3, Download,
  ExternalLink, FileCog, FileSpreadsheet, LayoutDashboard, RefreshCw, Search, SlidersHorizontal, UserCheck, Users, X,
} from "lucide-react";
import { AdmissionReviewDialog } from "../../components/admission/AdmissionReviewDialog";
import { PageHeader } from "../../components/admin/PageHeader";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { applicantStatusLabels, normalizeGroupSettings } from "../../lib/admission";
import { loadAdmissionWorkspace } from "../../lib/admissionData";
import { pretestScore, pretestStatusFilters, pretestStatusLabels } from "../../lib/admissionPretest";
import {
  admissionCsvRows, admissionDateRange, admissionFollowUp, admissionGroupBuckets, admissionPage, admissionSelectionFilters, admissionStatusTone, admissionWindowLabels,
  applicationSelectionStage, applicationStatus, filterApplications, latestProgramForms, programAdmissionPublication,
  summarizeApplications, type ApplicationRow,
} from "../../lib/admissionWorkspace";
import { formatWibDateTime, wibDateKey } from "../../lib/dateRange";
import { programAdmissionReturnPath, programSectionPath } from "../../lib/programWorkspace";
import { ProgramAdmissionBuilder } from "./ProgramAdmissionBuilder";

const sections = [
  { key: "overview", label: "Ringkasan", icon: LayoutDashboard },
  { key: "review", label: "Antrean pendaftar", icon: ClipboardList },
  { key: "settings", label: "Formulir & undangan", icon: FileCog },
] as const;
const clearReviewFilters = { status: null, q: null, from: null, to: null, order: null, page: null };
const formPageSize = 12;
const formTones = {
  open: "emerald", direct: "emerald", upcoming: "blue", closed: "slate",
  archived: "slate", inactive: "slate", draft: "amber", unconfigured: "amber",
};

function AdmissionPagination({ page, pages, onChange }: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <nav className="admission-pagination" aria-label="Halaman hasil">
      <Button variant="outline" size="sm" disabled={page === 1} onClick={() => onChange(page - 1)}>
        Sebelumnya
      </Button>
      <span>Halaman {page} dari {pages}</span>
      <Button variant="outline" size="sm" disabled={page === pages} onClick={() => onChange(page + 1)}>
        Berikutnya
      </Button>
    </nav>
  );
}

function AdmissionTable({ rows, detailPath, fromQueue = false }: {
  rows: ApplicationRow[];
  detailPath: (id: string) => string;
  fromQueue?: boolean;
}) {
  return (
    <div className="admission-table-wrap">
      <table className="admission-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">Pendaftar</th>
            <th role="columnheader" scope="col">Program</th>
            <th role="columnheader" scope="col">Status</th>
            <th role="columnheader" scope="col">Masuk (WIB)</th>
            <th role="columnheader" scope="col"><span className="sr-only">Aksi</span></th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => {
            const status = applicationStatus(row);
            const selection = applicationSelectionStage(row);
            const pretest = row.admission_pretest_assignments;
            const programName = row.programs?.name ?? "Program tidak tersedia";
            const action = status === "accepted" || status === "accepted_next" || status === "rejected" ? "Lihat hasil" : "Tinjau";
            return (
              <tr key={row.id} role="row">
                <td role="cell" className="admission-table-person">
                  <strong>{row.applicants.full_name}</strong>
                  <small>{row.applicants.email}</small>
                </td>
                <td role="cell" className="admission-table-program">
                  <span>{programName}</span>
                  {row.programs?.code && <small>{row.programs.code}</small>}
                </td>
                <td role="cell" className="admission-table-status">
                  <span className={`admission-badge admission-tone-${admissionStatusTone[status]}`}>
                    {applicantStatusLabels[status]}
                  </span>
                  {selection && <small>{selection === "approved" ? "Lolos seleksi" : "Menunggu seleksi"}</small>}
                  {status === "rejected" && pretest && <small>{admissionFollowUp(row)}</small>}
                  {pretest && <small>Pre-test · {pretestStatusLabels[pretest.status]}{pretest.score === null ? "" : ` · ${pretestScore(pretest.score)}`}</small>}
                </td>
                <td role="cell" className="admission-table-date">
                  <time dateTime={row.created_at}>{formatWibDateTime(row.created_at)}</time>
                </td>
                <td role="cell" className="admission-table-action">
                  <Button variant="outline" size="sm" asChild>
                    <Link to={detailPath(row.id)} state={{ fromAdmissionQueue: fromQueue }}
                      aria-label={`${action} ${row.applicants.full_name} untuk ${programName}`}>
                      {action}
                      <ArrowRight size={14} />
                    </Link>
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AdminApplicantListPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const base = location.pathname.startsWith("/system") ? "/system" : "/admin";
  const path = `${base}/pendaftaran`;
  const [data, setData] = useState<Awaited<ReturnType<typeof loadAdmissionWorkspace>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(() =>
    params.has("from") || params.has("to") || params.has("order"));
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    setError(false);
    try {
      const next = await loadAdmissionWorkspace(request.signal);
      if (!request.signal.aborted) setData(next);
    } catch {
      if (!request.signal.aborted) setError(true);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  const tab = sections.find(({ key }) => key === params.get("tab"))?.key ?? "review";
  const program = params.get("program") || "all";
  const rawStatus = params.get("status") || "all";
  const status = rawStatus === "pending" || Object.hasOwn(applicantStatusLabels, rawStatus)
    || Object.hasOwn(admissionSelectionFilters, rawStatus)
    || Object.hasOwn(pretestStatusFilters, rawStatus)
    ? rawStatus : "all";
  const query = params.get("q") ?? "";
  const startDate = params.get("from") ?? "";
  const endDate = params.get("to") ?? "";
  const dates = useMemo(() => admissionDateRange(startDate, endDate), [startDate, endDate]);
  const oldest = params.get("order") === "oldest";
  const size = [10, 25, 50].includes(Number(params.get("size"))) ? Number(params.get("size")) : 10;
  const filteredReview = !!(query || status !== "all" || startDate || endDate || oldest);
  const formQuery = params.get("formQ") ?? "";
  const rawFormState = params.get("form") ?? "all";
  const formState = Object.hasOwn(admissionWindowLabels, rawFormState) ? rawFormState : "all";
  const choiceId = tab === "review" ? params.get("choice") : null;

  function nextParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return next;
  }
  function href(changes: Record<string, string | null>) {
    const next = nextParams(changes);
    return next.size ? `${path}?${next}` : path;
  }
  function update(changes: Record<string, string | null>, replace = true) {
    setParams(nextParams(changes), { replace });
  }
  function filterQueue(changes: Record<string, string | null>) {
    update({ page: null, choice: null, ...changes });
  }

  const scoped = useMemo(() => (
    data?.applications.filter((row) => program === "all" || row.program_id === program) ?? []
  ), [data?.applications, program]);
  const stats = useMemo(() => summarizeApplications(scoped), [scoped]);
  const ordered = useMemo(() => oldest ? [...scoped].reverse() : scoped, [scoped, oldest]);
  const filtered = useMemo(() =>
    filterApplications(ordered, "all", status, query, dates), [ordered, status, query, dates]);
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const page = Math.min(admissionPage(params.get("page")), pages);
  const visible = filtered.slice((page - 1) * size, page * size);
  const choice = choiceId ? scoped.find((row) => row.id === choiceId) : undefined;
  const selectedProgram = data?.programs.find((row) => row.id === program);
  const invalidProgram = !!(data && program !== "all" && !selectedProgram);
  const forms = useMemo(() => {
    const latest = latestProgramForms(data?.forms ?? []);
    const now = new Date();
    return (data?.programs ?? []).map((row) => ({
      program: row,
      latest: latest.get(row.id),
      ...programAdmissionPublication(row, data?.forms ?? [], now),
    }));
  }, [data?.forms, data?.programs]);
  const scopedForms = program === "all" ? forms : forms.filter((item) => item.program.id === program);
  const visibleForms = scopedForms.filter(({ program: row, state }) =>
    (formState === "all" || formState === state) &&
    `${row.name} ${row.code}`.toLocaleLowerCase("id-ID").includes(formQuery.trim().toLocaleLowerCase("id-ID")),
  );
  const formPages = Math.max(1, Math.ceil(visibleForms.length / formPageSize));
  const formPage = Math.min(admissionPage(params.get("formPage")), formPages);
  const formSlice = visibleForms.slice((formPage - 1) * formPageSize, formPage * formPageSize);
  const openForms = scopedForms.filter(({ state }) => state === "open").length;
  const requestedReturn = params.get("returnTo");
  const programReturn = selectedProgram ? programAdmissionReturnPath(base, selectedProgram.id, requestedReturn) : null;
  const returnedFromProgram = !!requestedReturn && requestedReturn === programReturn;
  const reviewHref = (nextStatus: string | null) =>
    href({ ...clearReviewFilters, tab: "review", status: nextStatus, choice: null });

  let nextChoice: ApplicationRow | undefined;
  if (choice) {
    const inQueue = new Set(filtered);
    nextChoice = ordered.slice(ordered.indexOf(choice) + 1).find((row) => inQueue.has(row));
  }

  function download(blob: Blob, format: "csv" | "xlsx") {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `pendaftaran-${wibDateKey(new Date().toISOString())}.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCsv() {
    const csv = Papa.unparse(admissionCsvRows(filtered), { escapeFormulae: true });
    download(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }), "csv");
  }

  async function exportExcel() {
    if (exporting || loading || error || !filtered.length) return;
    setExportError("");
    setExporting(true);
    try {
      const { admissionWorkbook, admissionExcelType } = await import("../../lib/admissionExcel");
      const bytes = admissionWorkbook(filtered);
      download(new Blob([bytes.slice()], { type: admissionExcelType }), "xlsx");
    } catch (problem) {
      setExportError(problem instanceof RangeError ? problem.message : "Berkas Excel belum dapat dibuat. Silakan coba lagi.");
    } finally {
      setExporting(false);
    }
  }

  function formCard({ program: row, state, form, latest, path: publicPath }: (typeof forms)[number]) {
    const groups = normalizeGroupSettings(form?.group_settings);
    const groupCount = admissionGroupBuckets(groups).flatMap((bucket) => groups[bucket])
      .filter((group) => group.link.trim()).length;
    return (
      <article className={`admission-form-card admission-form-card--${state}`} key={row.id}>
        <div className="admission-card-meta">
          <span className="admission-eyebrow">{row.code}</span>
          <span className={`admission-badge admission-tone-${formTones[state]}`}>{admissionWindowLabels[state]}</span>
        </div>
        <h3>{row.name}</h3>
        <p>{state === "direct" ? "Pendaftaran langsung melalui katalog" : form?.title ?? latest?.title ?? "Siapkan formulir program"}</p>
        {form && (
          <dl className="admission-form-facts">
            {form.selection_required && <div><dt>Penerimaan</dt><dd>Persetujuan seleksi wajib</dd></div>}
            {form.commitment && <div><dt>Komitmen</dt><dd>Persetujuan saat mengisi formulir</dd></div>}
            <div>
              <dt>Periode (WIB)</dt>
              <dd>{form.registration_open_at ? formatWibDateTime(form.registration_open_at) : "Tanpa batas awal"}
                {" – "}{form.registration_close_at ? formatWibDateTime(form.registration_close_at) : "Tanpa batas akhir"}</dd>
            </div>
            <div>
              <dt>Undangan</dt>
              <dd>{groups.platform !== "none" && groupCount
                ? `${groups.platform === "whatsapp" ? "WhatsApp" : "Telegram"} · ${groupCount} tautan`
                : "Tanpa grup"}
                {form.program_id === null ? " · Formulir bersama" : ""}</dd>
            </div>
          </dl>
        )}
        <footer>
          <Button asChild size="sm">
            <Link to={href({ tab: "settings", program: row.id, choice: null, page: null, returnTo: null })}>
              {latest || state === "direct" ? "Atur formulir" : "Siapkan formulir"}<ArrowRight size={14} />
            </Link>
          </Button>
          {publicPath && (
            <Button asChild size="sm" variant="outline">
              <a href={publicPath} target="_blank" rel="noopener noreferrer" aria-label={`Lihat halaman publik ${row.name} (tab baru)`}>
                Lihat publik <ExternalLink size={13} />
              </a>
            </Button>
          )}
        </footer>
      </article>
    );
  }

  const metrics = [
    { label: "Pilihan program", value: stats.total, icon: Users, tone: "blue", to: reviewHref(null) },
    { label: "Dalam proses", value: stats.pending, icon: Clock3, tone: "amber", to: reviewHref("pending") },
    { label: "Diterima", value: stats.accepted, icon: UserCheck, tone: "emerald", to: reviewHref("accepted") },
    { label: "Formulir dibuka", value: openForms, icon: CalendarClock, tone: "violet",
      to: selectedProgram
        ? href({ tab: "settings" })
        : href({ tab: "settings", form: "open", formQ: null, formPage: null }) },
  ];

  return (
    <div className="page-stack admission-workspace">
      <div className="admission-workspace-header">
        <PageHeader title="Pendaftaran" actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading} aria-label="Muat ulang" title="Muat ulang">
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
              <span className="admission-desktop-action-label">{loading && data ? "Memuat ulang…" : "Muat ulang"}</span>
            </Button>
            <Button variant="outline" asChild>
              <Link to={selectedProgram ? programSectionPath(base, selectedProgram.id, "detail-program") : `${base}/program`}
                aria-label={selectedProgram ? "Detail program" : "Daftar program"} title={selectedProgram ? "Detail program" : "Daftar program"}>
                <BookOpen size={16} />
                <span className="admission-desktop-action-label">{selectedProgram ? "Detail program" : "Daftar program"}</span>
              </Link>
            </Button>
          </>
        } />
        <nav className="admission-section-nav" aria-label="Navigasi pendaftaran">
          {sections.map(({ key, label, icon: Icon }) => (
            <Link key={key} to={href({ tab: key, choice: null })}
              aria-current={tab === key ? "page" : undefined}>
              <Icon size={18} aria-hidden="true" />{label}
            </Link>
          ))}
        </nav>
      </div>

      {data && (
        <div className="admission-scope">
          <label>
            Program
            <select className="field-control" value={program} onChange={(event) => update({
              program: event.target.value === "all" ? null : event.target.value,
              page: null, formPage: null, choice: null, returnTo: null,
            }, false)}>
              <option value="all">Semua program</option>
              {invalidProgram && <option value={program}>Program tidak tersedia</option>}
              {data.programs.map((row) => <option key={row.id} value={row.id}>{row.name} · {row.code}</option>)}
            </select>
          </label>
          {returnedFromProgram && (
            <Button asChild variant="ghost">
              <Link to={programReturn}><ArrowLeft size={15} />Kembali ke pengaturan program</Link>
            </Button>
          )}
        </div>
      )}
      {notice && (
        <div className="admission-notice" role="status">
          {notice}
          <Button variant="ghost" size="icon" aria-label="Tutup pemberitahuan" onClick={() => setNotice("")}>
            <X size={16} />
          </Button>
        </div>
      )}
      {error && (
        <div className="admission-workspace-alert" role="alert">
          <p>{data
            ? "Pembaruan gagal. Data yang ditampilkan berasal dari pemuatan terakhir."
            : "Pendaftaran belum dapat dimuat."}</p>
          <Button variant="outline" onClick={() => void load()}>Coba lagi</Button>
        </div>
      )}
      {loading && !data && <p role="status" className="program-loading">Memuat pendaftaran…</p>}
      {invalidProgram && (
        <div className="admission-workspace-alert" role="status">
          <p>Program pada tautan ini tidak tersedia dalam cakupan Anda.</p>
          <Button asChild variant="outline">
            <Link to={href({ program: null, page: null, formPage: null, choice: null, returnTo: null })}>Lihat semua program</Link>
          </Button>
        </div>
      )}
      {data && !invalidProgram && tab === "overview" && (
        <>
          <div className="program-metrics admission-metrics">
            {metrics.map(({ label, value, icon: Icon, tone, to }) => (
              <Link key={label} to={to} className={`admin-stat admin-tone-${tone}`}>
                <span className="admin-stat__icon"><Icon size={19} aria-hidden="true" /></span>
                <span><span className="admin-stat__label">{label}</span><strong>{value}</strong></span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            ))}
          </div>
          <section className="program-panel admission-panel">
            <div className="program-section-heading">
              <h2>Tindak lanjut pendaftaran</h2>
              <p>{stats.people} data pendaftar · {stats.total} pilihan program</p>
            </div>
            <div className="admission-pipeline">
              {(["submitted", "under_review", "revision_requested", "rejected", "accepted_next"] as const).map((value) => (
                <Link key={value} to={reviewHref(value)}>
                  <span className={`admission-dot admission-tone-${admissionStatusTone[value]}`} aria-hidden="true" />
                  <span>{applicantStatusLabels[value]}</span>
                  <strong>{stats[value]}</strong><ArrowRight size={14} aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
          <section className="program-panel admission-panel">
            <div className="program-section-heading">
              <h2>Pendaftaran terbaru</h2>
              <Button asChild variant="outline"><Link to={reviewHref(null)}>Lihat antrean <ArrowRight size={14} /></Link></Button>
            </div>
            {scoped.length ? (
              <AdmissionTable rows={scoped.slice(0, 5)} detailPath={(id) => href({ ...clearReviewFilters, tab: "review", choice: id })} />
            ) : <p className="admission-empty">Belum ada pendaftaran pada cakupan ini.</p>}
          </section>
          <section className="admission-panel">
            <div className="program-section-heading">
              <h2>Formulir program</h2>
              <Button asChild variant="outline">
                <Link to={href({ tab: "settings", form: null, formQ: null, formPage: null })}>Kelola formulir <ArrowRight size={14} /></Link>
              </Button>
            </div>
            {scopedForms.length ? <div className="admission-form-grid">{scopedForms.slice(0, 3).map(formCard)}</div> : (
              <p className="admission-empty">Program belum tersedia.</p>
            )}
          </section>
        </>
      )}
      {data && !invalidProgram && tab === "review" && (
        <section className="program-panel admission-panel" aria-labelledby="admission-queue-title">
          <div className="program-section-heading admission-queue-heading">
            <div>
              <h2 id="admission-queue-title">Antrean pendaftar</h2>
              <p>Ekspor mencakup semua pendaftaran yang sesuai dengan filter di seluruh halaman.</p>
            </div>
            <div className="admission-exports">
              <Button variant="outline" disabled={loading || error || !filtered.length} onClick={exportCsv} aria-label="Ekspor CSV">
                <Download size={16} /> CSV
              </Button>
              <Button disabled={loading || error || !filtered.length || exporting} onClick={() => void exportExcel()}>
                <FileSpreadsheet size={16} /> {exporting ? "Menyiapkan…" : "Ekspor Excel"}
              </Button>
            </div>
          </div>
          {exportError && <p className="program-error" role="alert">{exportError}</p>}
          <div className="admission-queue-filters admission-review-filters">
            <label className="admission-query-field">
              Cari pendaftar
              <span className="admission-search">
                <Search size={16} aria-hidden="true" />
                <Input placeholder="Nama, email, atau WhatsApp" value={query}
                  onChange={(event) => filterQueue({ q: event.target.value })} />
              </span>
            </label>
            <label>
              Status
              <select className="field-control" value={status} onChange={(event) =>
                filterQueue({ status: event.target.value === "all" ? null : event.target.value })}>
                <option value="all">Semua status</option>
                <option value="pending">Dalam proses</option>
                {Object.entries(applicantStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                <optgroup label="Tahap seleksi">
                  {Object.entries(admissionSelectionFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  {Object.entries(pretestStatusFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </optgroup>
              </select>
            </label>
            <Button className="admission-filter-toggle" variant="outline" aria-expanded={showAdvancedFilters}
              aria-controls="admission-advanced-filters" onClick={() => setShowAdvancedFilters((open) => !open)}>
              <SlidersHorizontal size={15} />Tanggal & urutan
            </Button>
            <div id="admission-advanced-filters" className="admission-advanced-filters" data-expanded={showAdvancedFilters}>
              <label>
                Urutan
                <select className="field-control" value={oldest ? "oldest" : "newest"}
                  onChange={(event) => filterQueue({ order: event.target.value === "oldest" ? "oldest" : null })}>
                  <option value="newest">Terbaru masuk</option>
                  <option value="oldest">Terlama masuk</option>
                </select>
              </label>
              <label>
                Masuk mulai (WIB)
                <Input type="date" value={dates.from} aria-invalid={!!dates.error}
                  aria-describedby={dates.error ? "admission-date-error" : undefined}
                  onChange={(event) => filterQueue({ from: event.target.value })} />
              </label>
              <label>
                Sampai (WIB)
                <Input type="date" value={dates.to} min={dates.from || undefined} aria-invalid={!!dates.error}
                  aria-describedby={dates.error ? "admission-date-error" : undefined}
                  onChange={(event) => filterQueue({ to: event.target.value })} />
              </label>
            </div>
          </div>
          {dates.error && <p id="admission-date-error" className="program-error" role="alert">{dates.error}</p>}
          {status === "next_group" && <p className="program-notice">Daftar tindak lanjut ini mencakup peserta yang diterima untuk sesi berikutnya dan pendaftar dengan pre-test yang ditolak untuk sesi ini. Penempatan rombongan belajar dilakukan oleh panitia.</p>}
          <div className="admission-results admission-queue-results">
            <span role="status">
              {dates.error ? "Perbaiki rentang tanggal" : filtered.length
                ? `${(page - 1) * size + 1}–${Math.min(page * size, filtered.length)} dari ${filtered.length} pendaftaran`
                : "0 pendaftaran"}
            </span>
            <div>
              {filteredReview && <Button size="sm" variant="ghost" onClick={() => filterQueue(clearReviewFilters)}>Hapus filter</Button>}
              {filtered.length > 0 && (
                <label>
                  Baris
                  <select className="field-control" aria-label="Pendaftaran per halaman" value={size}
                    onChange={(event) => filterQueue({ size: event.target.value === "10" ? null : event.target.value })}>
                    {[10, 25, 50].map((value) => <option key={value}>{value}</option>)}
                  </select>
                </label>
              )}
            </div>
          </div>
          {choiceId && !choice && (
            <div className="admission-workspace-alert" role="status">
              <p>Pendaftaran pada tautan ini tidak tersedia dalam cakupan program.</p>
              <Button variant="outline" onClick={() => update({ choice: null })}>Tutup detail</Button>
            </div>
          )}
          {visible.length > 0 && <AdmissionTable rows={visible} fromQueue detailPath={(id) => href({ tab: "review", choice: id })} />}
          {!visible.length && !dates.error && (
            <div className="admission-empty">
              <ClipboardList size={28} aria-hidden="true" />
              <h3>{filteredReview ? "Tidak ada pendaftaran yang cocok" : "Belum ada pendaftaran"}</h3>
              {filteredReview ? <p>Ubah pencarian, status, atau tanggal masuk.</p> : (
                <Button asChild variant="outline"><Link to={href({ tab: "settings", choice: null, form: null, formQ: null })}>Kelola formulir</Link></Button>
              )}
            </div>
          )}
          <AdmissionPagination page={page} pages={pages} onChange={(value) => update({ page: String(value), choice: null }, false)} />
        </section>
      )}
      {data && !invalidProgram && tab === "settings" && (
        selectedProgram ? (
          <section className="admission-panel" aria-labelledby="admission-editor-title">
            <div className="admission-editor-context">
              <Button asChild variant="ghost">
                <Link to={href({ program: null, returnTo: null })}><ArrowLeft size={15} />Daftar formulir</Link>
              </Button>
              <div className="program-section-heading">
                <div>
                  <p className="admission-eyebrow">{selectedProgram.code}</p>
                  <h2 id="admission-editor-title">{selectedProgram.name}</h2>
                </div>
                <Button asChild variant="outline"><Link to={reviewHref(null)}>Buka antrean <ArrowRight size={14} /></Link></Button>
              </div>
            </div>
            <ProgramAdmissionBuilder programId={selectedProgram.id} onSaved={() => void load()} />
          </section>
        ) : (
          <section className="admission-panel" aria-labelledby="admission-form-list-title">
            <div className="program-section-heading">
              <div>
                <h2 id="admission-form-list-title">Formulir & undangan</h2>
                <p>Pilih program untuk mengatur periode, pertanyaan, dan undangan grup.</p>
              </div>
            </div>
            <div className="admission-queue-filters admission-catalog-filters">
              <label className="admission-query-field">
                Cari program
                <span className="admission-search">
                  <Search size={16} aria-hidden="true" />
                  <Input placeholder="Nama atau kode program" value={formQuery}
                    onChange={(event) => update({ formQ: event.target.value, formPage: null })} />
                </span>
              </label>
              <label>
                Kondisi formulir
                <select className="field-control" value={formState}
                  onChange={(event) => update({ form: event.target.value === "all" ? null : event.target.value, formPage: null })}>
                  <option value="all">Semua formulir</option>
                  {Object.entries(admissionWindowLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              {(formQuery || formState !== "all") && (
                <Button variant="ghost" onClick={() => update({ form: null, formQ: null, formPage: null })}>Hapus filter</Button>
              )}
            </div>
            {formSlice.length ? (
              <>
                <p className="admission-match-count" role="status">{visibleForms.length} program</p>
                <div className="admission-form-grid">{formSlice.map(formCard)}</div>
              </>
            ) : (
              <div className="admission-empty">
                <FileCog size={28} aria-hidden="true" />
                <h3>{forms.length ? "Tidak ada formulir yang cocok" : "Program belum tersedia"}</h3>
                {forms.length ? <p>Ubah pencarian atau kondisi formulir.</p> : (
                  <Button asChild variant="outline"><Link to={`${base}/program`}>Daftar program</Link></Button>
                )}
              </div>
            )}
            <AdmissionPagination page={formPage} pages={formPages} onChange={(value) => update({ formPage: String(value) }, false)} />
          </section>
        )
      )}
      {choice && (
        <AdmissionReviewDialog key={choice.id} row={choice} basePath={base} returnTo={href({})}
          refreshing={loading} onRefresh={() => void load()}
          onClose={() => {
            if (location.state?.fromAdmissionQueue) navigate(-1);
            else update({ choice: null });
          }}
          onNext={nextChoice ? () => {
            const nextPage = Math.floor(filtered.indexOf(nextChoice) / size) + 1;
            setParams(nextParams({ choice: nextChoice.id, page: String(nextPage) }), {
              replace: true,
              state: nextPage === page ? location.state : null,
            });
          } : undefined}
          onSaved={(patch, message) => {
            setData((current) => current && ({
              ...current,
              applications: current.applications.map((row) => row.id === choice.id ? { ...row, ...patch } : row),
            }));
            setNotice(message);
            void load();
          }}
        />
      )}
    </div>
  );
}
