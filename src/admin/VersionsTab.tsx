import { useCallback, useState } from "react";
import { api } from "./api";
import { ResumeActions } from "./ResumeActions";
import { ResumePreview } from "./ResumePreview";
import { useLoad } from "./useLoad";
import type { Resume } from "../resume/types";

interface Version { id: string; title: string; company: string; createdAt: string }
interface FullVersion extends Version { jobDescription: string; resume: Resume }

export function VersionsTab() {
  const load = useCallback(() => api<Version[]>("/admin/resume/versions"), []);
  const { data, error, reload } = useLoad(load);
  const [open, setOpen] = useState<FullVersion | null>(null);
  const [err, setErr] = useState("");

  const show = async (id: string) => { setErr(""); try { setOpen(await api<FullVersion>(`/admin/resume/versions/${id}`)); } catch (e) { setErr((e as Error).message); } };
  const remove = async (v: Version) => {
    if (!confirm(`Delete "${v.title}"? This can't be undone.`)) return;
    try { await api(`/admin/resume/versions/${v.id}`, { method: "DELETE" }); if (open?.id === v.id) setOpen(null); reload(); }
    catch (e) { setErr((e as Error).message); }
  };

  if (error) return <p className="adm-error">{error}</p>;
  if (!data) return <p className="adm-muted">Loading…</p>;
  return (
    <div className="adm-page wide">
      <div className="adm-bar"><div><h1>Versions</h1><p className="adm-muted">Every tailored resume you saved, so you know exactly what you sent where.</p></div></div>
      {err && <p className="adm-error">{err}</p>}
      {!data.length ? <div className="adm-card"><p>No versions yet. Create one in <a href="/admin/tailor">AI tailor</a>.</p></div> : (
        <div className="split">
          <ul className="ver-list">
            {data.map((v) => (
              <li key={v.id} className={open?.id === v.id ? "on" : ""}>
                <button className="ver-open" onClick={() => show(v.id)}>
                  <b>{v.title}</b><span>{v.company}</span><time>{new Date(v.createdAt).toLocaleString()}</time>
                </button>
                <button className="adm-ghost danger" onClick={() => remove(v)} aria-label={`Delete ${v.title}`}>Delete</button>
              </li>
            ))}
          </ul>
          <div className="split-preview">
            {open ? (
              <>
                <ResumeActions resume={open.resume} label={open.company || open.title} />
                {open.jobDescription && <details className="adm-card"><summary>Job description</summary><pre className="jd">{open.jobDescription}</pre></details>}
                <ResumePreview resume={open.resume} />
              </>
            ) : <p className="adm-muted">Select a version to preview it.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
