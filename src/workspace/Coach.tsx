import { useEffect, useRef, useState } from "react";
import { api } from "../admin/api";
import type { Resume } from "../resume/types";
import { Btn, Callout } from "./ui";

export interface RoleOption { id: string; label: string }
export interface FitProject { key: string; name: string; slug: string; onMaster: boolean; included: boolean; relevance: number; matched: string[]; commits: number }
export interface Suggestion { kind: "add" | "swap" | "remove"; add?: string; remove?: string; text: string; why: string }
export interface Fit {
  role: string; label?: string; score: number; potential: number; covered: string[]; provable: string[];
  gaps: { skill: string; weight: number; provable: boolean }[]; projects: FitProject[]; suggestions: Suggestion[];
}
interface Finding { kind: "cut" | "fix" | "tip"; text: string; where: string; id: string }
interface Review {
  summary: string; edits: { id: string; old: string; new: string; why: string }[]; cuts: { id: string; old: string; why: string }[];
  dropped: number; cached: boolean; error?: string;
}

/** "p0.1" → projects[0].bullets[1]. Edits are applied by matching the old text, so they still land
 *  on the right bullet after you've removed or reordered others. */
function applyToBullet(r: Resume, id: string, old: string, next: string | null): Resume | null {
  const m = /^([pe])(\d+)\.\d+$/.exec(id);
  if (!m) return null;
  const sec = m[1] === "p" ? "projects" : "experience";
  const items = r[sec] as { bullets: string[] }[];
  const item = items[Number(m[2])];
  const at = item?.bullets.indexOf(old) ?? -1;
  if (!item || at < 0) return null;
  const bullets = next === null ? item.bullets.filter((_, j) => j !== at) : item.bullets.map((b, j) => (j === at ? next : b));
  return { ...r, [sec]: items.map((x, j) => (j === Number(m[2]) ? { ...x, bullets } : x)) } as Resume;
}

/**
 * The coach for one resume (master or role). Free checks run as you edit; the AI review runs only
 * when you click, and its rewrites have already passed the server's no-new-facts guard.
 */
