import { ArrowRight, BookOpen, BookOpenCheck, CalendarDays, Check, Circle, ClipboardList, ExternalLink, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { ProgramAdmissionSummary } from "../../components/programs/ProgramAdmissionSummary";
import { Button } from "../../components/ui/button";
import { Progress } from "../../components/ui/progress";
import type { Program } from "../../lib/organization";
import {
  programAdmissionReviewPath,
  programModelLabel,
  programSetupItems,
  type ProgramSection,
  type ProgramSetupSummary,
} from "../../lib/programWorkspace";

export function ProgramDetailSection({ program, summary, workspace, sectionPath, onSettings }: {
  program: Program;
  summary: ProgramSetupSummary;
  workspace: string;
  sectionPath: (section: ProgramSection, filters?: Record<string, string>) => string;
  onSettings?: () => void;
}) {
  const scheduled = program.curriculum_model === "angkatan" || summary.classes > 0;
  const items = programSetupItems(program, summary).filter((item) => onSettings || !["profile", "graduation"].includes(item.key));
  const done = items.filter((item) => item.done).length;
  const next = items.find((item) => !item.done);
  const setupActions: Record<string, string> = {
    syllabus: "Susun silabus", curriculum: "Susun mata pelajaran", lessons: "Terbitkan materi",
    classes: "Atur angkatan dan kelas", graduation: "Atur rubrik kelulusan",
  };
  const metrics = [
    { label: "Mata pelajaran", value: summary.modules, icon: BookOpen, tone: "blue", path: sectionPath("kurikulum") },
    { label: "Materi terbit", value: summary.publishedLessons, icon: BookOpenCheck, tone: "emerald", path: sectionPath("kurikulum", { statusMateri: "published" }) },
    { label: "Peserta aktif", value: summary.participants, icon: Users, tone: "amber", path: sectionPath("peserta") },
    scheduled
      ? { label: "Kelas", value: summary.classes, icon: CalendarDays, tone: "violet", path: sectionPath("angkatan-kelas") }
      : { label: "Bank soal", value: summary.questionBanks, icon: ClipboardList, tone: "violet", path: sectionPath("bank-soal") },
  ];
  const admissionPath = sectionPath("pendaftaran");
  const detailFacts = [
    ["Model belajar", programModelLabel(program.curriculum_model)],
    ["Pertemuan", ({ online: "Daring", offline: "Tatap muka", hybrid: "Gabungan" } as Record<string, string>)[program.delivery_mode] ?? program.delivery_mode],
    ["Biaya", program.feature_flags?.payment_type === "spp" ? "SPP bulanan" : program.feature_flags?.use_payment ? "Biaya kelas" : "Gratis"],
  ];

  return (
    <div className="program-overview">
      <div className="program-metrics" aria-label="Ringkasan program">
        {metrics.map(({ label, value, icon: Icon, tone, path }) => (
          <Link key={label} className={`admin-stat admin-tone-${tone}`} to={path}>
            <span className="admin-stat__icon"><Icon size={19} aria-hidden="true" /></span>
            <span><span className="admin-stat__label">{label}</span><strong>{value.toLocaleString("id-ID")}</strong></span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        ))}
      </div>

      <div className="program-overview-grid">
        <section className="program-panel program-overview-card">
          <header>
            <div><h2>Persiapan program</h2><p>{done} dari {items.length} bagian siap</p></div>
          </header>
          <Progress aria-label="Kelengkapan persiapan program" value={(done / items.length) * 100} />
          <ul className="program-setup-checklist">
            {items.map(({ key, label, done, section }) => {
              const Icon = done ? Check : Circle;
              const content = <><Icon size={17} className={done ? "program-check-complete" : "program-check-pending"} aria-hidden="true" />
                <span>{label}</span><span>{done ? "Siap" : "Perlu diisi"}</span><ArrowRight size={14} aria-hidden="true" /></>;
              return <li key={key}>
                {key === "profile" ? <button onClick={onSettings} type="button">{content}</button> :
                  <Link to={sectionPath(section)}>{content}</Link>}
              </li>;
            })}
          </ul>
          <footer>
            {next?.key === "profile" ? <Button onClick={onSettings}>Lengkapi profil</Button> :
              <Button asChild><Link to={sectionPath(next?.section ?? "kurikulum")}>
                {next ? setupActions[next.key] : "Buka kurikulum"}
              </Link></Button>}
          </footer>
        </section>

        <div className="program-overview-column">
          <section className="program-panel program-overview-card">
            <header><h2>Materi dan evaluasi</h2></header>
            <div className="program-overview-detail">
              {summary.lessons > 0 ? <>
                <p className="program-overview-copy"><strong>{summary.publishedLessons} dari {summary.lessons}</strong> materi berstatus terbit</p>
                <Progress value={(summary.publishedLessons / summary.lessons) * 100} aria-label="Proporsi materi berstatus terbit" />
              </> : <p className="program-overview-copy">Tambahkan materi ke mata pelajaran untuk menyusun urutan belajar.</p>}
              <dl className="program-profile-facts">
                <div><dt>Materi draf</dt><dd>{summary.draftLessons}</dd></div>
                <div><dt>Kuis dan ujian</dt><dd>{summary.quizLessons}</dd></div>
              </dl>
            </div>
            <footer className="program-workspace-actions">
              <Button variant="outline" size="sm" asChild><Link to={sectionPath("silabus")}>Buka silabus</Link></Button>
              {summary.draftLessons > 0 && <Button variant="ghost" size="sm" asChild><Link to={sectionPath("kurikulum", { statusMateri: "draft" })}>Tinjau materi draf</Link></Button>}
              {onSettings && <Button variant="ghost" size="sm" asChild><Link to={sectionPath("report")}>Laporan belajar</Link></Button>}
            </footer>
          </section>
          {onSettings && <ProgramAdmissionSummary key={program.id} program={program} settingsPath={admissionPath}
            invitePath={sectionPath("pendaftaran", { langkah: "undangan" })}
            reviewPath={programAdmissionReviewPath(workspace, program.id, admissionPath)} />}
        </div>

        <section className="program-panel program-overview-card program-overview-profile">
          <header><h2>Profil program</h2>{onSettings && <Button variant="outline" size="sm" onClick={onSettings}>Ubah profil</Button>}</header>
          <p className="program-profile-description">{program.description || "Deskripsi program belum diisi."}</p>
          <dl className="program-profile-facts">
            {detailFacts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <footer className="program-workspace-actions">
            {program.status === "active" && <Button variant="ghost" size="sm" asChild>
              <a href={`/katalog/${program.id}`} target="_blank" rel="noreferrer">Lihat katalog <ExternalLink size={14} /></a>
            </Button>}
            {onSettings && <Button variant="ghost" size="sm" asChild>
              <Link to={`${workspace}/helpdesk?${new URLSearchParams({ program: program.id, contextProgram: program.id, category: "academic" })}`}>Bantuan program</Link>
            </Button>}
          </footer>
        </section>
      </div>
    </div>
  );
}
