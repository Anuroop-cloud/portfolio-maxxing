import { useCallback, useState, type ReactNode } from "react";
import { api } from "./api";
import { AddFromContext, SchemaForm, type AddSource, type Json } from "./SchemaForm";
import { Status, fromError, type StatusState } from "./Status";
import { useLoad } from "./useLoad";
import { ResumeActions } from "./ResumeActions";
import { ResumePreview } from "./ResumePreview";
import type { Resume } from "../resume/types";

/** The master resume editor. The workspace passes `addFrom` (Profile items for the + Add pickers) and a
 *  `coach` slot; the editor itself stays as it was. */
export function ResumeTab({ addFrom, coach }: {
  addFrom?: (resume: Resume) => Record<string, AddSource>;
  coach?: (resume: Resume, set: (r: Resume) => void, pages: number) => ReactNode;
} = {}) {
  const [pages, setPages] = useState(1);
  const load = useCallback(async () => {
    const [resume, d] = await Promise.all([api<Resume>("/app/resume"), api<{ resume: Resume }>("/app/defaults")]);
    return { resume, defaults: d.resume };
  }, []);
  const { data, setData, error } = useLoad(load);
  const [status, setStatus] = useState<StatusState>({ kind: "idle" });
  const [dirty, setDirty] = useState(false);
  if (error) return <p className="adm-error">{error}</p>;
  if (!data) return <p className="adm-muted">Loading…</p>;
  const setResume = (r: Resume) => { setDirty(true); setData({ ...data, resume: r }); };

  const save = async () => {
    setStatus({ kind: "busy" });
    try { await api("/app/resume", { method: "PUT", json: data.resume }); setDirty(false); setStatus({ kind: "ok", text: "Master resume saved. AI tailoring now uses this version." }); }
    catch (e) { setStatus(fromError(e)); }
  };

  return (
    <div className="adm-page wide">
      <div className="adm-bar">
        <div><h1>Master resume</h1><p className="adm-muted">The source of truth. AI tailoring can only rephrase, reorder and drop what's here, never add.</p></div>
        <div className="adm-actions">
          <ResumeActions resume={data.resume} label="" />
          <button className="adm-primary" onClick={save} disabled={!dirty || status.kind === "busy"}>{dirty ? "Save" : "Saved"}</button>
        </div>
      </div>
      <Status s={status} />
      <div className="split">
        <div className="split-edit">
          {coach?.(data.resume, setResume, pages)}
          <AddFromContext.Provider value={addFrom?.(data.resume) ?? {}}>
            <SchemaForm value={data.resume as unknown as Json} defaults={data.defaults as unknown as Json}
                        onChange={(v) => setResume(v as unknown as Resume)} />
          </AddFromContext.Provider>
        </div>
        <div className="split-preview"><ResumePreview resume={data.resume} onPages={setPages} /></div>
      </div>
    </div>
  );
}
