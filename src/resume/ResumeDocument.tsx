import "computer-modern/cmu-serif.css";
import "./resume.css";
import { useEffect, useRef, useState } from "react";
import { Rich } from "../Rich";
import type { Resume, SectionId } from "./types";

type Edit = (fn: (r: Resume) => Resume) => void;

/** HTML twin of backend/resume_tex.py: same data, same order, same layout rules, US Letter.
 *  Printed with the browser's "Save as PDF" it produces a selectable-text, ATS-readable PDF.
 *
 *  With `onEdit` the page is editable in place, like a Word document: click any text, type, click away
 *  (or Enter) to keep it, Esc to undo. In bullets, Enter starts a new bullet and an emptied bullet is
 *  removed. `editSkills=false` keeps skills read-only (role resumes take them from the master). */
export function ResumeDocument({ resume, onEdit, editSkills = true }: { resume: Resume; onEdit?: (next: Resume) => void; editSkills?: boolean }) {
  const h = resume.header;
  const up: Edit | undefined = onEdit && ((fn) => onEdit(fn(resume)));
  const ed = !!up;
  const setHeader = (k: keyof Resume["header"]) => up && ((t: string) => up((r) => ({ ...r, header: { ...r.header, [k]: t } })));
  const setIn = <S extends "education" | "experience" | "projects">(s: S, i: number, k: string) =>
    up && ((t: string | string[]) => up((r) => ({ ...r, [s]: (r[s] as unknown[]).map((x, j) => (j === i ? { ...(x as object), [k]: t } : x)) })));

  const contact: React.ReactNode[] = [];
  if (h.phone) contact.push(<E key="p" v={h.phone} set={setHeader("phone")} ph="Phone" />);
  if (h.email) contact.push(ed ? <E key="e" v={h.email} set={setHeader("email")} ph="Email" /> : <a key="e" href={`mailto:${h.email}`}>{h.email}</a>);
  if (h.location) contact.push(<E key="l" v={h.location} set={setHeader("location")} ph="Location" />);
  h.links.filter((l) => l.url).forEach((l) => contact.push(<a key={l.label} href={l.url} onClick={ed ? (e) => e.preventDefault() : undefined}>{l.label}</a>));

  const dates = (start: string, end: string, s: "education" | "experience", i: number) => ed
    ? <span><E v={start} set={setIn(s, i, "start") as (t: string) => void} ph="Start" />{start && end && " – "}<E v={end} set={setIn(s, i, "end") as (t: string) => void} ph="End" /></span>
    : [start, end].filter(Boolean).join(" – ");

  const sections: Record<SectionId, () => React.ReactNode> = {
    education: () => resume.education.length > 0 && (
      <Section title="Education">
        {resume.education.map((e, i) => (
          <Sub key={e.ref || e.school + i} tl={<E v={e.school} set={setIn("education", i, "school") as (t: string) => void} ph="School" />}
               tr={<E v={e.location} set={setIn("education", i, "location") as (t: string) => void} ph="Location" />}
               bl={<><E v={e.degree} set={setIn("education", i, "degree") as (t: string) => void} ph="Degree" />{e.detail && " — "}<E v={e.detail} set={setIn("education", i, "detail") as (t: string) => void} ph=" + detail" /></>}
               br={dates(e.start, e.end, "education", i)} />
        ))}
      </Section>
    ),
    experience: () => resume.experience.length > 0 && (
      <Section title="Experience">
        {resume.experience.map((x, i) => (
          <div key={x.ref || x.company + x.role + i}>
            <Sub tl={<E v={x.company} set={setIn("experience", i, "company") as (t: string) => void} ph="Company" />} tr={dates(x.start, x.end, "experience", i)}
                 bl={<E v={x.role} set={setIn("experience", i, "role") as (t: string) => void} ph="Title" />}
                 br={<E v={x.location} set={setIn("experience", i, "location") as (t: string) => void} ph="Location" />} />
            <Bullets items={x.bullets} set={setIn("experience", i, "bullets") as ((b: string[]) => void) | undefined} />
          </div>
        ))}
      </Section>
    ),
    projects: () => resume.projects.length > 0 && (
      <Section title="Projects">
        {resume.projects.map((p, i) => {
          const [name, ...rest] = p.name.split(" — ");
          const sub = rest.join(" — ");
          const setName = setIn("projects", i, "name") as ((t: string) => void) | undefined;
          return (
            <div key={p.ref || p.name + i} className="rd-entry">
              <div className="rd-row rd-proj">
                <span><b><E v={name} set={setName && ((t) => setName(sub ? `${t} — ${sub}` : t))} ph="Project" /></b>
                  {sub && " — "}<E v={sub} set={setName && ((t) => setName(t ? `${name} — ${t}` : name))} ph=" + subtitle" />
                  {p.stack && <> | <i><E v={p.stack} set={setIn("projects", i, "stack") as (t: string) => void} ph="Stack" /></i></>}</span>
                {ed
                  ? <E v={p.link} set={setIn("projects", i, "link") as (t: string) => void} ph="Link" display={p.link ? (p.link.includes("github.com") ? "GitHub" : "Link") : ""} />
                  : p.link && <a href={p.link}>{p.link.includes("github.com") ? "GitHub" : "Link"}</a>}
              </div>
              <Bullets items={p.bullets} set={setIn("projects", i, "bullets") as ((b: string[]) => void) | undefined} />
            </div>
          );
        })}
      </Section>
    ),
    skills: () => resume.skills.some((g) => g.items.length) && (
      <Section title="Technical Skills">
        <div className="rd-skills">
          {resume.skills.filter((g) => g.items.length).map((g) => {
            const i = resume.skills.indexOf(g);
            const set = up && editSkills ? (k: "label" | "items") => (t: string) => up((r) => ({ ...r, skills: r.skills.map((x, j) => (j === i
              ? { ...x, [k]: k === "items" ? t.split(",").map((s) => s.trim()).filter(Boolean) : t } : x)) })) : undefined;
            return <div key={g.label + i}><b><E v={g.label} set={set?.("label")} ph="Group" /></b>: <E v={g.items.join(", ")} set={set?.("items")} ph="Skills, comma separated" /></div>;
          })}
        </div>
      </Section>
    ),
  };

  return (
    <article className={`rd-page${ed ? " rd-editing" : ""}`}>
      <header className="rd-head">
        <h1><E v={h.name} set={setHeader("name")} ph="Your name" /></h1>
        {contact.length > 0 && <p className="rd-contact">{contact.flatMap((c, i) => (i ? [<span key={`s${i}`} className="rd-sep"> | </span>, c] : [c]))}</p>}
        {(h.tagline || ed) && <p className="rd-tagline"><E v={h.tagline} set={setHeader("tagline")} ph="Tagline" /></p>}
      </header>
      {resume.sectionOrder.map((s) => <div key={s}>{sections[s]()}</div>)}
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rd-section"><h2>{title}</h2>{children}</section>;
}

function Sub({ tl, tr, bl, br }: { tl: React.ReactNode; tr: React.ReactNode; bl: React.ReactNode; br: React.ReactNode }) {
  return (
    <div className="rd-entry">
      <div className="rd-row"><b>{tl}</b><span>{tr}</span></div>
      <div className="rd-row rd-sub"><i>{bl}</i><i>{br}</i></div>
    </div>
  );
}

function Bullets({ items, set }: { items: string[]; set?: (b: string[]) => void }) {
  const [focus, setFocus] = useState<number | null>(null);
  if (!set) {
    const list = items.filter((b) => b.trim());
    if (!list.length) return null;
    return <ul className="rd-bullets">{list.map((b, i) => <li key={i}><Rich text={b} /></li>)}</ul>;
  }
  const list = items.length ? items : [""];
  const commit = (i: number, t: string) => set(list.map((x, j) => (j === i ? t : x)).filter((x) => x.trim()));   // emptied = removed
  return (
    <ul className="rd-bullets">
      {list.map((b, i) => (
        <li key={i}>
          <E v={b} rich ph={items.length ? "Bullet" : "Add a bullet"} autoFocus={focus === i} onFocused={() => setFocus(null)}
             set={(t) => commit(i, t)}
             onEnter={(t) => { const n = list.map((x, j) => (j === i ? t : x)); n.splice(i + 1, 0, ""); set(n.filter((x, j) => x.trim() || j === i + 1)); setFocus(i + 1); }} />
        </li>
      ))}
    </ul>
  );
}

/** One editable piece of text. Without `set` it's plain (or rich) text, exactly as before.
 *  Commits on blur, so typing never re-renders the page under the caret. The span remounts after each
 *  commit (key bump) so React never fights the browser over what's inside a contentEditable. */
function E({ v, set, ph, rich, display, autoFocus, onFocused, onEnter }: {
  v: string; set?: (t: string) => void; ph?: string; rich?: boolean; display?: string; autoFocus?: boolean;
  onFocused?: () => void; onEnter?: (t: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [ver, setVer] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  const skip = useRef(false);
  useEffect(() => { if (autoFocus) { ref.current?.focus(); onFocused?.(); } }, [autoFocus, onFocused]);
  if (!set) return rich ? <Rich text={v} /> : <>{display ?? v}</>;
  const shown = editing ? v : rich ? <Rich text={v} /> : (display ?? v);
  return (
    <span key={ver} ref={ref} className="rd-ed" contentEditable suppressContentEditableWarning spellCheck data-ph={ph}
      role="textbox" aria-label={ph} title={!editing && display ? v : undefined}
      onFocus={() => {
        setEditing(true);
        if (!rich) return;              // plain text: the caret stays where you clicked
        requestAnimationFrame(() => {   // rich text was just swapped for its raw **markdown**: caret to the end
          const el = ref.current; if (!el || document.activeElement !== el) return;   // focus moved on meanwhile
          const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
          const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r);
        });
      }}
      onBlur={(e) => {
        const t = e.currentTarget.innerText.replace(/\s+/g, " ").trim();
        setEditing(false); setVer((n) => n + 1);
        if (skip.current) { skip.current = false; return; }
        if (t !== v) set(t);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (onEnter) { skip.current = true; onEnter(e.currentTarget.innerText.replace(/\s+/g, " ").trim()); }
          e.currentTarget.blur();
        }
        if (e.key === "Escape") { e.currentTarget.innerText = v; e.currentTarget.blur(); }
      }}
      onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); }}
    >{shown}</span>
  );
}
