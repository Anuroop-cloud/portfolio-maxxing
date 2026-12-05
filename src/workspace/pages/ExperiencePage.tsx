import type { Education, Experience } from "../../content/types";
import { move, removeAt, setAt, useStore } from "../store";
import { BulletList, Btn, Empty, InlineText, PageHeader } from "../ui";

const newId = () => Math.random().toString(16).slice(2, 10);
const blankExp = (): Experience => ({ id: newId(), company: "", role: "", type: "", location: "", start: "", end: "", highlights: [] });
const blankEdu = (): Education => ({ id: newId(), school: "", location: "", degree: "", detail: "", end: "" });

export function ExperiencePage() {
  const { site, updateContent } = useStore();
  if (!site) return <p className="muted page">Loading…</p>;
  const c = site.content;
  const setExp = (i: number, patch: Partial<Experience>) => updateContent((x) => ({ ...x, experience: setAt(x.experience, i, { ...x.experience[i], ...patch }) }));
  const setEdu = (i: number, patch: Partial<Education>) => updateContent((x) => ({ ...x, education: setAt(x.education, i, { ...x.education[i], ...patch }) }));
  return (
    <div className="page">
      <PageHeader icon="💼" title="Experience & education" subtitle="This feeds your public page and every resume. Edit a fact here and your resumes follow, except fields you reworded on a resume."
        actions={<Btn kind="primary" onClick={() => updateContent((x) => ({ ...x, experience: [blankExp(), ...x.experience] }))}>+ Role</Btn>} />
      {c.experience.length === 0 && <Empty icon="💼" title="No roles yet"><p>Import your resume or LinkedIn export to fill this in, or add a role.</p></Empty>}
      {c.experience.map((e, i) => (
        <section className="block entry" key={i}>
          <div className="entry-grid">
            <InlineText className="il-h" value={e.company} onChange={(v) => setExp(i, { company: v })} placeholder="Company" label="Company" />
            <div className="dates">
              <InlineText value={e.start} onChange={(v) => setExp(i, { start: v })} placeholder="Start" label="Start date" />
              <span>–</span>
              <InlineText value={e.end} onChange={(v) => setExp(i, { end: v })} placeholder="Present" label="End date" />
            </div>
            <InlineText value={e.role} onChange={(v) => setExp(i, { role: v })} placeholder="Role" label="Role" />
            <div className="dates">
              <InlineText value={e.type} onChange={(v) => setExp(i, { type: v })} placeholder="Internship / Contract" label="Type" />
              <InlineText value={e.location} onChange={(v) => setExp(i, { location: v })} placeholder="Location" label="Location" />
            </div>
          </div>
          <BulletList value={e.highlights} onChange={(v) => setExp(i, { highlights: v.slice(0, 12) })} label={`${e.company || "Role"} highlights`} />
          <div className="entry-tools">
            <button aria-label="Move up" onClick={() => updateContent((x) => ({ ...x, experience: move(x.experience, i, i - 1) }))}>↑</button>
            <button aria-label="Move down" onClick={() => updateContent((x) => ({ ...x, experience: move(x.experience, i, i + 1) }))}>↓</button>
            <button aria-label="Delete role" onClick={() => confirm("Delete this role?") && updateContent((x) => ({ ...x, experience: removeAt(x.experience, i) }))}>🗑</button>
          </div>
        </section>
      ))}

      <div className="block-head"><h2 className="h2-lg">🎓 Education</h2><Btn small kind="quiet" onClick={() => updateContent((x) => ({ ...x, education: [...x.education, blankEdu()] }))}>+ School</Btn></div>
      {c.education.map((e, i) => (
        <section className="block entry" key={i}>
          <div className="entry-grid">
            <InlineText className="il-h" value={e.school} onChange={(v) => setEdu(i, { school: v })} placeholder="School" label="School" />
            <InlineText value={e.end} onChange={(v) => setEdu(i, { end: v })} placeholder="Graduation (e.g. Expected 2028)" label="Graduation" />
            <InlineText value={e.degree} onChange={(v) => setEdu(i, { degree: v })} placeholder="Degree" label="Degree" />
            <InlineText value={e.detail} onChange={(v) => setEdu(i, { detail: v })} placeholder="CGPA / honours" label="Detail" />
            <InlineText value={e.location} onChange={(v) => setEdu(i, { location: v })} placeholder="Location" label="Location" />
          </div>
          <div className="entry-tools"><button aria-label="Delete school" onClick={() => updateContent((x) => ({ ...x, education: removeAt(x.education, i) }))}>🗑</button></div>
        </section>
      ))}
    </div>
  );
}
