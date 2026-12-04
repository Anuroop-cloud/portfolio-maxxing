import { useEffect, useState } from "react";
import { api } from "../../admin/api";
import { useNav } from "../Workspace";
import { Btn, Callout, PageHeader } from "../ui";

interface Overview {
  checklist: Record<"username" | "resume" | "github" | "profile" | "projects" | "published", boolean>;
  counts: { projects: number; experience: number; versions: number; links: number; inbox: number };
  views: number; published: boolean;
}

const STEPS: { key: keyof Overview["checklist"]; title: string; body: string; to: string; cta: string }[] = [
  { key: "resume", title: "Import your resume", body: "PDF or LinkedIn export. Parsed on our server without AI, in about a second.", to: "imports", cta: "Import" },
  { key: "github", title: "Pull in your GitHub", body: "Each repo becomes a project with proof: your own commits, stars, live demo.", to: "imports", cta: "Connect" },
  { key: "profile", title: "Write your headline and summary", body: "Two lines a recruiter reads first.", to: "profile", cta: "Edit" },
  { key: "projects", title: "Have at least two projects", body: "Group them into categories on the board.", to: "projects", cta: "Projects" },
  { key: "published", title: "Publish your page", body: "Pick a theme and go live at your username.", to: "appearance", cta: "Publish" },
];

export function HomePage() {
  const { me, go } = useNav();
  const [o, setO] = useState<Overview | null>(null);
  useEffect(() => { api<Overview>("/app/overview").then(setO).catch(() => {}); }, []);
  const done = o ? STEPS.filter((s) => o.checklist[s.key]).length : 0;
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return (
    <div className="page">
      <PageHeader icon="🏠" title={`${hello}${me.name ? `, ${me.name.split(" ")[0]}` : ""}`}
        subtitle="Your profile, your proof, your applications — in one place." />
      {o && done < STEPS.length && (
        <section className="block">
          <div className="block-head"><h2>Getting started</h2><span className="muted">{done} of {STEPS.length}</span></div>
          <div className="progress" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={STEPS.length}><span style={{ width: `${(done / STEPS.length) * 100}%` }} /></div>
          <ol className="checklist">
            {STEPS.map((s) => (
              <li key={s.key} className={o.checklist[s.key] ? "done" : ""}>
                <span className="check" aria-hidden="true">{o.checklist[s.key] ? "✓" : ""}</span>
                <div><strong>{s.title}</strong><p>{s.body}</p></div>
                {!o.checklist[s.key] && <Btn small onClick={() => go(s.to)}>{s.cta}</Btn>}
              </li>
            ))}
          </ol>
        </section>
      )}
      {o && (
        <div className="stat-grid">
          <button className="stat" onClick={() => go("inbox")}><span className="stat-n">{o.counts.inbox}</span><span>suggestions waiting</span></button>
          <button className="stat" onClick={() => go("links")}><span className="stat-n">{o.views}</span><span>resume opens via tracked links</span></button>
          <button className="stat" onClick={() => go("projects")}><span className="stat-n">{o.counts.projects}</span><span>projects</span></button>
          <button className="stat" onClick={() => go("resumes/new")}><span className="stat-n">{o.counts.versions}</span><span>role &amp; tailored resumes</span></button>
        </div>
      )}
      <section className="block">
        <h2>Applying somewhere?</h2>
        <div className="flow">
          <button onClick={() => go("match")}><span>🎯</span><strong>1 · Match</strong><small>Paste the job. See what you have, what you can prove, what you lack.</small></button>
          <button onClick={() => go("tailor")}><span>✨</span><strong>2 · Tailor</strong><small>AI rewrites from your master resume. It can't invent facts.</small></button>
          <button onClick={() => go("links")}><span>🔗</span><strong>3 · Send a tracked link</strong><small>Know when the recruiter opens it.</small></button>
        </div>
      </section>
      {o?.published && <Callout icon="🌐">Your page is live at <a href={`/u/${me.username}`} target="_blank" rel="noopener">/u/{me.username}</a>.</Callout>}
    </div>
  );
}
