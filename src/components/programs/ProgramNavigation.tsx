import { Link } from "react-router-dom";
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ClipboardList,
  LayoutDashboard,
  Users,
} from "lucide-react";
import {
  programGroups,
  programSectionLabels,
  programSectionPath,
  type ProgramSection,
} from "../../lib/programWorkspace";

const groupIcons = {
  overview: LayoutDashboard,
  learning: BookOpen,
  admission: ClipboardList,
  participants: Users,
  results: BarChart3,
};
export function ProgramNavigation({
  basePath,
  programId,
  section,
  scheduled,
  returnTo,
  reviewReturn,
  admin = true,
}: {
  basePath: string;
  programId: string;
  section: ProgramSection;
  scheduled: boolean;
  returnTo: string;
  reviewReturn?: string;
  admin?: boolean;
}) {
  const groups = programGroups
    .map((group) => ({
      ...group,
      icon: groupIcons[group.key],
      sections: group.sections.filter((item) =>
        (admin || (item !== "pendaftaran" && item !== "report")) &&
        (scheduled || item !== "angkatan-kelas"),
      ),
    }))
    .filter((group) => group.sections.length > 0);
  const activeGroup =
    groups.find((group) =>
      (group.sections as readonly string[]).includes(section),
    ) ?? groups[0];
  const sections = activeGroup.sections;
  const path = (item: ProgramSection) =>
    programSectionPath(basePath, programId, item, returnTo, reviewReturn);
  return (
    <div className="program-navigation">
      <details key={`${programId}/${section}`} className="program-mobile-navigation">
        <summary>
          <span>Bagian program</span>
          <strong>{programSectionLabels[section]}</strong>
          <ChevronDown size={19} aria-hidden="true" />
        </summary>
        <nav aria-label="Bagian program" className="program-mobile-sections">
          {groups.map((group) => {
            const single = group.sections.length === 1;
            return (
              <div key={group.key}>
                {!single && <p><group.icon size={16} aria-hidden="true" />{group.label}</p>}
                {group.sections.map((item) => (
                  <Link key={item} to={path(item)} aria-current={item === section ? "page" : undefined}
                    onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); }}>
                    {single && <group.icon size={16} aria-hidden="true" />}
                    {programSectionLabels[item]}
                  </Link>
                ))}
              </div>
            );
          })}
        </nav>
      </details>
      <div className="program-desktop-navigation">
        <nav className="program-primary-nav" aria-label="Navigasi program">
          {groups.map((group) => {
            const target =
              group.key === activeGroup.key
                ? section
                : group.key === "learning" ? "kurikulum" : group.sections[0];
            return (
              <Link key={group.key} to={path(target)}
                aria-current={group.key === activeGroup.key ? "location" : undefined}>
                <group.icon size={17} aria-hidden="true" />
                {group.label}
              </Link>
            );
          })}
        </nav>
        {sections.length > 1 && (
          <nav className="program-secondary-nav" aria-label={`Bagian ${activeGroup.label.toLowerCase()}`}>
            {sections.map((item) => (
              <Link key={item} to={path(item)} aria-current={item === section ? "page" : undefined}>
                {programSectionLabels[item]}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
