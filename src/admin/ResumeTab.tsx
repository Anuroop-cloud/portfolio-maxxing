import { useCallback, useState } from "react";
import { api } from "./api";
import { SchemaForm, type Json } from "./SchemaForm";
import { Status, fromError, type StatusState } from "./Status";
import { useLoad } from "./useLoad";
import { ResumeActions } from "./ResumeActions";
import { ResumePreview } from "./ResumePreview";
import type { Resume } from "../resume/types";

export function ResumeTab() {
  const load = useCallback(async () => {
    const [resume, d] = await Promise.all([api<Resume>("/admin/resume"), api<{ resume: Resume }>("/admin/defaults")]);
    return { resume, defaults: d.resume };
  }, []);
  const { data, setData, error } = useLoad(load);
  const [status, setStatus] = useState<StatusState>({ kind: "idle" });
  const [dirty, setDirty] = useState(false);
  if (error) return <p className="adm-error">{error}</p>;
  if (!data) return <p className="adm-muted">Loading…</p>;

  const save = async () => {
    setStatus({ kind: "busy" });
    try { await api("/admin/resume", { method: "PUT", json: data.resume }); setDirty(false); setStatus({ kind: "ok", text: "Master resume saved. AI tailoring now uses this version." }); }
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
        <SchemaForm value={data.resume as unknown as Json} defaults={data.defaults as unknown as Json}
                    onChange={(v) => { setDirty(true); setData({ ...data, resume: v as unknown as Resume }); }} />
        <div className="split-preview"><ResumePreview resume={data.resume} /></div>
      </div>
    </div>
  );
}
