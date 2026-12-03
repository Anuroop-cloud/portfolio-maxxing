import { useState } from "react";
import type { Resume } from "../resume/types";
import { downloadTex, openInOverleaf, safeFileName } from "./files";
import { PrintArea } from "./PrintArea";

/** Download PDF (browser print) · .tex · Open in Overleaf, for any resume (master, draft or version). */
export function ResumeActions({ resume, label }: { resume: Resume; label: string }) {
  const [printing, setPrinting] = useState(false);
  const [err, setErr] = useState("");
  const name = safeFileName(resume.header.name, "Resume", label);
  const run = (fn: () => Promise<void>) => { setErr(""); fn().catch((e) => setErr((e as Error).message)); };
  return (
    <div className="adm-actions">
      <button className="adm-primary" onClick={() => setPrinting(true)} title="Opens the print dialog: choose 'Save as PDF'">Download PDF</button>
      <button className="adm-ghost" onClick={() => run(() => downloadTex(resume, name))}>.tex</button>
      <button className="adm-ghost" onClick={() => run(() => openInOverleaf(resume, name))}>Open in Overleaf ↗</button>
      {err && <span className="adm-error">{err}</span>}
      {printing && <PrintArea resume={resume} fileName={name} onDone={() => setPrinting(false)} />}
    </div>
  );
}
