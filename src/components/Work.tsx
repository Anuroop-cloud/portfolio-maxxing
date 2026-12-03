import type { ArchiveItem, Project } from "../content/types";
import { Rich } from "../Rich";
import { SectionHeader } from "./SectionHeader";
import { MediaSlot } from "./MediaSlot";

export function Work({ projects, archive, num }: { projects: Project[]; archive: ArchiveItem[]; num: string }) {
  const shown = projects.filter((p) => p.featured);
  return (
    <section className="section" id="work">
      <SectionHeader num={`${num} // SELECTED WORK`} title="Things I've built" tagline="Systems that fail loudly in tests, quietly in production." />
      <div className="project-list">
        {shown.map((p, i) => (
          <article className="project-card" id={`project-${p.slug}`} key={p.slug} data-reveal>
            <div className="project-meta">
              <span className="project-index">{String(i + 1).padStart(2, "0")}</span>
              <div className="project-heading">
                <h3 className="project-title">{p.title}</h3>
                <p className="project-tagline">{p.tagline}</p>
              </div>
              <ul className="chip-row" aria-label="Tech stack">{p.stack.map((s) => <li className="chip" key={s}>{s}</li>)}</ul>
              <ul className="bullets">{p.highlights.map((h) => <li key={h}><Rich text={h} /></li>)}</ul>
              <div className="project-links">
                {p.role && <span className="project-role">// {p.role}</span>}
                {p.repo && <a className="text-link" href={p.repo} target="_blank" rel="noopener noreferrer">Source ↗</a>}
                {p.live && <a className="text-link" href={p.live} target="_blank" rel="noopener noreferrer">Live ↗</a>}
              </div>
            </div>
            <MediaSlot media={p.media} label={p.title} />
          </article>
        ))}
      </div>
      {archive.length > 0 && (
        <div className="archive" data-reveal>
          <h3 className="label archive-title">// More on GitHub</h3>
          <div className="archive-list">
            {archive.map((a) => (
              <a className="archive-row" key={a.name} href={a.repo || undefined} target="_blank" rel="noopener noreferrer">
                <span className="archive-name">{a.name} ↗</span>
                <span className="archive-desc">{a.description}</span>
                <span className="archive-stack">{a.stack.join(" · ")}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
