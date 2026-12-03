import type { Experience } from "../content/types";
import { Rich } from "../Rich";
import { SectionHeader } from "./SectionHeader";

export function ExperienceSection({ items, num }: { items: Experience[]; num: string }) {
  return (
    <section className="section" id="experience">
      <SectionHeader num={`${num} // EXPERIENCE`} title="Where I work" tagline="Production systems, real users, real incidents." />
      <ol className="exp-list">
        {items.map((x) => (
          <li className="exp-row" key={`${x.company}-${x.role}`} data-reveal>
            <div className="exp-when">
              <span>{[x.start, x.end].filter(Boolean).join(" — ")}</span>
              <span className="exp-where">{[x.type, x.location].filter(Boolean).join(" · ")}</span>
            </div>
            <div className="exp-body">
              <h3 className="exp-role">{x.role} <span className="exp-at">@ {x.company}</span></h3>
              <ul className="bullets">{x.highlights.map((h) => <li key={h}><Rich text={h} /></li>)}</ul>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