export function Coach({ resume, onChange, pages, role, jd, onRole, onJd, roles, allowNoRole, onFit }: {
  resume: Resume; onChange: (r: Resume) => void; pages: number; role: string; jd: string;
  onRole: (r: string) => void; onJd: (t: string) => void; roles: RoleOption[]; allowNoRole?: boolean; onFit?: (f: Fit | null) => void;
}) {
  const [fit, setFit] = useState<Fit | null>(null);
  const [lint, setLint] = useState<Finding[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const onFitRef = useRef(onFit); onFitRef.current = onFit;

  useEffect(() => {   // free checks, debounced: they re-run as you type
    const t = window.setTimeout(() => {
      api<{ lint: Finding[]; fit: Fit | null }>("/app/resume/check", { method: "POST", json: { resume, role, jobDescription: jd, pages } })
        .then((r) => { setLint(r.lint); setFit(r.fit); onFitRef.current?.(r.fit); }).catch(() => {});
    }, 500);
    return () => window.clearTimeout(t);
  }, [resume, role, jd, pages]);

  const runReview = async () => {
    setBusy(true); setErr(""); setDone(new Set());
    try { setReview(await api<Review>("/app/ai/review", { method: "POST", json: { resume, role, jobDescription: jd, pages } })); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const apply = (id: string, old: string, next: string | null) => {
    const r = applyToBullet(resume, id, old, next);
    if (!r) { setErr("That bullet changed since the review. Run it again for fresh suggestions."); return; }
    onChange(r); setDone(new Set([...done, id + old]));
  };

  const cuts = lint.filter((f) => f.kind === "cut");
  const fixes = lint.filter((f) => f.kind !== "cut");
  const shown = showAll ? [...cuts, ...fixes] : [...cuts, ...fixes].slice(0, 5);
  const roleLabel = roles.find((r) => r.id === role)?.label;
  const edits = review?.edits.filter((e) => !done.has(e.id + e.old)) ?? [];
  const reviewCuts = review?.cuts.filter((c) => !done.has(c.id + c.old)) ?? [];

  return (
    <div className="coach">
      <div className="coach-aim">
        <span className="coach-label">Aim at</span>
        <div className="rr-roles" role="radiogroup" aria-label="Aim this resume at">
          {allowNoRole && <button role="radio" aria-checked={!role} className={`chip-btn${!role ? " on" : ""}`} onClick={() => onRole("")}>Any role</button>}
          {roles.map((o) => (
            <button key={o.id} role="radio" aria-checked={role === o.id} className={`chip-btn${role === o.id ? " on" : ""}`} onClick={() => onRole(o.id)}>{o.label}</button>
          ))}
        </div>
      </div>
      <details className="coach-jd" open={!!jd}>
        <summary>Sharpen with a job description <span className="muted">(optional)</span></summary>
        <textarea rows={6} value={jd} maxLength={20000} aria-label="Job description"
          placeholder="Paste a job post. Skills it repeats or lists under requirements count more."
          onChange={(e) => onJd(e.target.value)} />
        {jd && <div className="row"><span className="muted tiny">{jd.length.toLocaleString()} characters</span><Btn small kind="quiet" onClick={() => onJd("")}>Clear</Btn></div>}
      </details>

      {fit && (
        <section className="rr-fit" aria-label="Fit">
          <div className="rr-score">
            <div><strong>{fit.score}%</strong><span className="muted"> fit for {fit.label ?? roleLabel ?? "this job"}{jd.trim() && role ? " + this job" : ""}</span></div>
            {fit.potential > fit.score && <span className="pill ok" title="If you surface skills you already have proof for">up to {fit.potential}% with what you already have</span>}
          </div>
          <div className="rr-bar" aria-hidden="true"><i style={{ width: `${fit.score}%` }} /><b style={{ width: `${Math.max(0, fit.potential - fit.score)}%` }} /></div>
          {fit.covered.length > 0 && <p className="small"><span className="muted">Shows: </span>{fit.covered.map((s) => <span className="tag ok" key={s}>{s}</span>)}</p>}
          {fit.gaps.length > 0 && (
            <p className="small"><span className="muted">Not shown: </span>{fit.gaps.map((g) => (
              <span className={`tag ${g.provable ? "warn" : ""}`} key={g.skill}
                title={g.provable ? "You have proof for this in a project or skill that isn't on this resume" : "Nothing you have shows this. Don't add it: build it, or skip the job."}>
                {g.skill}{g.provable ? " · you have proof" : ""}</span>))}
            </p>
          )}
        </section>
      )}

      {lint.length > 0 && (
        <section className="coach-checks" aria-label="Checks">
          <h3 className="rr-h">Checks <span className="muted">{cuts.length > 0 && `${cuts.length} to cut · `}{fixes.length} to tighten · free, no AI</span></h3>
          <ul>
            {shown.map((f, i) => (
              <li key={i} className={`lint ${f.kind}`}>
                <span className="lint-kind">{f.kind === "cut" ? "Cut" : f.kind === "fix" ? "Fix" : "Tip"}</span>
                <span>{f.where && <strong>{f.where}{f.id && ` · bullet ${Number(f.id.split(".")[1]) + 1}`}: </strong>}{f.text}</span>
              </li>
            ))}
          </ul>
          {lint.length > 5 && <Btn small kind="quiet" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${lint.length}`}</Btn>}
        </section>
      )}

      <section className="coach-ai" aria-label="AI review">
        <div className="row wrap">
          <Btn kind="primary" onClick={runReview} disabled={busy}>{busy ? "Reviewing…" : review ? "↻ Review again" : "✨ Review with AI"}</Btn>
          <span className="muted tiny">One AI call. Suggests rewrites and cuts; anything that adds a number or a skill this entry doesn't show is thrown away before you see it. Tip: type <kbd>/</kbd> in any text field to ask AI about just that field.</span>
        </div>
        {err && <Callout tone="error" icon="⚠️">{err}{/Settings/.test(err) && <> <a href="/app/settings">Open Settings →</a></>}</Callout>}
        {review?.error && <Callout tone="error" icon="⚠️">{review.error}</Callout>}
        {review && !review.error && (
          <>
            {review.summary && <p className="coach-summary">{review.summary}</p>}
            {edits.map((e) => (
              <div className="ai-edit" key={e.id + e.old}>
                <p className="ai-old">{e.old.replace(/\*\*/g, "")}</p>
                <p className="ai-new">{e.new.replace(/\*\*/g, "")}</p>
                <div className="row"><span className="muted tiny grow">{e.why}</span>
                  <Btn small kind="primary" onClick={() => apply(e.id, e.old, e.new)}>Use this</Btn>
                  <Btn small kind="quiet" onClick={() => setDone(new Set([...done, e.id + e.old]))}>Skip</Btn></div>
              </div>
            ))}
            {reviewCuts.map((c) => (
              <div className="ai-edit cut" key={c.id + c.old}>
                <p className="ai-old">{c.old.replace(/\*\*/g, "")}</p>
                <div className="row"><span className="muted tiny grow">Cut: {c.why}</span>
                  <Btn small onClick={() => apply(c.id, c.old, null)}>Remove bullet</Btn>
                  <Btn small kind="quiet" onClick={() => setDone(new Set([...done, c.id + c.old]))}>Keep</Btn></div>
              </div>
            ))}
            {edits.length + reviewCuts.length === 0 && <p className="muted small">Nothing left from this review.</p>}
            <p className="muted tiny">{review.cached ? "Same resume as last time, so this is the saved review (no new AI call). " : ""}
              {review.dropped > 0 && `${review.dropped} suggestion(s) were thrown away for adding facts that aren't in your resume.`}</p>
          </>
        )}
      </section>
    </div>
  );
}
