import { useState } from "react";
import { ResumeTab } from "../../admin/ResumeTab";
import type { AddSource, Json } from "../../admin/SchemaForm";
import type { Experience, Education, Project } from "../../content/types";
import type { Resume } from "../../resume/types";
import { Coach, type RoleOption } from "../Coach";
import { useStore } from "../store";

const norm = (s: string) => s.split(" — ")[0].trim().toLowerCase().replace(/\s+/g, " ");

// Profile item -> resume entry. Mirrors backend content.project_to_resume.
const projectToResume = (p: Project) => ({
  name: (p.tagline ? `${p.title} — ${p.tagline}` : p.title).slice(0, 160), stack: p.stack.slice(0, 6).join(", ").slice(0, 200),
  link: p.repo || p.live, bullets: p.highlights.slice(0, 3), ref: p.slug, own: [] as string[] });
const experienceToResume = (e: Experience) => ({
  company: e.company, role: e.role, location: e.location, start: e.start, end: e.end, bullets: e.highlights.slice(0, 4), ref: e.id ?? "", own: [] as string[] });
const educationToResume = (e: Education) => ({
  school: e.school, location: e.location, degree: e.degree, detail: e.detail, start: "", end: e.end, ref: e.id ?? "", own: [] as string[] });

/** Settings for the master's coach live in this browser: the master isn't aimed at one job. */
function useLocal(key: string, init: string): [string, (v: string) => void] {
  const [v, setV] = useState(() => { try { return localStorage.getItem(key) ?? init; } catch { return init; } });
  return [v, (x: string) => { setV(x); try { localStorage.setItem(key, x); } catch { /* storage blocked */ } }];
}

export function MasterResumePage({ roles }: { roles: RoleOption[] }) {
  const { site } = useStore();
  const [role, setRole] = useLocal("pf-master-role", "");
  const [jd, setJd] = useLocal("pf-master-jd", "");
  const c = site?.content;

  const addFrom = (r: Resume): Record<string, AddSource> => {
    if (!c) return {};
    const refs = new Set([...r.projects, ...r.experience, ...r.education].map((x) => x.ref).filter(Boolean));
    const onP = new Set(r.projects.map((x) => norm(x.name)));
    const onE = new Set(r.experience.map((x) => norm(x.company)));
    const onS = new Set(r.education.map((x) => norm(x.school)));
    return {
      projects: { noun: "project", manageHref: "/app/projects", manageLabel: "Add or edit projects in Profile › Projects",
        options: c.projects.filter((p) => p.title.trim()).map((p) => ({ key: p.slug, label: p.title + (p.hidden ? " (hidden from public page)" : ""),
          value: projectToResume(p) as unknown as Json, used: refs.has(p.slug) || onP.has(norm(p.title)) })) },
      experience: { noun: "experience", manageHref: "/app/experience", manageLabel: "Add or edit jobs in Profile › Experience",
        options: c.experience.filter((e) => e.company.trim()).map((e, i) => ({ key: `e${i}`, label: `${e.role || "Role"} · ${e.company}`,
          value: experienceToResume(e) as unknown as Json, used: refs.has(e.id) || onE.has(norm(e.company)) })) },
      education: { noun: "education", manageHref: "/app/experience", manageLabel: "Add or edit education in Profile › Experience & education",
        options: c.education.filter((e) => e.school.trim()).map((e, i) => ({ key: `s${i}`, label: e.school,
          value: educationToResume(e) as unknown as Json, used: refs.has(e.id) || onS.has(norm(e.school)) })) },
    };
  };

  return (
    <div className="legacy">
      <ResumeTab addFrom={addFrom} coach={(resume, set, pages) => (
        <div className="master-coach">
          <Coach resume={resume} onChange={set} pages={pages} roles={roles} role={role} jd={jd} allowNoRole
                 onRole={setRole} onJd={setJd} />
        </div>
      )} />
    </div>
  );
}
