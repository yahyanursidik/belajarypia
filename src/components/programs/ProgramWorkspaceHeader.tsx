import type { ReactNode } from "react";
import { BookOpen, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { Program } from "../../lib/organization";
import {
  programModelLabel,
  programSectionDescriptions,
  programSectionLabels,
  programStatusLabels,
  type ProgramSection,
} from "../../lib/programWorkspace";

export function ProgramWorkspaceHeader({
  program,
  section,
  directory,
  actions,
}: {
  program: Program;
  section: ProgramSection;
  directory: string;
  actions?: ReactNode;
}) {
  return (
    <header className="program-workspace-header">
      <nav className="program-breadcrumb" aria-label="Jejak navigasi program">
        <Link to={directory}>Program &amp; Kurikulum</Link>
        <ChevronRight size={14} aria-hidden="true" />
        <span aria-current="location">{programSectionLabels[section]}</span>
      </nav>
      <div className="program-workspace-heading">
        <div className="program-workspace-identity">
          <span className="program-workspace-icon"><BookOpen aria-hidden="true" /></span>
          <div className="min-w-0">
            <div className="program-workspace-meta">
              <span>{program.code}</span>
              <span className={`program-status program-status--${program.status}`}>
                {programStatusLabels[program.status]}
              </span>
              <span>{programModelLabel(program.curriculum_model)}</span>
            </div>
            <h1>{program.name}</h1>
            {program.units?.name && <p>{program.units.name}</p>}
          </div>
        </div>
        {actions && <div className="program-workspace-actions">{actions}</div>}
      </div>
    </header>
  );
}

export function ProgramSectionHeading({
  section,
  actions,
}: {
  section: Exclude<ProgramSection, "detail-program">;
  actions?: ReactNode;
}) {
  return (
    <header className="program-workspace-section-header">
      <div>
        <h2>{programSectionLabels[section]}</h2>
        <p>{programSectionDescriptions[section]}</p>
      </div>
      {actions && <div className="program-workspace-actions">{actions}</div>}
    </header>
  );
}
