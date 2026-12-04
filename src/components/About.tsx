import type { PortfolioContent } from "../content/types";
import { SectionHeader } from "./SectionHeader";

export function About({ content, num }: { content: PortfolioContent; num: string }) {
  if (!content.about.paragraphs.length && !content.education.length) return null;
  return (
    <section className="section" id="about">
      <SectionHeader num={`${num} // ABOUT`} title="Who I am" tagline={content.person.headline} />
      <div className="about-grid">
        <div className="about-copy" data-reveal>{content.about.paragraphs.map((p) => <p key={p}>{p}</p>)}</div>
        <div className="about-edu" data-reveal>
          {content.education.map((e) => (
            <div className="edu-card" key={e.school}>
              <span className="label">// Education</span>
              <h3 className="edu-school">{e.school}</h3>
              <p className="edu-degree">{e.degree}</p>
              <div className="edu-meta"><span>{e.detail}</span><span>{e.end}</span></div>
              <span className="edu-loc">{e.location}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
