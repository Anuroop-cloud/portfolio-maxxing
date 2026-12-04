import { useState } from "react";
import type { ArchiveItem, Project } from "../content/types";
import { Rich } from "../Rich";
import { SectionHeader } from "./SectionHeader";
import { MediaSlot } from "./MediaSlot";

/** Proof row: the links a recruiter clicks to verify the work (own commits, live demo…). */
function Proof({ p }: { p: Project }) {
  const ev = (p.evidence ?? []).filter((e) => e.href && e.href !== p.repo);
  if (!ev.length && !p.signals?.commits) return null;
  return (
    <div className="proof-row" aria-label="Evidence">
      <span className="proof-label">Proof</span>
      {ev.map((e) => <a key={e.href} className="proof-chip" href={e.href} target="_blank" rel="noopener noreferrer">{e.label} ↗</a>)}
      {!ev.length && p.signals.commits > 0 && <span className="proof-chip">{p.signals.commits} commits</span>}
    </div>
  );
}

export function Work({ projects, archive, categories = [], num }: { projects: Project[]; archive: ArchiveItem[]; categories?: string[]; num: string }) {
  const [cat, setCat] = useState("");
  const visible = projects.filter((p) => !p.hidden);   // the server already drops hidden ones; this covers the preview
  const groupsOf = (p: Project) => (p.groups?.length ? p.groups : p.category ? [p.category] : []);
  const usedCats = categories.filter((c) => visible.some((p) => p.featured && groupsOf(p).includes(c)));
  const shown = visible.filter((p) => p.featured && (!cat || groupsOf(p).includes(cat)));
  const more = [
    ...visible.filter((p) => !p.featured).map((p) => ({ name: p.title, description: p.tagline, stack: p.stack, repo: p.repo || p.live })),
    ...archive,
  ];
  if (!visible.length && !archive.length) return null;
  return (
    <section className="section" id="work">
      <SectionHeader num={`${num} // SELECTED WORK`} title="Things I've built" tagline="Each project links to the evidence behind it." />
      {usedCats.length > 1 && (
        <div className="cat-filter" role="group" aria-label="Filter projects">
          <button className={!cat ? "on" : ""} aria-pressed={!cat} onClick={() => setCat("")}>All</button>
          {usedCats.map((c) => <button key={c} className={cat === c ? "on" : ""} aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>)}
        </div>
      )}
      <div className="project-list">
        {shown.map((p, i) => (
          <article className={`project-card${p.media.src ? "" : " no-media"}`} id={`project-${p.slug}`} key={p.slug} data-reveal>
            <div className="project-meta">
              <span className="project-index">{String(i + 1).padStart(2, "0")}</span>
              <div className="project-heading">
                {groupsOf(p).length > 0 && <span className="project-cat">{(cat && groupsOf(p).includes(cat) ? cat : groupsOf(p)[0])}</span>}
                <h3 className="project-title">{p.title}</h3>
                <p className="project-tagline">{p.tagline}</p>
              </div>
              <ul className="chip-row" aria-label="Tech stack">{p.stack.map((s) => <li className="chip" key={s}>{s}</li>)}</ul>
              <ul className="bullets">{p.highlights.map((h) => <li key={h}><Rich text={h} /></li>)}</ul>
              <Proof p={p} />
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
      {more.length > 0 && (
        <div className="archive" data-reveal>
          <h3 className="label archive-title">// More work</h3>
          <div className="archive-list">
            {more.map((a) => (
              <a className="archive-row" key={a.name} href={a.repo || undefined} target="_blank" rel="noopener noreferrer">
                <span className="archive-name">{a.name}{a.repo ? " ↗" : ""}</span>
                <span className="archive-desc">{a.description}</span>
                <span className="archive-stack">{a.stack.slice(0, 5).join(" · ")}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
