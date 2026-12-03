import { useEffect, useState } from "react";
import defaultResume from "../../shared/resume.json";
import { ResumeDocument } from "./ResumeDocument";
import type { Resume } from "./types";
import "./resume-page.css";

/** Public /resume: the master resume as a printable page (phone number omitted by the API). */
export function ResumePage() {
  const [resume, setResume] = useState<Resume | null>(null);
  useEffect(() => {
    document.title = "Resume";
    fetch("/api/resume").then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setResume)
      .catch(() => setResume({ ...(defaultResume as Resume), header: { ...(defaultResume as Resume).header, phone: "" } }));
  }, []);
  useEffect(() => {
    if (resume && new URLSearchParams(location.search).has("print")) setTimeout(() => window.print(), 400);
  }, [resume]);
  if (!resume) return null;
  return (
    <div className="rp-wrap">
      <div className="rp-bar no-print">
        <a href="/">← Back to site</a>
        <button onClick={() => window.print()}>Download PDF</button>
      </div>
      <div className="rp-sheet"><ResumeDocument resume={resume} /></div>
    </div>
  );
}
