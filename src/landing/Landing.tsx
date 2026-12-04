import { useEffect, useState } from "react";
import "./landing.css";

/** Marketing page. Every claim on it is something the product actually does today. */
export function Landing() {
  const [name, setName] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    document.title = "Proofolio — your resume, with receipts";
    document.documentElement.removeAttribute("data-theme");
    fetch("/api/me", { credentials: "same-origin" }).then((r) => setSignedIn(r.ok)).catch(() => {});
  }, []);
  const claim = (e: React.FormEvent) => {
    e.preventDefault();
    location.href = `/signup${name ? `?u=${encodeURIComponent(name)}` : ""}`;
  };

  return (
    <div className="lp">
      <header className="lp-nav">
        <a className="lp-logo" href="/"><span className="lp-mark" aria-hidden="true" />proofolio</a>
        <nav aria-label="Main">
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#honest">Honesty</a>
        </nav>
        {signedIn
          ? <a className="lp-btn dark" href="/app">Open workspace →</a>
          : <div className="lp-nav-cta"><a href="/login">Sign in</a><a className="lp-btn dark" href="/signup">Get started</a></div>}
      </header>

      <section className="lp-hero">
        <div className="lp-hero-copy">
          <p className="lp-kicker">For students and engineers applying to tech jobs</p>
          <h1>Your resume,<br /><em>with receipts.</em></h1>
          <p className="lp-lede">
            Import your resume, LinkedIn and GitHub. Every project links to the work that proves it.
            Tailor to any job without inventing a thing, and know when a recruiter actually opens it.
          </p>
          <form className="lp-claim" onSubmit={claim}>
            <label htmlFor="claim"><span>proofolio.app/u/</span></label>
            <input id="claim" value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} placeholder="yourname" maxLength={30} autoComplete="off" />
            <button type="submit">Claim it →</button>
          </form>
          <p className="lp-fine">Free while in beta. AI features use your own Claude or OpenAI key.</p>
        </div>
        <Receipt />
      </section>

      <div className="lp-sources" aria-label="Import sources">
        <span>Imports from</span><b>Resume PDF</b><i>·</i><b>LinkedIn data export</b><i>·</i><b>GitHub</b><i>·</i><b>or a blank page</b>
      </div>

      <section className="lp-how" id="how">
        <h2 className="lp-h2">Three steps. <em>No keyword stuffing.</em></h2>
        <ol>
          <li><span>01</span><h3>Import what exists</h3><p>Your PDF is read in about a second, with rules and no AI. Your LinkedIn export, legally. Your repos, with the commits <em>you</em> wrote.</p></li>
          <li><span>02</span><h3>Shape it like a notebook</h3><p>Edit inline, drag projects into groups, pick a theme. It saves as you type. Publish when it's ready.</p></li>
          <li><span>03</span><h3>Apply with proof</h3><p>Match a job description, tailor honestly, send a tracked link per application.</p></li>
        </ol>
      </section>

      <section className="lp-bento" id="features">
        <article className="b-proof">
          <h3>Proof on every project</h3>
          <p>Commit counts are filtered to your own commits, even on team repos. Recruiters click through to the actual work.</p>
          <div className="mini-commits" aria-hidden="true">{Array.from({ length: 52 }, (_, i) => <i key={i} style={{ opacity: [0.15, 0.35, 0.6, 0.9][(i * 7 + (i % 5) * 3) % 4] }} />)}</div>
          <span className="tag">⎇ 412 commits by me ↗</span>
        </article>
        <article className="b-honest">
          <h3>Tailoring that can't lie</h3>
          <div className="diff" aria-hidden="true">
            <p className="keep">Built a <b>LangGraph</b> control plane with restart budgets</p>
            <p className="add">+ Prevented deadlocks via <b>wait-for graph</b> cycle detection</p>
            <p className="block">✗ Kubernetes — not in your evidence. Blocked.</p>
          </div>
          <p>Dates, titles and links are copied back from your master resume. New skills or employers block saving.</p>
        </article>
        <article className="b-match">
          <div className="ring" aria-hidden="true"><span>68%</span></div>
          <div><h3>Job match, explained</h3><p>Shows what's on your resume, what you <em>can</em> prove but left off, and what you lack.</p></div>
        </article>
        <article className="b-agent">
          <h3>An agent that notices</h3>
          <div className="notif" aria-hidden="true"><span>🚀</span><div><b>Swap MeetingMind for Agent-OS?</b><small>Agent-OS: 140 commits by you, live demo, pushed 2 days ago.</small></div></div>
          <p>When you ship something better, it suggests a resume update. You approve or dismiss.</p>
        </article>
        <article className="b-links">
          <h3>Know who opened it</h3>
          <ul aria-hidden="true">
            <li><b>Razorpay · SDE intern</b><span>opened 2h ago · 📱</span></li>
            <li><b>Zerodha · Backend</b><span>not yet</span></li>
            <li><b>Atlan · Platform</b><span>opened 3× · 💻</span></li>
          </ul>
          <p>A link per application. Bots and your own visits don't count. No IPs stored.</p>
        </article>
        <article className="b-themes">
          <h3>Six themes, one profile</h3>
          <div className="sw" aria-hidden="true"><i style={{ background: "#1b1a19" }} /><i style={{ background: "#f4f4f0", borderColor: "#111" }} /><i style={{ background: "#3f6b34" }} /><i style={{ background: "#121110" }} /><i style={{ background: "#08090a" }} /><i style={{ background: "#eee" }} /></div>
          <p>Switch designs without touching content.</p>
        </article>
      </section>

      <section className="lp-honest" id="honest">
        <p className="lp-kicker light">Why this exists</p>
        <h2>Most resume tools optimise for a score.<br /><em>We optimise for being believed.</em></h2>
        <div className="lp-cols">
          <p>Keyword stuffers push you towards a 100% match by adding skills you don't have. A recruiter notices in one interview question.</p>
          <p>Here, skills you lack are listed as gaps, not added. Skills you <em>can</em> prove are surfaced, with the link. Your resume gets shorter and harder to argue with.</p>
          <p>Your data stays yours: export or delete your account any time. AI calls use your own key, and keys are encrypted at rest.</p>
        </div>
      </section>

      <section className="lp-cta">
        <h2>Claim your link before someone with your name does.</h2>
        <a className="lp-btn" href="/signup">Create your page →</a>
      </section>

      <footer className="lp-foot">
        <span>© {new Date().getFullYear()} Proofolio</span>
        <span>Built by a student, for students.</span>
        <a href="/login">Sign in</a>
      </footer>
    </div>
  );
}

