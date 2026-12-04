import { useCallback, useState } from "react";
import { api } from "./api";
import { DiffView } from "./DiffView";
import { ResumeActions } from "./ResumeActions";
import { ResumePreview } from "./ResumePreview";
import { SchemaForm, type Json } from "./SchemaForm";
import { Status, fromError, type StatusState } from "./Status";
import { useLoad } from "./useLoad";
import type { Resume } from "../resume/types";

interface TailorResult { resume: Resume; notes: string; errors: string[]; warnings: string[] }
interface Turn { role: "user" | "assistant"; content: string }

export function TailorTab({ onSaved, initialJd = "" }: { onSaved: () => void; initialJd?: string }) {
  const load = useCallback(async () => {
    const [master, ai] = await Promise.all([api<Resume>("/app/resume"), api<{ hasKey: boolean; provider: string }>("/app/ai/settings")]);
    return { master, ai };
  }, []);
  const { data, error } = useLoad(load);

  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [jd, setJd] = useState(initialJd);
  const [instructions, setInstructions] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [result, setResult] = useState<TailorResult | null>(null);
  const [history, setHistory] = useState<Turn[]>([]);
  const [view, setView] = useState<"diff" | "preview" | "edit">("diff");
  const [status, setStatus] = useState<StatusState>({ kind: "idle" });

  if (error) return <p className="adm-error">{error}</p>;
  if (!data) return <p className="adm-muted">Loading…</p>;
  if (!data.ai.hasKey) return (
    <div className="adm-page"><h1>AI tailor</h1>
      <div className="adm-card"><p>Add your Claude or OpenAI API key in <a href="/app/settings">Settings</a> first. It's encrypted at rest and only used from the server.</p></div>
    </div>
  );

  const run = async (instr: string, refine: boolean) => {
    setStatus({ kind: "busy", text: "" });
    try {
      const r = await api<TailorResult>("/app/ai/tailor", { method: "POST", json: {
        jobDescription: jd, instructions: instr, draft: refine ? result?.resume : null, history: refine ? history : [],
      } });
      setResult(r);
      const turns: Turn[] = [{ role: "user", content: instr || "Tailor my resume to this job." }, { role: "assistant", content: r.notes || "Done." }];
      setHistory(refine ? [...history, ...turns].slice(-12) : turns);
      setFollowUp(""); setView("diff"); setStatus({ kind: "idle" });
    } catch (e) { setStatus(fromError(e)); }
  };

  const saveVersion = async () => {
    if (!result) return;
    setStatus({ kind: "busy" });
    try {
      await api("/app/resume/versions", { method: "POST", json: { title: title || "Untitled", company, jobDescription: jd, resume: result.resume } });
      onSaved();
    } catch (e) { setStatus(fromError(e)); }
  };

  const busy = status.kind === "busy";
  return (
    <div className="adm-page wide">
      <div className="adm-bar"><div><h1>AI tailor</h1>
        <p className="adm-muted">Paste a job description. The model may reorder, rephrase and drop, never invent. Dates, titles and links are pinned to your master resume.</p></div></div>

      <div className="tailor-inputs adm-card">
        <div className="sf-row2">
          <label className="sf-field"><span>Version name</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Backend Intern — Acme" /></label>
          <label className="sf-field"><span>Company</span><input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Acme" /></label>
        </div>
        <label className="sf-field"><span>Job description</span>
          <textarea rows={8} value={jd} onChange={(e) => setJd(e.target.value)} placeholder="Paste the full job posting…" /></label>
        <label className="sf-field"><span>Instructions (optional)</span>
          <input value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. lead with backend work, keep it to one page" /></label>
        <div className="adm-actions">
          <button className="adm-primary" disabled={busy || jd.trim().length < 20} onClick={() => run(instructions, false)}>
            {busy ? "Tailoring… (can take ~30s)" : result ? "Start over from master" : "Tailor resume"}
          </button>
        </div>
      </div>
      <Status s={status} />

      {result && (
        <>
          {result.notes && <div className="adm-card ai-notes"><b>What changed</b><p>{result.notes}</p></div>}
          {result.errors.length > 0 && <div className="adm-status error"><b>Blocked — not in your master resume:</b><ul>{result.errors.map((e) => <li key={e}>{e}</li>)}</ul>
            <p>Refine with “remove anything not in my master resume”, or edit the draft. If it's actually true, add it to your master first.</p></div>}
          {result.warnings.length > 0 && <div className="adm-status warn"><b>Check these:</b><ul>{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}

          <div className="adm-bar">
            <div className="seg" role="tablist">
              {(["diff", "preview", "edit"] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} className={view === v ? "on" : ""} onClick={() => setView(v)}>{v === "diff" ? "Changes" : v === "preview" ? "Preview" : "Edit draft"}</button>)}
            </div>
            <div className="adm-actions">
              <ResumeActions resume={result.resume} label={company || title} />
              <button className="adm-primary" disabled={busy || result.errors.length > 0} onClick={saveVersion}>Save as version</button>
            </div>
          </div>

          {view === "diff" && <DiffView master={data.master} draft={result.resume} />}
          {view === "preview" && <div className="adm-preview-narrow"><ResumePreview resume={result.resume} /></div>}
          {view === "edit" && <SchemaForm value={result.resume as unknown as Json} defaults={data.master as unknown as Json}
                                          onChange={(v) => setResult({ ...result, resume: v as unknown as Resume })} />}

          <form className="refine adm-card" onSubmit={(e) => { e.preventDefault(); if (followUp.trim()) run(followUp, true); }}>
            {history.length > 0 && <ol className="refine-log">{history.map((t, i) => <li key={i} className={t.role}>{t.content}</li>)}</ol>}
            <div className="sf-row">
              <input value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder="Refine: “shorter HealthSutra bullets”, “drop SurakshaAI”, “lead with BOSSman”…" />
              <button className="adm-primary" disabled={busy || !followUp.trim()}>Refine</button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
