import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../admin/api";
import { ResumePreview } from "../../admin/ResumePreview";
import { ResumeActions } from "../../admin/ResumeActions";
import type { Resume, ResumeExperience, ResumeProject } from "../../resume/types";
import type { SiteSettings } from "../../content/types";
import { markOwn } from "../../resume/own";
import { useNav } from "../Workspace";
import { BulletList, Btn, Callout } from "../ui";
import { Coach, type Fit, type FitProject, type RoleOption, type Suggestion } from "../Coach";

export type { RoleOption };
interface Version { id: string; title: string; company: string; role: string; jobDescription: string; resume: Resume }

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
  const [pages, setPages] = useState(1);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [profile, setProfile] = useState<{ projects: Record<string, string[]>; experience: Record<string, string[]> }>({ projects: {}, experience: {} });
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<Version | null>(null);

  useEffect(() => {
    setV(null); setFit(null); setErr(null);
    Promise.all([api<Version>(`/app/resume/versions/${vid}`), api<Resume>("/app/resume")])
      .then(([ver, m]) => { setV(ver); latest.current = ver; setMaster(m); })
      .catch((e) => setErr({ text: (e as Error).message, details: [] }));
    // Profile highlights, offered as extra bullets you can pull in while editing an entry
    api<SiteSettings>("/app/site").then((site) => setProfile({
      projects: Object.fromEntries(site.content.projects.map((p) => [key(p.title), p.highlights])),
      experience: Object.fromEntries(site.content.experience.map((x) => [x.id || x.company.toLowerCase(), x.highlights])),
    })).catch(() => { /* optional extras only */ });
  }, [vid]);

  const persist = useCallback(async (next: Version) => {
    setSaving("saving");
    try {
      const res = await api<{ resume: Resume }>(`/app/resume/versions/${vid}`, { method: "PUT", json: {
        title: next.title, company: next.company, jobDescription: next.jobDescription, role: next.role, resume: next.resume } });
      // The server's copy has linked fields read from the master; take it unless you've typed since.
      if (latest.current === next) { latest.current = { ...next, resume: res.resume }; setV(latest.current); }
      setSaving("saved"); setErr(null); refreshResumes();
    } catch (e) {
      const ex = e as Error & { details?: string[] };
      setSaving(""); setErr({ text: ex.message, details: ex.details ?? [] });
    }
  }, [vid, refreshResumes]);

  /** Apply a change now, save it shortly after (typing in the title shouldn't send 20 requests). */
  const change = (fn: (x: Version) => Version, delay = 500) => {
    if (!latest.current) return;
    const raw = fn(latest.current);
    const next = raw.resume === latest.current.resume ? raw : { ...raw, resume: markOwn(latest.current.resume, raw.resume) };
    latest.current = next; setV(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist(next), delay);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (err && !v) return <div className="page"><Callout tone="error" icon="⚠️">{err.text}</Callout></div>;
  if (!v || !master) return <div className="page muted">Loading…</div>;
  const r = v.resume;

  const setProjects = (projects: ResumeProject[]) => change((x) => ({ ...x, resume: { ...x.resume, projects } }), 0);
  const addProject = async (fp: FitProject, replaceKey?: string) => {
    // Always ask the server: it adds the project to the master if missing, and fills in highlights if the
    // master's copy was made before you wrote any. The local master copy can be stale.
    let p: ResumeProject;
    try {
      const res = await api<{ project: ResumeProject }>("/app/resume/master/projects", { method: "POST", json: { slug: fp.slug } });
      p = res.project;
      setMaster((m) => (m ? { ...m, projects: m.projects.some((x) => key(x.name) === fp.key)
        ? m.projects.map((x) => (key(x.name) === fp.key ? res.project : x)) : [...m.projects, res.project] } : m));
    } catch (e) { setErr({ text: (e as Error).message, details: [] }); return; }
    const cur = latest.current!.resume.projects;
    const copy = { ...p, own: [] };   // a fresh link to the master entry
    if (replaceKey) setProjects(cur.map((x) => (key(x.name) === replaceKey ? copy : x)));
    else setProjects([...cur, copy]);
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

  // Keeps your edited copy of each entry; only the one you toggle comes from (or goes back to) the master.
  const same = (a: ResumeExperience, b: ResumeExperience) => (a.ref && b.ref ? a.ref === b.ref : a.company.toLowerCase() === b.company.toLowerCase());
  const toggleExperience = (m0: ResumeExperience, on: boolean) => change((x) => {
    const cur = x.resume.experience;
    const experience = master.experience.flatMap((m) => {
      const mine = cur.find((c) => same(c, m));
      if (same(m, m0)) return on ? [mine ?? { ...m, own: [] }] : [];
      return mine ? [mine] : [];
    });
    return { ...x, resume: { ...x.resume, experience } };
  }, 0);
  const editProject = (k: string, patch: Partial<ResumeProject>) => change((x) => ({ ...x, resume: { ...x.resume,
    projects: x.resume.projects.map((p) => (key(p.name) === k ? { ...p, ...patch } : p)) } }), 700);
  const editExperience = (m0: ResumeExperience, patch: Partial<ResumeExperience>) => change((x) => ({ ...x, resume: { ...x.resume,
    experience: x.resume.experience.map((e) => (same(e, m0) ? { ...e, ...patch } : e)) } }), 700);
  const toggleOpen = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const sortSkills = async () => {
    try { const res = await api<{ resume: Resume }>(`/app/resume/versions/${vid}/sort-skills`, { method: "POST" });
      latest.current = { ...latest.current!, resume: res.resume }; setV(latest.current); }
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

        {err && <Callout tone="error" icon="⚠️">{err.text}{err.details.length > 0 && <ul>{err.details.map((d) => <li key={d}>{d}</li>)}</ul>}</Callout>}

        <Coach resume={r} pages={pages} roles={roles} role={v.role} jd={v.jobDescription} onFit={setFit}
          onRole={(id) => change((x) => ({ ...x, role: id }), 0)}
          onJd={(t) => change((x) => ({ ...x, jobDescription: t }), 900)}
          onChange={(next) => change((x) => ({ ...x, resume: next }), 0)} />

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
              const k = key(p.name);
              const f = byKey[k];
              const m = master.projects.find((x) => key(x.name) === k);
              const id = `p:${k}`;
              const title = p.name.split(" — ")[0];
              return (
                <li key={p.name} className={open.has(id) ? "is-open" : ""}>
                  <div className="rr-row">
                    <button className="icon-btn chev" aria-expanded={open.has(id)} aria-label={`Edit ${title}`} onClick={() => toggleOpen(id)}>{open.has(id) ? "▾" : "▸"}</button>
                    <Rel n={f?.relevance} />
                    <div className="grow"><strong>{title}</strong>{(p.own?.length ?? 0) > 0 && <span className="pill" title={`Changed here: ${p.own!.join(", ")}`}>edited here</span>}
                      {f && f.matched.length > 0 && <small className="muted"> {f.matched.slice(0, 4).join(" · ")}</small>}</div>
                    <button className="icon-btn" aria-label={`Move ${title} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button className="icon-btn" aria-label={`Move ${title} down`} disabled={i === r.projects.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button className="icon-btn" aria-label={`Remove ${title}`} onClick={() => removeProject(k)}>✕</button>
                  </div>
                  {open.has(id) && (
                    <EntryEditor
                      fields={[
                        { label: "Subtitle", value: p.name.split(" — ").slice(1).join(" — "), max: 150,
                          set: (t) => editProject(k, { name: t.trim() ? `${title} — ${t}` : title }) },
                        { label: "Stack", value: p.stack, max: 200, set: (t) => editProject(k, { stack: t }) },
                        { label: "Link", value: p.link, max: 500, set: (t) => editProject(k, { link: t }) },
                      ]}
                      bullets={p.bullets} max={8} onBullets={(b) => editProject(k, { bullets: b })}
                      extras={[...(m?.bullets ?? []), ...(profile.projects[k] ?? [])]}
                      onReset={m && (p.own?.length ?? 0) > 0 ? () => editProject(k, { name: m.name, stack: m.stack, link: m.link, bullets: m.bullets, own: [] }) : undefined} />
                  )}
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
          <p className="muted small">Tick what goes on this resume. ▸ opens an entry to change it here only. Anything you don't change keeps following your master resume and Profile.</p>
          {master.experience.length === 0 && <p className="muted small">Your master resume has no experience entries.</p>}
          <ul className="rr-list">
            {master.experience.map((e) => {
              const lc = e.ref || e.company.toLowerCase();
              const mine = r.experience.find((x) => same(x, e));
              const id = `e:${lc}`;
              return (
                <li key={lc} className={open.has(id) ? "is-open" : ""}>
                  <div className="rr-row">
                    <button className="icon-btn chev" aria-expanded={open.has(id)} aria-label={`Edit ${e.company}`} disabled={!mine}
                      title={mine ? undefined : "Tick it first to put it on this resume"} onClick={() => toggleOpen(id)}>{open.has(id) && mine ? "▾" : "▸"}</button>
                    <label className="row grow"><input type="checkbox" checked={!!mine}
                      onChange={(ev) => toggleExperience(e, ev.target.checked)} />
                      <span><strong>{mine?.role || e.role}</strong> <span className="muted">· {e.company}</span>{(mine?.own?.length ?? 0) > 0 && <span className="pill" title={`Changed here: ${mine!.own!.join(", ")}`}>edited here</span>}</span></label>
                  </div>
                  {open.has(id) && mine && (
                    <EntryEditor
                      fields={[
                        { label: "Title", value: mine.role, max: 120, set: (t) => editExperience(e, { role: t }) },
                        { label: "Location", value: mine.location, max: 120, set: (t) => editExperience(e, { location: t }) },
                        { label: "Start", value: mine.start, max: 40, set: (t) => editExperience(e, { start: t }), half: true },
                        { label: "End", value: mine.end, max: 40, set: (t) => editExperience(e, { end: t }), half: true },
                      ]}
                      bullets={mine.bullets} max={8} onBullets={(b) => editExperience(e, { bullets: b })}
                      extras={[...e.bullets, ...(profile.experience[lc] ?? [])]}
                      onReset={(mine.own?.length ?? 0) > 0 ? () => editExperience(e, { role: e.role, location: e.location, start: e.start, end: e.end, bullets: e.bullets, own: [] }) : undefined} />
                  )}
                </li>
              );
            })}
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
      <aside className="rr-preview" aria-label="Preview"><ResumePreview resume={r} onPages={setPages} editSkills={false}
        onEdit={(next) => change((x) => ({ ...x, resume: next }), 600)} /></aside>
    </div>
  );
}


/** Edit one entry for this resume only. Bullets you've written elsewhere (master, Profile) that aren't
 *  used here are one click away, so rewording starts from true material instead of a blank box. */
function EntryEditor({ fields, bullets, max, onBullets, extras, onReset }: {
  fields: { label: string; value: string; max: number; set: (t: string) => void; half?: boolean }[];
  bullets: string[]; max: number; onBullets: (b: string[]) => void; extras: string[]; onReset?: () => void;
}) {
  const unused = [...new Set(extras)].filter((x) => x.trim() && !bullets.includes(x));
  return (
    <div className="rr-entry">
      <div className="rr-fields">{fields.map((f) => (
        <label key={f.label} className={`rr-field${f.half ? " half" : ""}`}><span className="muted small">{f.label}</span>
          <input value={f.value} maxLength={f.max} onChange={(e) => f.set(e.target.value)} /></label>
      ))}</div>
      <BulletList value={bullets} onChange={(b) => onBullets(b.slice(0, max))} label="Bullets" />
      {unused.length > 0 && (
        <div className="rr-extras"><span className="muted small">Also true, from your master and Profile. Click to add:</span>
          {unused.map((x) => (
            <button key={x} className="rr-chip" disabled={bullets.length >= max} onClick={() => onBullets([...bullets.filter(Boolean), x].slice(0, max))}>+ {x}</button>
          ))}
        </div>
      )}
      {onReset && <div><Btn small kind="quiet" onClick={onReset}>Reset to master</Btn></div>}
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
