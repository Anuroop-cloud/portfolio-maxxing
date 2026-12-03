import "computer-modern/cmu-serif.css";
import "./resume.css";
import { Rich } from "../Rich";
import type { Resume, SectionId } from "./types";

/** HTML twin of backend/resume_tex.py: same data, same order, same layout rules, US Letter.
 *  Printed with the browser's "Save as PDF" it produces a selectable-text, ATS-readable PDF. */
export function ResumeDocument({ resume }: { resume: Resume }) {
  const h = resume.header;
  const contact: React.ReactNode[] = [];
  if (h.phone) contact.push(<span key="p">{h.phone}</span>);
  if (h.email) contact.push(<a key="e" href={`mailto:${h.email}`}>{h.email}</a>);
  if (h.location) contact.push(<span key="l">{h.location}</span>);
  h.links.filter((l) => l.url).forEach((l) => contact.push(<a key={l.label} href={l.url}>{l.label}</a>));

  const sections: Record<SectionId, () => React.ReactNode> = {
    education: () => resume.education.length > 0 && (
      <Section title="Education">
        {resume.education.map((e) => (
          <Sub key={e.school} tl={e.school} tr={e.location}
               bl={e.degree + (e.detail ? ` — ${e.detail}` : "")} br={[e.start, e.end].filter(Boolean).join(" – ")} />
        ))}
      </Section>
    ),
    experience: () => resume.experience.length > 0 && (
      <Section title="Experience">
        {resume.experience.map((x) => (
          <div key={x.company + x.role}>
            <Sub tl={x.company} tr={[x.start, x.end].filter(Boolean).join(" – ")} bl={x.role} br={x.location} />
            <Bullets items={x.bullets} />
          </div>
        ))}
      </Section>
    ),
    projects: () => resume.projects.length > 0 && (
      <Section title="Projects">
        {resume.projects.map((p) => {
          const [name, ...rest] = p.name.split(" — ");
          return (
            <div key={p.name} className="rd-entry">
              <div className="rd-row rd-proj">
                <span><b>{name}</b>{rest.length > 0 && <> — {rest.join(" — ")}</>}{p.stack && <> | <i>{p.stack}</i></>}</span>
                {p.link && <a href={p.link}>{p.link.includes("github.com") ? "GitHub" : "Link"}</a>}
              </div>
              <Bullets items={p.bullets} />
            </div>
          );
        })}
      </Section>
    ),
    skills: () => resume.skills.some((g) => g.items.length) && (
      <Section title="Technical Skills">
        <div className="rd-skills">
          {resume.skills.filter((g) => g.items.length).map((g) => (
            <div key={g.label}><b>{g.label}</b>: {g.items.join(", ")}</div>
          ))}
        </div>
      </Section>
    ),
  };

  return (
    <article className="rd-page">
      <header className="rd-head">
        <h1>{h.name}</h1>
        {contact.length > 0 && <p className="rd-contact">{contact.flatMap((c, i) => (i ? [<span key={`s${i}`} className="rd-sep"> | </span>, c] : [c]))}</p>}
        {h.tagline && <p className="rd-tagline">{h.tagline}</p>}
      </header>
      {resume.sectionOrder.map((s) => <div key={s}>{sections[s]()}</div>)}
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rd-section"><h2>{title}</h2>{children}</section>;
}

function Sub({ tl, tr, bl, br }: { tl: string; tr: string; bl: string; br: string }) {
  return (
    <div className="rd-entry">
      <div className="rd-row"><b>{tl}</b><span>{tr}</span></div>
      <div className="rd-row rd-sub"><i>{bl}</i><i>{br}</i></div>
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  const list = items.filter((b) => b.trim());
  if (!list.length) return null;
  return <ul className="rd-bullets">{list.map((b) => <li key={b}><Rich text={b} /></li>)}</ul>;
}
