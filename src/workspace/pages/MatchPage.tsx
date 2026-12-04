import { useEffect, useState } from "react";
import { api } from "../../admin/api";
import { useNav } from "../Workspace";
import { Btn, Callout, PageHeader } from "../ui";

interface Item { skill: string; weight: number; from?: string[] }
interface Result { score: number; potential: number; matched: Item[]; provable: Item[]; missing: Item[]; notes: string[]; jdSkills: number }

export function MatchPage() {
  const { go } = useNav();
  const [jd, setJd] = useState(() => sessionStorage.getItem("pf-match-jd") ?? "");
  const [versions, setVersions] = useState<{ id: string; title: string }[]>([]);
  const [versionId, setVersionId] = useState("");
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ id: string; title: string }[]>("/app/resume/versions").then(setVersions).catch(() => {}); }, []);

  const run = async () => {
    setBusy(true); setErr("");
    sessionStorage.setItem("pf-match-jd", jd);
    try { setRes(await api<Result>("/app/match", { method: "POST", json: { jobDescription: jd, versionId } })); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="page">
      <PageHeader icon="🎯" title="Job match" subtitle="Paste a job description. No AI here: a skills dictionary with synonyms, weighted by what the posting says is required." />
      <textarea className="il boxed jd" value={jd} onChange={(e) => setJd(e.target.value)} rows={9} placeholder="Paste the full job description…" aria-label="Job description" />
      <div className="row wrap">
        <select className="il boxed" value={versionId} onChange={(e) => setVersionId(e.target.value)} aria-label="Resume to compare">
          <option value="">Compare against: master resume</option>
          {versions.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
        </select>
        <Btn kind="primary" disabled={busy || jd.trim().length < 20} onClick={run}>{busy ? "Matching…" : "Match"}</Btn>
      </div>
      {err && <Callout tone="error" icon="⚠️">{err}</Callout>}
      {res && (
        <>
          <div className="score-card">
            <div className="ring" style={{ ["--p" as string]: res.score }} role="img" aria-label={`Match ${res.score} percent`}><span>{res.score}%</span></div>
            <div>
              <h2>{res.score >= 75 ? "Strong match" : res.score >= 50 ? "Decent match" : "Weak match"}</h2>
              <p className="muted">{res.jdSkills} skills found in the posting.{res.potential > res.score && <> You can honestly reach <strong>{res.potential}%</strong> using skills you already have proof for.</>}</p>
              <p className="muted small">A simulation, not the employer's real ATS. Use it to find gaps, not to chase 100%.</p>
            </div>
          </div>
          {res.notes.map((n) => <Callout key={n} icon="ℹ️">{n}</Callout>)}
          <div className="buckets">
            <Bucket title="On your resume" tone="ok" items={res.matched} />
            <Bucket title="You have proof — add it" tone="warn" items={res.provable} hint="Found in your projects, GitHub languages or profile skills, but not on this resume." />
            <Bucket title="Not in your evidence" tone="bad" items={res.missing} hint="Don't add these. Learn them, or decide the job isn't a fit." />
          </div>
          <div className="row"><Btn kind="primary" onClick={() => { sessionStorage.setItem("pf-jd", jd); go("tailor"); }}>✨ Tailor my resume for this job</Btn></div>
        </>
      )}
    </div>
  );
}

function Bucket({ title, items, tone, hint }: { title: string; items: Item[]; tone: "ok" | "warn" | "bad"; hint?: string }) {
  return (
    <section className={`bucket ${tone}`}>
      <h3>{title} <span>{items.length}</span></h3>
      {hint && <p className="muted small">{hint}</p>}
      <ul>{items.map((i) => (
        <li key={i.skill} title={i.from?.length ? `From: ${i.from.join(", ")}` : undefined}>
          {i.skill}{i.weight >= 1.5 && <em title="Required or repeated in the posting">req</em>}
          {i.from?.length ? <small>{i.from[0]}</small> : null}
        </li>
      ))}{!items.length && <li className="muted">—</li>}</ul>
    </section>
  );
}