function Receipt() {
  const rows = [
    ["Multi-agent control plane", "412 commits"],
    ["Authorization DSL compiler", "188 commits"],
    ["Meeting intelligence API", "live demo"],
    ["Multi-tenant RBAC @ intern", "verified"],
  ];
  return (
    <div className="receipt" aria-label="Example: each claim with its proof">
      <div className="receipt-head"><b>PROOF OF WORK</b><span>No. 000417</span></div>
      <div className="receipt-sub">sample profile · backend &amp; ai</div>
      <div className="receipt-stamp" aria-hidden="true">EXAMPLE</div>
      <ul>
        {rows.map(([claim, proof]) => (
          <li key={claim}><span>{claim}</span><i aria-hidden="true" /><b>{proof} ✓</b></li>
        ))}
      </ul>
      <div className="receipt-total"><span>JOB MATCH</span><b>82%</b></div>
      <div className="receipt-gaps">GAPS: Kubernetes, Kafka — not claimed</div>
      <div className="receipt-bar" aria-hidden="true">{Array.from({ length: 38 }, (_, i) => <i key={i} style={{ width: [1, 2, 3, 1, 2][i % 5] }} />)}</div>
      <div className="receipt-foot">THANK YOU FOR NOT KEYWORD-STUFFING</div>
    </div>
  );
}
