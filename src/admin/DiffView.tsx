import { Rich } from "../Rich";
import type { Resume } from "../resume/types";

/** Line-level LCS diff of two string lists (bullets, skills). */
type Op = { kind: "same" | "add" | "del"; text: string };
export function diffLines(a: string[], b: string[]): Op[] {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Op[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ kind: "same", text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ kind: "del", text: a[i++] });
    else out.push({ kind: "add", text: b[j++] });
  }
  while (i < n) out.push({ kind: "del", text: a[i++] });
  while (j < m) out.push({ kind: "add", text: b[j++] });
  return out;
}

const key = (s: string) => s.split(" — ")[0].replace(/\*\*/g, "").trim().toLowerCase();

function Ops({ ops }: { ops: Op[] }) {
  return (
    <ul className="diff-ops">
      {ops.map((o, i) => (
        <li key={i} className={`diff-${o.kind}`}>
          <span className="diff-sign" aria-hidden="true">{o.kind === "add" ? "+" : o.kind === "del" ? "−" : " "}</span>
          <span className="sr-only">{o.kind === "add" ? "Added: " : o.kind === "del" ? "Removed: " : ""}</span>
          <span><Rich text={o.text} /></span>
        </li>
      ))}
    </ul>
  );
}

function Entries({ title, before, after }: {
  title: string;
  before: { name: string; bullets: string[] }[];
  after: { name: string; bullets: string[] }[];
}) {
  const orderChanged = after.map((x) => key(x.name)).join("|") !== before.filter((x) => after.some((y) => key(y.name) === key(x.name))).map((x) => key(x.name)).join("|");
  const dropped = before.filter((x) => !after.some((y) => key(y.name) === key(x.name)));
  return (
    <section className="diff-section">
      <h4>{title}{orderChanged && <span className="diff-tag">reordered</span>}</h4>
      {after.map((x) => {
        const old = before.find((y) => key(y.name) === key(x.name));
        const ops = diffLines(old?.bullets ?? [], x.bullets);
        const changed = !old || ops.some((o) => o.kind !== "same");
        return (
          <details key={x.name} className="diff-entry" open={changed}>
            <summary>{x.name.replace(/\*\*/g, "")} {!old ? <span className="diff-tag add">new</span> : changed ? <span className="diff-tag">edited</span> : <span className="diff-tag muted">unchanged</span>}</summary>
            <Ops ops={ops} />
          </details>
        );
      })}
      {dropped.map((x) => <p key={x.name} className="diff-dropped">− {x.name} <span className="diff-tag del">dropped</span></p>)}
    </section>
  );
}

export function DiffView({ master, draft }: { master: Resume; draft: Resume }) {
  const exp = (r: Resume) => r.experience.map((x) => ({ name: `${x.company}`, bullets: x.bullets }));
  const proj = (r: Resume) => r.projects.map((p) => ({ name: p.name, bullets: p.bullets }));
  const skills = (r: Resume) => r.skills.map((g) => ({ name: g.label, bullets: g.items }));
  return (
    <div className="diff">
      {draft.sectionOrder.join() !== master.sectionOrder.join() &&
        <p className="diff-note">Section order: {master.sectionOrder.join(" → ")} ⇒ <b>{draft.sectionOrder.join(" → ")}</b></p>}
      <Entries title="Experience" before={exp(master)} after={exp(draft)} />
      <Entries title="Projects" before={proj(master)} after={proj(draft)} />
      <Entries title="Skills" before={skills(master)} after={skills(draft)} />
    </div>
  );
}
