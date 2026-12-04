import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../admin/api";
import { ResumePreview } from "../../admin/ResumePreview";
import { ResumeActions } from "../../admin/ResumeActions";
import type { Resume, ResumeProject } from "../../resume/types";
import { useNav } from "../Workspace";
import { Btn, Callout } from "../ui";

export interface RoleOption { id: string; label: string }
interface Version { id: string; title: string; company: string; role: string; jobDescription: string; resume: Resume }
interface FitProject { key: string; name: string; slug: string; onMaster: boolean; included: boolean; relevance: number; matched: string[]; commits: number }
interface Suggestion { kind: "add" | "swap" | "remove"; add?: string; remove?: string; text: string; why: string }
interface Fit {
  role: string; label?: string; score: number; potential: number; covered: string[]; provable: string[];
  gaps: { skill: string; weight: number; provable: boolean }[]; projects: FitProject[]; suggestions: Suggestion[];
}

const key = (name: string) => name.split(" — ")[0].toLowerCase().split(/\s+/).filter(Boolean).join(" ");

/** A child of the master resume, aimed at one kind of job. Everything on it comes from the master;
 *  the page only chooses, orders and explains. The fit numbers are computed on the server, no AI. */
export function RoleResumePage({ vid, roles }: { vid: string; roles: RoleOption[] }) {
  const { go, refreshResumes } = useNav();
  const [v, setV] = useState<Version | null>(null);
  const [master, setMaster] = useState<Resume | null>(null);
  const [fit, setFit] = useState<Fit | null>(null);
  const [err, setErr] = useState<{ text: string; details: string[] } | null>(null);
  const [saving, setSaving] = useState<"" | "saving" | "saved">("");
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<Version | null>(null);

  const loadFit = useCallback(() => api<Fit>(`/app/resume/versions/${vid}/fit`).then(setFit).catch(() => {}), [vid]);
  useEffect(() => {
    setV(null); setFit(null); setErr(null);
    Promise.all([api<Version>(`/app/resume/versions/${vid}`), api<Resume>("/app/resume")])
      .then(([ver, m]) => { setV(ver); latest.current = ver; setMaster(m); })
      .catch((e) => setErr({ text: (e as Error).message, details: [] }));
    void loadFit();
  }, [vid, loadFit]);

  const persist = useCallback(async (next: Version) => {
    setSaving("saving");
    try {
      await api(`/app/resume/versions/${vid}`, { method: "PUT", json: {
        title: next.title, company: next.company, jobDescription: next.jobDescription, role: next.role, resume: next.resume } });
      setSaving("saved"); setErr(null); void loadFit(); refreshResumes();
    } catch (e) {
      const ex = e as Error & { details?: string[] };
      setSaving(""); setErr({ text: ex.message, details: ex.details ?? [] });
    }
  }, [vid, loadFit, refreshResumes]);

  /** Apply a change now, save it shortly after (typing in the title shouldn't send 20 requests). */
  const change = (fn: (x: Version) => Version, delay = 500) => {
    if (!latest.current) return;
    const next = fn(latest.current);
    latest.current = next; setV(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist(next), delay);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (err && !v) return <div className="page"><Callout tone="error" icon="⚠️">{err.text}</Callout></div>;
  if (!v || !master) return <div className="page muted">Loading…</div>;
  const r = v.resume;

  const masterProject = (k: string) => master.projects.find((p) => key(p.name) === k);
  const setProjects = (projects: ResumeProject[]) => change((x) => ({ ...x, resume: { ...x.resume, projects } }), 0);
  const addProject = async (fp: FitProject, replaceKey?: string) => {
    let p = masterProject(fp.key);
    if (!p) {   // only in the portfolio: it goes onto the master resume first, so this stays a subset
      try {
        const res = await api<{ project: ResumeProject }>("/app/resume/master/projects", { method: "POST", json: { slug: fp.slug } });
        p = res.project;
        setMaster((m) => (m ? { ...m, projects: [...m.projects, res.project] } : m));
      } catch (e) { setErr({ text: (e as Error).message, details: [] }); return; }
    }
    const cur = latest.current!.resume.projects;
    if (replaceKey) setProjects(cur.map((x) => (key(x.name) === replaceKey ? p! : x)));
    else setProjects([...cur, p]);
  };
  const removeProject = (k: string) => setProjects(latest.current!.resume.projects.filter((x) => key(x.name) !== k));
  const move = (i: number, d: number) => {
    const ps = [...r.projects]; const j = i + d;
    if (j < 0 || j >= ps.length) return;
    [ps[i], ps[j]] = [ps[j], ps[i]]; setProjects(ps);
  };
  const byKey = Object.fromEntries((fit?.projects ?? []).map((p) => [p.key, p]));
  const applySuggestion = async (s: Suggestion) => {
    if (s.kind === "remove" && s.remove) removeProject(s.remove);
    else if (s.add && byKey[s.add]) await addProject(byKey[s.add], s.kind === "swap" ? s.remove : undefined);
  };

  const companies = new Set(r.experience.map((x) => x.company.toLowerCase()));
  const toggleExperience = (company: string, on: boolean) => change((x) => ({ ...x, resume: { ...x.resume,
    experience: master.experience.filter((e) => e.company.toLowerCase() === company.toLowerCase() ? on : companies.has(e.company.toLowerCase())) } }), 0);
  const sortSkills = async () => {
    try { const res = await api<{ resume: Resume }>(`/app/resume/versions/${vid}/sort-skills`, { method: "POST" });
      latest.current = { ...latest.current!, resume: res.resume }; setV(latest.current); void loadFit(); }
    catch (e) { setErr({ text: (e as Error).message, details: [] }); }
  };
  const remove = async () => {
    if (!confirm(`Delete "${v.title}"? Your master resume isn't affected.`)) return;
    await api(`/app/resume/versions/${vid}`, { method: "DELETE" }); refreshResumes(); go("resume");
  };

  const suggestions = (fit?.suggestions ?? []).filter((s) => !dismissed.has(s.text));
  const outside = (fit?.projects ?? []).filter((p) => !r.projects.some((x) => key(x.name) === p.key));
  const roleLabel = roles.find((x) => x.id === v.role)?.label;

  return (
    <div className="rr">
      <div className="rr-edit">
        <div className="rr-title">
          <span className="rr-icon" aria-hidden="true">{v.role ? "🎯" : "✨"}</span>
          <input className="rr-name" value={v.title} aria-label="Resume name" maxLength={160}
                 onChange={(e) => change((x) => ({ ...x, title: e.target.value || "Untitled" }), 700)} />
          <span className={`ws-save ${saving}`} role="status">{saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : ""}</span>
        </div>
        <p className="muted small">Built from your <a href="/app/resume" onClick={(e) => { e.preventDefault(); go("resume"); }}>master resume</a>. Pick, order and drop; nothing here can say more than the master does.</p>

        <div className="rr-roles" role="radiogroup" aria-label="Aimed at">
          {roles.map((o) => (
            <button key={o.id} role="radio" aria-checked={v.role === o.id} className={`chip-btn${v.role === o.id ? " on" : ""}`}
                    onClick={() => change((x) => ({ ...x, role: o.id }), 0)}>{o.label}</button>
          ))}
        </div>
        <details className="rr-jd" open={!!v.jobDescription}>
          <summary>Sharpen with a job description <span className="muted">(optional)</span></summary>
          <textarea className="il boxed" rows={5} value={v.jobDescription} maxLength={20000}
                    placeholder="Paste a job post. Its skills sharpen the role profile: what it asks for repeatedly or under 'requirements' counts more."
                    onChange={(e) => change((x) => ({ ...x, jobDescription: e.target.value }), 900)} />
        </details>

        {err && <Callout tone="error" icon="⚠️">{err.text}{err.details.length > 0 && <ul>{err.details.map((d) => <li key={d}>{d}</li>)}</ul>}</Callout>}

        {fit && fit.role !== "" && (
          <section className="block rr-fit" aria-label="Fit">
            <div className="rr-score">
              <div><strong>{fit.score}%</strong><span className="muted"> fit for {fit.label ?? roleLabel}{v.jobDescription.trim() ? " + this job" : ""}</span></div>
              {fit.potential > fit.score && <span className="pill ok" title="If you surface skills you already have proof for">up to {fit.potential}% with what you already have</span>}
            </div>
            <div className="rr-bar" aria-hidden="true"><i style={{ width: `${fit.score}%` }} /><b style={{ width: `${Math.max(0, fit.potential - fit.score)}%` }} /></div>
            {fit.covered.length > 0 && <p className="small"><span className="muted">Shows: </span>{fit.covered.map((s) => <span className="tag ok" key={s}>{s}</span>)}</p>}
            {fit.gaps.length > 0 && (
              <p className="small"><span className="muted">Not shown: </span>{fit.gaps.map((g) => (
                <span className={`tag ${g.provable ? "warn" : ""}`} key={g.skill} title={g.provable ? "You have proof for this somewhere: a project or skill not on this resume" : "Nothing you have shows this. Don't add it; build it or skip it."}>
                  {g.skill}{g.provable ? " · you have proof" : ""}
                </span>))}
              </p>
            )}
            <p className="muted tiny">Keyword-level, not semantic: "built a RAG pipeline" counts as RAG; "made search smarter" doesn't. Concrete bullets score better, and read better too.</p>
          </section>
        )}

        {suggestions.length > 0 && (
          <section className="block" aria-label="Suggestions">
            <h3 className="rr-h">Suggestions</h3>
            <ul className="rr-sugs">
              {suggestions.map((s) => (
                <li key={s.text} className={`rr-sug ${s.kind}`}>
                  <div className="grow"><strong>{s.text}</strong><small className="muted">{s.why}</small></div>
                  <Btn small kind={s.kind === "remove" ? "ghost" : "primary"} onClick={() => void applySuggestion(s)}>{s.kind === "remove" ? "Drop" : s.kind === "swap" ? "Swap" : "Add"}</Btn>
                  <Btn small kind="quiet" onClick={() => setDismissed(new Set([...dismissed, s.text]))}>Not now</Btn>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="block" aria-label="Projects">
          <h3 className="rr-h">Projects on this resume <span className="muted">{r.projects.length}</span></h3>
          {r.projects.length === 0 && <p className="muted small">None yet. Add from the list below.</p>}
          <ol className="rr-list">
            {r.projects.map((p, i) => {
              const f = byKey[key(p.name)];
              return (
                <li key={p.name}>
                  <Rel n={f?.relevance} />
                  <div className="grow"><strong>{p.name.split(" — ")[0]}</strong>{f && f.matched.length > 0 && <small className="muted"> {f.matched.slice(0, 4).join(" · ")}</small>}</div>
                  <button className="icon-btn" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button className="icon-btn" aria-label={`Move ${p.name} down`} disabled={i === r.projects.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => removeProject(key(p.name))}>✕</button>
                </li>
              );
            })}
          </ol>
          {outside.length > 0 && (
            <>
              <h4 className="rr-sub muted">Everything else you've built, most relevant first</h4>
              <ul className="rr-list out">
                {outside.map((p) => (
                  <li key={p.key}>
                    <Rel n={p.relevance} />
                    <div className="grow"><strong>{p.name}</strong>{!p.onMaster && <span className="pill">not on master yet</span>}
                      {p.matched.length > 0 && <small className="muted"> {p.matched.slice(0, 4).join(" · ")}</small>}</div>
                    <Btn small disabled={r.projects.length >= 12} onClick={() => void addProject(p)}>+ Add</Btn>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="block" aria-label="Experience">
          <h3 className="rr-h">Experience</h3>
          {master.experience.length === 0 && <p className="muted small">Your master resume has no experience entries.</p>}
          <ul className="rr-list">
            {master.experience.map((e) => (
              <li key={e.company}>
                <label className="row grow"><input type="checkbox" checked={companies.has(e.company.toLowerCase())}
                  onChange={(ev) => toggleExperience(e.company, ev.target.checked)} /><span><strong>{e.role}</strong> <span className="muted">· {e.company}</span></span></label>
              </li>
            ))}
          </ul>
        </section>

        <section className="rr-skills" aria-label="Skills">
          <div><h3 className="rr-h">Skills</h3><p className="muted small">Same skills as the master. Reorder so the ones this role scans for come first.</p></div>
          <Btn onClick={sortSkills} disabled={!v.role && !v.jobDescription.trim()}>Order for {roleLabel ?? "this job"}</Btn>
        </section>

        <div className="row wrap rr-foot">
          <div className="legacy rr-actions"><ResumeActions resume={r} label={v.title} /></div>
          <Btn kind="quiet" onClick={remove}>Delete this resume</Btn>
        </div>
      </div>
      <aside className="rr-preview" aria-label="Preview"><ResumePreview resume={r} /></aside>
    </div>
  );
}

function Rel({ n }: { n?: number }) {
  if (n == null) return <span className="rel" aria-hidden="true" />;
  const tone = n >= 60 ? "hi" : n >= 30 ? "mid" : "lo";
  return <span className={`rel ${tone}`} title={`${n}% relevant to this role`} aria-label={`${n}% relevant`}>{n}</span>;
}

/** /app/resumes/new: pick what kind of job this resume is for. */
export function NewResumePage({ roles }: { roles: RoleOption[] }) {
  const { go, refreshResumes } = useNav();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const create = async (o: RoleOption) => {
    setBusy(o.id); setErr("");
    try {
      const { id } = await api<{ id: string }>("/app/resume/versions/role", { method: "POST", json: { title: `${o.label} resume`, role: o.id } });
      refreshResumes(); go(`resumes/${id}`);
    } catch (e) { setErr((e as Error).message); setBusy(""); }
  };
  return (
    <div className="page">
      <h1 className="rr-newh">What kind of job is this resume for?</h1>
      <p className="muted">We'll start from your master resume, pick the projects that fit, and put the right skills first. You can change everything after.</p>
      {err && <Callout tone="error" icon="⚠️">{err}</Callout>}
      <div className="rr-pick">
        {roles.map((o) => (
          <button key={o.id} className="rr-card" disabled={!!busy} onClick={() => void create(o)}>
            <strong>{o.label}</strong><span className="muted">{busy === o.id ? "Building…" : "Start →"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
