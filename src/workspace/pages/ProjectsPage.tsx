import { useEffect, useState } from "react";
import { api } from "../../admin/api";
import type { Project } from "../../content/types";
import type { Resume } from "../../resume/types";
import { useNav } from "../Workspace";
import { removeAt, setAt, useStore } from "../store";
import { BulletList, Btn, Callout, Empty, InlineText, PageHeader, Prop, RichPreview, TagInput, Toggle, relTime } from "../ui";

const MASTER = "Master";   // not a real group: the board column that shows every project

function newProject(taken: Set<string>, category: string): Project {
  let slug = "untitled", i = 2;
  while (taken.has(slug)) slug = `untitled-${i++}`;
  return { slug, title: "", tagline: "", stack: [], highlights: [], role: "", repo: "", live: "",
    media: { kind: "video", src: "", poster: "", alt: "" }, featured: true, category, groups: category ? [category] : [], hidden: false, evidence: [], source: "manual",
    signals: { commits: 0, stars: 0, pushedAt: "", languages: [], syncedAt: "" } };
}

export function ProjectsPage({ slug }: { slug: string }) {
  const { site } = useStore();
  if (!site) return <p className="muted page">Loading…</p>;
  if (slug) return <ProjectDetail slug={slug} />;
  return <ProjectsBoard />;
}

const groupsOf = (p: Project) => (p.groups?.length ? p.groups : p.category ? [p.category] : []);
const withGroups = (p: Project, groups: string[]): Project => ({ ...p, groups, category: groups[0] ?? "" });

