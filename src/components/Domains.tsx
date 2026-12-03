import type { Domain, Project } from "../content/types";
import { SectionHeader } from "./SectionHeader";

/** Areas of work, each backed by named evidence (projects link to their card). */
export function Domains({ domains, projects, num }: { domains: Domain[]; projects: Project[]; num: string }) {
  if (!domains.length) return null;
  const slugFor = (name: string) => projects.find((p) => p.title.toLowerCase() === name.toLowerCase())?.slug;
  return (
    <section className="section" id="domains">
      <SectionHeader num={`${num} // DOMAINS`} title="What I work on" tagline="Each area links to the work that backs it." />
      <div className="domain-grid">
        {domains.map((d, i) => (
          <article className="domain-card" key={d.title} data-reveal>
            <span className="domain-index">{String(i + 1).padStart(2, "0")}</span>
            <h3 className="domain-title">{d.title}</h3>
            <p className="domain-summary">{d.summary}</p>
            {d.tags.length > 0 && <ul className="chip-row">{d.tags.map((t) => <li className="chip" key={t}>{t}</li>)}</ul>}
            {d.evidence.length > 0 && (
              <div className="domain-evidence">
                <span>Evidence:</span>
                {d.evidence.map((e) => {
                  const slug = slugFor(e);
                  return slug ? <a key={e} href={`#project-${slug}`}>{e}</a> : <span key={e}>{e}</span>;
                })}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
