import type { SkillGroup } from "../content/types";
import { SectionHeader } from "./SectionHeader";

export function Stack({ groups, num }: { groups: SkillGroup[]; num: string }) {
  if (!groups.some((g) => g.items.length)) return null;
  return (
    <section className="section" id="stack">
      <SectionHeader num={`${num} // STACK`} title="Tools of the trade" tagline="What I reach for, grouped by layer." />
      <div className="stack-grid">
        {groups.map((g) => (
          <div className="stack-cell" key={g.label} data-reveal>
            <h3 className="label">// {g.label}</h3>
            <ul className="chip-row">{g.items.map((s) => <li className="chip" key={s}>{s}</li>)}</ul>
          </div>
        ))}
      </div>
    </section>
  );
}