function ProjectsBoard() {
  const { site, updateContent } = useStore();
  const { go } = useNav();
  const [view, setView] = useState<"board" | "table">("board");
  const [newCat, setNewCat] = useState("");
  const [dragging, setDragging] = useState<{ slug: string; from: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ slug: string; col: string } | null>(null);
  const c = site!.content;

  useEffect(() => {   // close the ⋯ menu on outside click / Escape
    if (!menu) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.(".card-menu, .card-dots")) setMenu(null); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [menu]);

  const setProject = (slug: string, fn: (p: Project) => Project) =>
    updateContent((x) => ({ ...x, projects: x.projects.map((p) => (p.slug === slug ? fn(p) : p)) }));
  const add = (group = "") => {
    const p = newProject(new Set(c.projects.map((x) => x.slug)), group);
    updateContent((x) => ({ ...x, projects: [...x.projects, withGroups(p, group ? [group] : [])] }));
    go(`projects/${p.slug}`);
  };
  /** Into a group from Master = also show it there. From another group = move it. Onto Master = no-op. */
  const drop = (slug: string, from: string, to: string) => {
    if (to === MASTER || from === to) return;
    setProject(slug, (p) => {
      const g = groupsOf(p).filter((k) => !(from !== MASTER && k === from));
      return withGroups(p, g.includes(to) ? g : [...g, to]);
    });
  };
  const toggleGroup = (slug: string, group: string) =>
    setProject(slug, (p) => withGroups(p, groupsOf(p).includes(group) ? groupsOf(p).filter((k) => k !== group) : [...groupsOf(p), group]));
  const addCat = () => {
    const name = newCat.trim();
    if (name && name !== MASTER && !c.categories.includes(name)) updateContent((x) => ({ ...x, categories: [...x.categories, name] }));
    setNewCat("");
  };
  const hiddenCount = c.projects.filter((p) => p.hidden).length;

  const card = (p: Project, col: string) => (
    <article key={p.slug} className={`card${dragging?.slug === p.slug ? " dragging" : ""}${p.hidden ? " is-hidden" : ""}`} draggable
      onDragStart={() => setDragging({ slug: p.slug, from: col })} onDragEnd={() => setDragging(null)}
      onClick={() => go(`projects/${p.slug}`)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && go(`projects/${p.slug}`)}>
      <h3>{p.title || <em className="muted">Untitled</em>} {p.featured && !p.hidden && <span title="Featured" aria-label="Featured">★</span>}</h3>
      {p.tagline && <p>{p.tagline}</p>}
      <div className="card-meta">
        {p.hidden && <span className="chip hid" title="Not on your public page. Still usable on resumes.">🙈 Hidden</span>}
        {col === MASTER && groupsOf(p).map((g) => <span className="chip grp" key={g}>{g}</span>)}
        {p.stack.slice(0, 3).map((s) => <span className="chip" key={s}>{s}</span>)}
        {p.signals.commits > 0 && <span className="chip proof" title="Commits authored by you">⎇ {p.signals.commits}</span>}
      </div>
      <button className="card-dots" aria-label={`Options for ${p.title || "project"}`} aria-haspopup="menu" aria-expanded={menu?.slug === p.slug && menu.col === col}
        onClick={(e) => { e.stopPropagation(); setMenu(menu?.slug === p.slug && menu.col === col ? null : { slug: p.slug, col }); }}>⋯</button>
      {menu?.slug === p.slug && menu.col === col && (
        <div className="card-menu" role="menu" onClick={(e) => e.stopPropagation()}>
          <div className="cm-label">Show in groups</div>
          {c.categories.length === 0 && <div className="cm-empty muted">No groups yet. Add one on the right.</div>}
          {c.categories.map((g) => (
            <button key={g} role="menuitemcheckbox" aria-checked={groupsOf(p).includes(g)} onClick={() => toggleGroup(p.slug, g)}>
              <span className="cm-check">{groupsOf(p).includes(g) ? "✓" : ""}</span>{g}
            </button>
          ))}
          <hr />
          {col !== MASTER && <button role="menuitem" onClick={() => { toggleGroup(p.slug, col); setMenu(null); }}>Remove from “{col}”</button>}
          <button role="menuitem" onClick={() => { setProject(p.slug, (x) => ({ ...x, hidden: !x.hidden })); setMenu(null); }}>
            {p.hidden ? "👁 Show on my public page" : "🙈 Hide from my public page"}</button>
          <button role="menuitem" onClick={() => { setProject(p.slug, (x) => ({ ...x, featured: !x.featured })); setMenu(null); }}>
            {p.featured ? "☆ Move to “More work”" : "★ Feature it"}</button>
          <button role="menuitem" onClick={() => go(`projects/${p.slug}`)}>Open</button>
        </div>
      )}
    </article>
  );

  return (
    <div className="page wide">
      <PageHeader icon="🧩" title="Projects" subtitle={<>Master holds everything. Drag a card into a group, or use ⋯ to put one project in several groups. It's still one project, so edits show everywhere.{hiddenCount > 0 && <> {hiddenCount} hidden from your public page.</>}</>}
        actions={<>
          <div className="seg" role="tablist" aria-label="View">
            <button role="tab" aria-selected={view === "board"} className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Board</button>
            <button role="tab" aria-selected={view === "table"} className={view === "table" ? "on" : ""} onClick={() => setView("table")}>Table</button>
          </div>
          <Btn kind="primary" onClick={() => add()}>+ New</Btn>
        </>} />
      {c.projects.length === 0 ? (
        <Empty icon="🧩" title="No projects yet">
          <p>Import them from GitHub (with your commit counts as proof) or add one by hand.</p>
          <div className="row center"><Btn kind="primary" onClick={() => go("imports")}>Import from GitHub</Btn><Btn onClick={() => add()}>Add manually</Btn></div>
        </Empty>
      ) : view === "board" ? (
        <div className="board">
          {[MASTER, ...c.categories].map((col) => {
            const items = col === MASTER ? c.projects : c.projects.filter((p) => groupsOf(p).includes(col));
            return (
              <section key={col} className={`col${col === MASTER ? " master" : ""}${over === col ? " over" : ""}`}
                onDragOver={(e) => { if (col !== MASTER) { e.preventDefault(); setOver(col); } }} onDragLeave={() => setOver(null)}
                onDrop={(e) => { e.preventDefault(); if (dragging) drop(dragging.slug, dragging.from, col); setDragging(null); setOver(null); }}>
                <header className="col-head">
                  {col === MASTER ? <span title="Every project you have. Groups are views of these.">📚 Master</span>
                    : <InlineText value={col} label="Group name" onChange={(v) => {
                        if (!v.trim() || v === MASTER) return;
                        updateContent((x) => ({ ...x, categories: x.categories.map((k) => (k === col ? v : k)),
                          projects: x.projects.map((p) => (groupsOf(p).includes(col) ? withGroups(p, groupsOf(p).map((k) => (k === col ? v : k))) : p)) }));
                      }} />}
                  <span className="count">{items.length}</span>
                  {col !== MASTER && <button className="x" aria-label={`Delete group ${col}`} title="Delete group (projects stay in Master)"
                    onClick={() => updateContent((x) => ({ ...x, categories: x.categories.filter((k) => k !== col),
                      projects: x.projects.map((p) => (groupsOf(p).includes(col) ? withGroups(p, groupsOf(p).filter((k) => k !== col)) : p)) }))}>×</button>}
                </header>
                {items.map((p) => card(p, col))}
                {col !== MASTER && items.length === 0 && <p className="col-empty muted">Drag projects here from Master</p>}
                <button className="col-add" onClick={() => add(col === MASTER ? "" : col)}>+ New</button>
              </section>
            );
          })}
          <section className="col ghost">
            <form onSubmit={(e) => { e.preventDefault(); addCat(); }}>
              <input className="il" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="+ Add a group (e.g. AI agents)" aria-label="New group name" />
            </form>
          </section>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>Project</th><th>Groups</th><th>Stack</th><th>Proof</th><th>Featured</th><th>On public page</th></tr></thead>
            <tbody>
              {c.projects.map((p, i) => (
                <tr key={p.slug}>
                  <td><a href={`/app/projects/${p.slug}`} onClick={(e) => { e.preventDefault(); go(`projects/${p.slug}`); }}>{p.title || "Untitled"}</a><div className="muted small">{p.tagline}</div></td>
                  <td className="small">{groupsOf(p).join(", ") || "—"}</td>
                  <td className="small">{p.stack.slice(0, 4).join(", ")}</td>
                  <td className="small">{p.signals.commits ? `${p.signals.commits} commits` : p.evidence.length ? `${p.evidence.length} links` : "—"}</td>
                  <td><Toggle checked={p.featured} label="Featured" onChange={(v) => updateContent((x) => ({ ...x, projects: setAt(x.projects, i, { ...p, featured: v }) }))} /></td>
                  <td><Toggle checked={!p.hidden} label="Show on public page" onChange={(v) => updateContent((x) => ({ ...x, projects: setAt(x.projects, i, { ...p, hidden: !v }) }))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ProjectDetail({ slug }: { slug: string }) {
  const { site, updateContent, flush } = useStore();
  const { go, me } = useNav();
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<string[] | null>(null);
  const c = site!.content;
  const idx = c.projects.findIndex((p) => p.slug === slug);
  if (idx < 0) return <div className="page"><Empty icon="🔍" title="Project not found"><Btn onClick={() => go("projects")}>Back to projects</Btn></Empty></div>;
  const p = c.projects[idx];
  const set = (patch: Partial<Project>) => updateContent((x) => ({ ...x, projects: setAt(x.projects, idx, { ...x.projects[idx], ...patch }) }));

  const addToResume = async () => {
    setBusy(true); setMsg(null);
    try {
      await flush();
      const r = await api<Resume>("/app/resume");
      const key = (s: string) => s.split(/\s+[—–-]\s+|\s*\|\s*/)[0].trim().toLowerCase();
      if (r.projects.some((x) => key(x.name) === key(p.title))) { setMsg({ tone: "ok", text: "Already on your master resume." }); return; }
      r.projects.push({ name: p.tagline ? `${p.title} — ${p.tagline}` : p.title, stack: p.stack.slice(0, 6).join(", "), link: p.repo || p.live, bullets: p.highlights.slice(0, 3), ref: p.slug, own: [] });
      await api("/app/resume", { method: "PUT", json: r });
      setMsg({ tone: "ok", text: "Added to your master resume." });
    } catch (e) { setMsg({ tone: "error", text: (e as Error).message }); } finally { setBusy(false); }
  };
  const draftBullets = async () => {
    setBusy(true); setMsg(null);
    try { await flush(); setDraft((await api<{ bullets: string[] }>("/app/ai/draft-bullets", { method: "POST", json: { slug } })).bullets); }
    catch (e) { setMsg({ tone: "error", text: (e as Error).message }); } finally { setBusy(false); }
  };
  const remove = () => {
    if (!confirm(`Delete “${p.title || "this project"}”? This can't be undone.`)) return;
    updateContent((x) => ({ ...x, projects: removeAt(x.projects, idx) }));
    go("projects");
  };

  return (
    <div className="page">
      <div className="ph-icon" aria-hidden="true">{p.source === "github" ? "🐙" : "🧩"}</div>
      <InlineText as="title" value={p.title} onChange={(v) => set({ title: v })} placeholder="Untitled project" label="Project title" />
      <InlineText className="il-lead" value={p.tagline} onChange={(v) => set({ tagline: v })} placeholder="One line: what it is" label="Tagline" />
      <div className="props">
        <Prop label="Groups" icon="🗂️">
          <TagInput value={groupsOf(p)} label="Groups" placeholder="Add to a group…" suggestions={c.categories}
            onChange={(v) => {
              const fresh = v.filter((g) => g !== MASTER && !c.categories.includes(g));
              updateContent((x) => ({ ...x, categories: [...x.categories, ...fresh].slice(0, 20),
                projects: x.projects.map((q) => (q.slug === p.slug ? withGroups(q, v.filter((g) => g !== MASTER).slice(0, 10)) : q)) }));
            }} />
        </Prop>
        <Prop label="Featured" icon="★"><Toggle checked={p.featured} onChange={(v) => set({ featured: v })} label="Featured on your page" /></Prop>
        <Prop label="Public page" icon="👁"><Toggle checked={!p.hidden} onChange={(v) => set({ hidden: !v })} label={p.hidden ? "Hidden (still usable on resumes)" : "Shown on your public page"} /></Prop>
        <Prop label="Stack" icon="🛠"><TagInput value={p.stack} onChange={(v) => set({ stack: v })} placeholder="Python, FastAPI…" label="Stack" /></Prop>
        <Prop label="Your role" icon="👤"><InlineText value={p.role} onChange={(v) => set({ role: v })} placeholder="Solo · or what YOU did on the team" label="Role" /></Prop>
        <Prop label="Repository" icon="⌥"><InlineText value={p.repo} onChange={(v) => set({ repo: v })} placeholder="https://github.com/…" label="Repository URL" /></Prop>
        <Prop label="Live" icon="🌐"><InlineText value={p.live} onChange={(v) => set({ live: v })} placeholder="https://…" label="Live URL" /></Prop>
        <Prop label="Demo video" icon="🎬"><InlineText value={p.media.src} onChange={(v) => set({ media: { ...p.media, kind: /youtube|vimeo|loom/.test(v) ? "embed" : "video", src: v } })} placeholder="YouTube/Loom embed URL or .mp4" label="Demo video URL" /></Prop>
      </div>

      {p.signals.syncedAt && (
        <Callout icon="🐙">From GitHub, {relTime(p.signals.syncedAt)}: <strong>{p.signals.commits}{p.signals.commits >= 100 ? "+" : ""} commits by you</strong>
          {p.signals.stars > 0 && <> · {p.signals.stars}★</>}{p.signals.pushedAt && <> · last push {relTime(p.signals.pushedAt)}</>}
          {p.signals.languages.length > 0 && <> · {p.signals.languages.join(", ")}</>}</Callout>
      )}

      <section className="block">
        <div className="block-head"><h2>Highlights</h2>
          <div className="row">
            <Btn small kind="quiet" onClick={draftBullets} disabled={busy} title="Uses your own API key; only the README and your commit messages are sent">✨ Draft from README</Btn>
            <Btn small onClick={addToResume} disabled={busy}>➕ Add to resume</Btn>
          </div>
        </div>
        <BulletList value={p.highlights} onChange={(v) => set({ highlights: v.slice(0, 10) })} label="Highlights" />
        {draft && (
          <div className="ai-draft">
            <p className="muted small">AI draft, based only on the README and your commits. Bullets with numbers that the README doesn't contain were removed automatically. Check every claim.</p>
            <ul>{draft.map((b) => <li key={b}><RichPreview text={b} /></li>)}</ul>
            <div className="row"><Btn small kind="primary" onClick={() => { set({ highlights: [...p.highlights.filter(Boolean), ...draft].slice(0, 10) }); setDraft(null); }}>Insert</Btn><Btn small kind="quiet" onClick={() => setDraft(null)}>Discard</Btn></div>
          </div>
        )}
        {msg && <Callout tone={msg.tone} icon={msg.tone === "ok" ? "✓" : "⚠️"}>{msg.text}{msg.text.includes("API key") && <> <a href="/app/settings">Add a key →</a></>}</Callout>}
      </section>

      <section className="block">
        <div className="block-head"><h2>Proof</h2><Btn small kind="quiet" onClick={() => set({ evidence: [...p.evidence, { label: "", href: "" }] })}>+ Add link</Btn></div>
        <p className="muted small">Links a recruiter can click to verify this: your commits, a PR, the live app, a write-up.</p>
        {p.evidence.map((e, i) => (
          <div className="link-row" key={i}>
            <InlineText value={e.label} onChange={(v) => set({ evidence: setAt(p.evidence, i, { ...e, label: v }) })} placeholder="e.g. 57 commits by me" label={`Proof ${i + 1} label`} />
            <InlineText value={e.href} onChange={(v) => set({ evidence: setAt(p.evidence, i, { ...e, href: v }) })} placeholder="https://…" label={`Proof ${i + 1} URL`} />
            <button className="x" aria-label="Remove proof link" onClick={() => set({ evidence: removeAt(p.evidence, i) })}>×</button>
          </div>
        ))}
      </section>

      <div className="row spread">
        <Btn kind="quiet" onClick={() => go("projects")}>← All projects</Btn>
        <div className="row">
          <a className="btn quiet sm" href={`/preview#project-${p.slug}`} target="_blank" rel="noopener">Preview</a>
          <Btn kind="danger" small onClick={remove}>Delete project</Btn>
        </div>
      </div>
      <p className="muted small">Slug: <code>{p.slug}</code> · URL anchor on your page: /u/{me.username}#project-{p.slug}</p>
    </div>
  );
}
