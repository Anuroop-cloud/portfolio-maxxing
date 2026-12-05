import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import { AddFromContext, SchemaForm, type AddSource, type Json } from "./SchemaForm";
import { Status, fromError, type StatusState } from "./Status";
import { useLoad } from "./useLoad";
import { ResumeActions } from "./ResumeActions";
import { ResumePreview } from "./ResumePreview";
import type { Resume } from "../resume/types";
import { markOwn } from "../resume/own";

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
  const [saving, setSaving] = useState<"" | "saving" | "saved">("");
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<Resume | null>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (data && !latest.current) latest.current = data.resume;

  // Autosave. The server answers with the resume as stored (linked fields read from Profile, `own`
  // recomputed); it replaces ours only if you haven't typed since, so it never jumps under the caret.
  const persist = async (sent: Resume) => {
    setSaving("saving");
    try {
      const res = await api<{ resume: Resume }>("/app/resume", { method: "PUT", json: sent });
      if (latest.current === sent) { latest.current = res.resume; setData((d) => (d ? { ...d, resume: res.resume } : d)); }
      setSaving("saved"); setStatus({ kind: "idle" });
    } catch (e) { setSaving(""); setStatus(fromError(e)); }
  };
  if (error) return <p className="adm-error">{error}</p>;
  if (!data) return <p className="adm-muted">Loading…</p>;
  const setResume = (r: Resume) => {
    const next = markOwn(latest.current ?? data.resume, r);
    latest.current = next; setData({ ...data, resume: next });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist(next), 800);
  };

  return (
    <div className="adm-page wide">
      <div className="adm-bar">
        <div><h1>Master resume</h1><p className="adm-muted">Everything true, in one place. Entries come from Profile and stay linked: change a date or link there and it changes here. Anything you reword here stays yours.</p></div>
        <div className="adm-actions">
          <span className={`ws-save ${saving}`} role="status">{saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : ""}</span>
          <ResumeActions resume={data.resume} label="" />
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
        <div className="split-preview"><ResumePreview resume={data.resume} onPages={setPages} onEdit={setResume} /></div>
      </div>
    </div>
  );
}
