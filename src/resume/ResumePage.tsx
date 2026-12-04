import { useEffect, useState } from "react";
import { ResumeDocument } from "./ResumeDocument";
import type { Resume } from "./types";
import "./resume-page.css";

type Source = { kind: "public"; username: string } | { kind: "link"; token: string };

/** /u/:username/resume (published master, no phone) and /r/:token (tracked link, counted as a view). */
export function ResumePage({ source }: { source: Source }) {
  const [resume, setResume] = useState<Resume | null>(null);
  const [missing, setMissing] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  useEffect(() => {
    const url = source.kind === "public" ? `/api/public/u/${encodeURIComponent(source.username)}/resume` : `/api/r/${encodeURIComponent(source.token)}`;
    fetch(url, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        const r: Resume = source.kind === "link" ? d.resume : d;
        if (source.kind === "link") setIsOwner(!!d.isOwner);
        document.title = `${r.header.name} — Resume`;
        setResume(r);
      })
      .catch(() => setMissing(true));
  }, [source.kind, source.kind === "public" ? source.username : source.token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (resume && new URLSearchParams(location.search).has("print")) setTimeout(() => window.print(), 400);
  }, [resume]);
  if (missing) return (
    <div className="rp-wrap"><div className="rp-missing"><h1>Resume not found</h1><p>The link is wrong, was turned off, or the profile isn't published.</p><a href="/">Home</a></div></div>
  );
  if (!resume) return null;
  return (
    <div className="rp-wrap">
      <div className="rp-bar no-print">
        {source.kind === "public" ? <a href={`/u/${source.username}`}>← Portfolio</a> : <span>{isOwner ? "Your tracked link (your own visits aren't counted)" : ""}</span>}
        <button onClick={() => window.print()}>Download PDF</button>
      </div>
      <div className="rp-sheet"><ResumeDocument resume={resume} /></div>
    </div>
  );
}
