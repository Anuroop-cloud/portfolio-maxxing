import { useEffect, useRef, useState } from "react";
import { api } from "../../admin/api";
import { ResumePreview } from "../../admin/ResumePreview";
import type { Resume } from "../../resume/types";
import { useNav } from "../Workspace";
import { useStore } from "../store";
import { Btn, Callout, PageHeader, Toggle, relTime } from "../ui";

interface Parsed { resume: Resume; confidence: number; warnings: string[]; sections: Record<string, number>; files?: string[] }
interface Quota { remaining: number | null; resetAt: string }
interface ImportResult extends Quota { added: string[]; updated: string[]; skipped: { repo: string; reason: string }[]; stopped: string; suggestions: number }
interface Repo { fullName: string; name: string; description: string; url: string; language: string; stars: number; fork: boolean; private: boolean; pushedAt: string; imported: boolean; archived: boolean }

export function ImportsPage() {
  const params = new URLSearchParams(location.search);
  return (
    <div className="page">
      <PageHeader icon="📥" title="Import" subtitle="Bring in what already exists. Imports fill gaps and never overwrite what you've typed." />
      {params.get("github") === "connected" && <Callout tone="ok" icon="✓">GitHub connected. Imports now use your own 5,000-requests-an-hour quota, and your page can show your contribution graph. We only asked to read your public profile: we can't see private code or change anything.</Callout>}
      {params.get("github") === "error" && <Callout tone="error" icon="⚠️">GitHub connection didn't complete. Try again.</Callout>}
      <FileImport kind="pdf" />
      <FileImport kind="linkedin" />
      <GitHubImport />
    </div>
  );
}

function FileImport({ kind }: { kind: "pdf" | "linkedin" }) {
  const { reload } = useStore();
  const { refreshCounts } = useNav();
  const input = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [alsoProfile, setAlsoProfile] = useState(true);
  const pdf = kind === "pdf";

  const onFile = async (f: File) => {
    setErr(""); setDone(""); setParsed(null); setBusy(true);
    try { setParsed(await api<Parsed>(pdf ? "/app/import/resume-pdf" : "/app/import/linkedin", { method: "POST", body: f })); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const apply = async () => {
    if (!parsed) return;
    setBusy(true); setErr("");
    try {
      await api("/app/import/apply", { method: "POST", json: { resume: parsed.resume, mode, alsoProfile } });
      await reload(); refreshCounts();
      setDone(mode === "replace" ? "Your master resume was replaced." : "Merged: new entries were added, nothing you wrote was changed.");
      setParsed(null);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const pct = parsed ? Math.round(parsed.confidence * 100) : 0;

  return (
    <section className="block import">
      <div className="import-head">
        <span className="import-icon" aria-hidden="true">{pdf ? "📄" : "in"}</span>
        <div className="grow">
          <h2>{pdf ? "Resume PDF" : "LinkedIn export"}</h2>
          <p className="muted">{pdf
            ? "Text-based PDFs (Overleaf, Word, Docs). Parsed with rules, not AI: fast, free, private."
            : <>On a computer: LinkedIn → Me → Settings &amp; Privacy → Data privacy → <em>Get a copy of your data</em>. Tick Positions, Education, Skills, Profile and Projects; upload the ZIP LinkedIn emails you.</>}</p>
        </div>
        <input ref={input} type="file" hidden accept={pdf ? "application/pdf" : ".zip,application/zip"} onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        <Btn kind="primary" disabled={busy} onClick={() => input.current?.click()}>{busy && !parsed ? "Reading…" : pdf ? "Upload PDF" : "Upload ZIP"}</Btn>
      </div>
      {err && <Callout tone="error" icon="⚠️">{err}</Callout>}
      {done && <Callout tone="ok" icon="✓">{done}</Callout>}
      {parsed && (
        <div className="parsed">
          <div className="conf">
            <div className={`meter ${pct >= 85 ? "good" : pct >= 60 ? "mid" : "low"}`} role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Parse confidence">
              <span style={{ width: `${pct}%` }} /></div>
            <strong>{pct}% confidence</strong>
            <span className="muted">{Object.entries(parsed.sections).map(([k, v]) => `${v} ${k}`).join(" · ")}</span>
          </div>
          {parsed.warnings.map((w) => <Callout key={w} tone="warn" icon="⚠️">{w}</Callout>)}
          <details open><summary>Preview what was read</summary><ResumePreview resume={parsed.resume} /></details>
          <div className="row wrap">
            <div className="seg" role="radiogroup" aria-label="How to apply">
              <button role="radio" aria-checked={mode === "merge"} className={mode === "merge" ? "on" : ""} onClick={() => setMode("merge")}>Merge (add missing)</button>
              <button role="radio" aria-checked={mode === "replace"} className={mode === "replace" ? "on" : ""} onClick={() => setMode("replace")}>Replace resume</button>
            </div>
            <label className="row small"><Toggle checked={alsoProfile} onChange={setAlsoProfile} label="Also fill my public profile" /> Also fill my public profile</label>
            <Btn kind="primary" disabled={busy} onClick={apply}>Apply</Btn>
            <Btn kind="quiet" onClick={() => setParsed(null)}>Discard</Btn>
          </div>
        </div>
      )}
    </section>
  );
}

function GitHubImport() {
  const { me, refreshCounts } = useNav();
  const { site, reload } = useStore();
  const [cfg, setCfg] = useState<{ githubOAuth: boolean } | null>(null);
  const [username, setUsername] = useState(me.github.username || me.github.login || "");
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [showForks, setShowForks] = useState(false);
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error" | "warn"; text: string } | null>(null);
  const [quota, setQuota] = useState<Quota | null>(null);
  useEffect(() => { api<{ githubOAuth: boolean }>("/auth/config").then(setCfg).catch(() => {}); }, []);
  // Each new repo costs 3 GitHub requests; re-imports within a few hours are free (cached).
  const fresh = repos?.filter((r) => picked.has(r.fullName) && !r.imported).length ?? 0;
  const tooMany = quota?.remaining != null && fresh * 3 > quota.remaining;
  const resetTime = quota?.resetAt ? new Date(quota.resetAt + "Z").toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";

  const list = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ repos: Repo[] } & Quota>("/app/github/repos", { method: "POST", json: { username: username.trim() } });
      setRepos(r.repos); setQuota(r);
      setPicked(new Set(r.repos.filter((x) => !x.fork && !x.imported && !x.archived).slice(0, 6).map((x) => x.fullName)));
    } catch (e) { setMsg({ tone: "error", text: (e as Error).message }); } finally { setBusy(false); }
  };
  const doImport = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api<ImportResult>("/app/github/import", {
        method: "POST", json: { username: username.trim(), repos: [...picked].slice(0, 30), category } });
      await reload(); refreshCounts(); setQuota(r);
      const left = new Set(r.skipped.map((x) => x.repo));
      const at = r.resetAt ? new Date(r.resetAt + "Z").toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "later";
      const base = `Imported ${r.added.length} new, refreshed ${r.updated.length}.`;
      const tail = r.suggestions ? ` The agent has ${r.suggestions} new suggestion(s) in your Inbox.` : "";
      setMsg(r.stopped === "rate"
        ? { tone: "warn", text: `${base} GitHub's hourly limit ran out, so ${left.size} repo(s) are still ticked. Click Import again after ${at}${cfg?.githubOAuth && !me.github.connected ? ", or connect GitHub for a much bigger quota" : ""}. Nothing you imported was lost.${tail}` }
        : { tone: r.skipped.length ? "warn" : "ok", text: `${base}${r.skipped.length ? ` Skipped: ${r.skipped.map((x) => `${x.repo} (${x.reason})`).join(", ")}.` : ""}${tail}` });
      setRepos((rs) => rs?.map((x) => (picked.has(x.fullName) && !left.has(x.fullName) ? { ...x, imported: true } : x)) ?? null);
      setPicked(new Set([...picked].filter((x) => left.has(x))));
    } catch (e) { setMsg({ tone: "error", text: (e as Error).message }); } finally { setBusy(false); }
  };
  const resync = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ synced: number; created: number }>("/app/github/sync", { method: "POST" });
      await reload(); refreshCounts();
      setMsg({ tone: "ok", text: `Refreshed ${r.synced} project(s). ${r.created} new suggestion(s).` });
    } catch (e) { setMsg({ tone: "error", text: (e as Error).message }); } finally { setBusy(false); }
  };
  const shown = repos?.filter((r) => showForks || !r.fork) ?? [];

  return (
    <section className="block import">
      <div className="import-head">
        <span className="import-icon" aria-hidden="true">🐙</span>
        <div className="grow">
          <h2>GitHub</h2>
          <p className="muted">Each repo becomes a project with proof: commits <em>you</em> authored (not the team's), stars, languages, live link. Highlights come from the README's Features section.</p>
        </div>
      </div>
      <div className="row wrap">
        <form className="row" onSubmit={(e) => { e.preventDefault(); void list(); }}>
          <span className="muted">github.com/</span>
          <input className="il boxed" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" aria-label="GitHub username" />
          <Btn type="submit" disabled={busy || !username.trim()}>List repos</Btn>
        </form>
        {cfg?.githubOAuth && (me.github.connected
          ? <span className="pill ok">Connected as {me.github.login}</span>
          : <a className="btn sm" href="/api/app/github/connect">Connect GitHub (bigger quota + contribution graph)</a>)}
        {site?.content.projects.some((p) => p.source === "github") && <Btn small kind="quiet" disabled={busy} onClick={resync}>↻ Re-sync evidence</Btn>}
      </div>
      {msg && <Callout tone={msg.tone} icon={msg.tone === "ok" ? "✓" : "⚠️"}>{msg.text}</Callout>}
      {quota?.remaining != null && (
        <p className={`small ${tooMany ? "warn-text" : "muted"}`}>
          GitHub requests left this hour: <strong>{quota.remaining}</strong>{resetTime && ` (refills at ${resetTime})`}.
          {tooMany ? ` ${fresh} new repos need about ${fresh * 3}, so only the first ${Math.floor(quota.remaining / 3)} will import now. The rest stay ticked for next time.` : ""}
        </p>
      )}
      {repos && (
        <>
          <div className="row wrap small">
            <label className="row"><input type="checkbox" checked={showForks} onChange={(e) => setShowForks(e.target.checked)} /> Show forks</label>
            <span className="muted">{picked.size} selected</span>
            <select className="il boxed" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Put imported projects in group">
              <option value="">No group</option>{site?.content.categories.map((k) => <option key={k}>{k}</option>)}
            </select>
            <Btn kind="primary" disabled={busy || picked.size === 0} onClick={doImport}>{busy ? "Importing…" : `Import ${picked.size}`}</Btn>
          </div>
          <ul className="repo-list">
            {shown.map((r) => (
              <li key={r.fullName} className={r.imported ? "imported" : ""}>
                <label>
                  <input type="checkbox" checked={picked.has(r.fullName)} onChange={(e) => {
                    const next = new Set(picked); if (e.target.checked) next.add(r.fullName); else next.delete(r.fullName); setPicked(next);
                  }} />
                  <span className="grow">
                    <strong>{r.name}</strong>{r.private && <span className="pill">private</span>}{r.fork && <span className="pill">fork</span>}{r.imported && <span className="pill ok">imported</span>}
                    <small>{r.description || <em className="muted">No description</em>}</small>
                  </span>
                  <span className="repo-meta">{r.language}{r.stars > 0 && ` · ★ ${r.stars}`}{r.pushedAt && ` · ${relTime(r.pushedAt)}`}</span>
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="muted">No public repos.</li>}
          </ul>
        </>
      )}
    </section>
  );
}
