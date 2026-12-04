import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import "../admin/admin.css";
import "./workspace.css";
import { api, ApiError } from "../admin/api";
import { SiteProvider, useStore } from "./store";
import { Btn, copy } from "./ui";
import { HomePage } from "./pages/HomePage";
import { ProfilePage } from "./pages/ProfilePage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { ExperiencePage } from "./pages/ExperiencePage";
import { ImportsPage } from "./pages/ImportsPage";
import { MatchPage } from "./pages/MatchPage";
import { InboxPage } from "./pages/InboxPage";
import { LinksPage } from "./pages/LinksPage";
import { AppearancePage } from "./pages/AppearancePage";
import { SettingsPage } from "./pages/SettingsPage";
import { UsernameGate } from "./pages/UsernameGate";
import { MasterResumePage } from "./pages/MasterResumePage";
import { SlashAI } from "./SlashAI";
import { TailorTab } from "../admin/TailorTab";
import { NewResumePage, RoleResumePage, type RoleOption } from "./pages/RoleResumePage";
import { ContentTab } from "../admin/ContentTab";

export interface Me {
  id: string; email: string; username: string; name: string; hasPassword: boolean; google: boolean;
  github: { login: string; connected: boolean; username: string }; plan: string; createdAt: string; aiKeyStorage: boolean;
}

export interface ResumeEntry { id: string; title: string; role: string; company: string; createdAt: string }
interface Nav {
  page: string; sub: string; go: (to: string) => void; me: Me; setMe: (m: Me) => void; inbox: number; refreshCounts: () => void;
  resumes: ResumeEntry[]; refreshResumes: () => void;
}
const NavCtx = createContext<Nav | null>(null);
export const useNav = () => {
  const n = useContext(NavCtx);
  if (!n) throw new Error("useNav outside Workspace");
  return n;
};

const NAV: { group: string; items: { id: string; icon: string; label: string }[] }[] = [
  { group: "", items: [{ id: "home", icon: "🏠", label: "Home" }, { id: "inbox", icon: "🔔", label: "Inbox" }] },
  { group: "Profile", items: [
    { id: "profile", icon: "👤", label: "About me" },
    { id: "projects", icon: "🧩", label: "Projects" },
    { id: "experience", icon: "💼", label: "Experience & education" },
    { id: "imports", icon: "📥", label: "Import" },
  ] },
  { group: "Job search", items: [
    { id: "match", icon: "🔎", label: "Job match" },
    { id: "tailor", icon: "✨", label: "AI tailor" },
    { id: "links", icon: "🔗", label: "Tracked links" },
  ] },
  { group: "Site", items: [
    { id: "appearance", icon: "🎨", label: "Publish & theme" },
    { id: "settings", icon: "⚙️", label: "Settings" },
    { id: "fields", icon: "🧰", label: "All fields" },
  ] },
];
// Pages that live in the "Resumes" folder rather than the flat nav.
const FOLDER_PAGES = { resume: { id: "resume", icon: "📄", label: "Master resume" }, resumes: { id: "resumes", icon: "📁", label: "Resumes" },
  versions: { id: "versions", icon: "📁", label: "Resumes" } };
const TITLES: Record<string, { id: string; icon: string; label: string }> =
  { ...Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.id, i]))), ...FOLDER_PAGES };

function parse(): { page: string; sub: string } {
  const [, , page = "home", sub = ""] = window.location.pathname.split("/");
  return { page: TITLES[page] ? page : "home", sub: decodeURIComponent(sub) };
}

export function Workspace() {
  const [me, setMe] = useState<Me | null>(null);
  const [bootError, setBootError] = useState("");
  useEffect(() => {
    document.title = "Workspace";
    const meta = document.createElement("meta");
    meta.name = "robots"; meta.content = "noindex, nofollow"; document.head.appendChild(meta);
    api<Me>("/me").then(setMe).catch((e) => {
      if (e instanceof ApiError && e.status === 401) window.location.replace(`/login?next=${encodeURIComponent(location.pathname)}`);
      else setBootError((e as Error).message);
    });
  }, []);
  if (bootError) return <div className="ws-boot"><p>{bootError}</p><Btn onClick={() => location.reload()}>Retry</Btn></div>;
  if (!me) return <div className="ws-boot" aria-busy="true">Opening your workspace…</div>;
  if (!me.username) return <UsernameGate me={me} onDone={setMe} />;
  return <SiteProvider><Shell me={me} setMe={setMe} /></SiteProvider>;
}

function Shell({ me, setMe }: { me: Me; setMe: (m: Me) => void }) {
  const [{ page, sub }, setRoute] = useState(parse);
  const [drawer, setDrawer] = useState(false);
  const [inbox, setInbox] = useState(0);
  const [resumes, setResumes] = useState<ResumeEntry[]>([]);
  const [folderOpen, setFolderOpen] = useState(true);
  const store = useStore();
  const refreshResumes = useCallback(() => { api<ResumeEntry[]>("/app/resume/versions").then(setResumes).catch(() => {}); }, []);
  useEffect(refreshResumes, [refreshResumes]);

  const refreshCounts = useCallback(() => {
    api<{ counts: { inbox: number } }>("/app/overview").then((o) => setInbox(o.counts.inbox)).catch(() => {});
  }, []);
  useEffect(refreshCounts, [refreshCounts]);

  const go = useCallback((to: string) => {
    void store.flush();
    if (page === "fields") void store.reload();   // the raw editor saves on its own; pick up its changes
    history.pushState({}, "", `/app/${to}`);
    setRoute(parse()); setDrawer(false); window.scrollTo(0, 0);
  }, [store, page]);
  useEffect(() => {
    const onPop = () => setRoute(parse());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => { document.title = `${TITLES[page]?.label ?? "Workspace"} · ${me.name || me.username}`; }, [page, me]);

  const logout = async () => { await store.flush(); await api("/auth/logout", { method: "POST" }).catch(() => {}); location.href = "/"; };

  return (
    <NavCtx.Provider value={{ page, sub, go, me, setMe, inbox, refreshCounts, resumes, refreshResumes }}>
      <div className={`ws${drawer ? " drawer-open" : ""}`}>
        <aside className="ws-side" aria-label="Workspace">
          <div className="ws-user">
            <span className="ws-avatar" aria-hidden="true">{(me.name || me.username)[0]?.toUpperCase()}</span>
            <div><strong>{me.name || me.username}</strong><small>@{me.username}</small></div>
          </div>
          <nav>
            {NAV.map((g) => (
              <div className="ws-group" key={g.group || "top"}>
                {g.group && <div className="ws-group-label">{g.group}</div>}
                {g.group === "Job search" && (
                  <div className="ws-tree">
                    <button className="ws-link" aria-expanded={folderOpen} onClick={() => setFolderOpen(!folderOpen)}>
                      <span aria-hidden="true">📁</span>Resumes<span className={`ws-tree-toggle${folderOpen ? " open" : ""}`} aria-hidden="true" style={{ marginLeft: "auto" }}>▶</span>
                    </button>
                    {folderOpen && <>
                      <TreeLink to="resume" on={page === "resume"} icon="📄" label="Master resume" go={go} />
                      {resumes.map((r) => (
                        <TreeLink key={r.id} to={`resumes/${r.id}`} on={page === "resumes" && sub === r.id}
                                  icon={r.role ? "🎯" : "✨"} label={r.title} go={go} />
                      ))}
                      <TreeLink to="resumes/new" on={page === "resumes" && sub === "new"} icon="＋" label="New resume" go={go} cls="add" />
                    </>}
                  </div>
                )}
                {g.items.map((it) => (
                  <a key={it.id} href={`/app/${it.id}`} className={`ws-link${page === it.id ? " on" : ""}`} aria-current={page === it.id ? "page" : undefined}
                    onClick={(e) => { e.preventDefault(); go(it.id); }}>
                    <span aria-hidden="true">{it.icon}</span>{it.label}
                    {it.id === "inbox" && inbox > 0 && <span className="ws-badge" aria-label={`${inbox} open`}>{inbox}</span>}
                  </a>
                ))}
              </div>
            ))}
          </nav>
          <div className="ws-side-foot">
            <button className="ws-link" onClick={logout}><span aria-hidden="true">↩</span>Sign out</button>
          </div>
        </aside>
        <div className="ws-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />
        <div className="ws-main">
          <TopBar page={page} sub={sub} onMenu={() => setDrawer(true)} />
          <main className="ws-page" id="main">
            <Page page={page} sub={sub} />
          </main>
          <SlashAI />
        </div>
      </div>
    </NavCtx.Provider>
  );
}

function TreeLink({ to, on, icon, label, go, cls = "" }: { to: string; on: boolean; icon: string; label: string; go: (to: string) => void; cls?: string }) {
  return (
    <a href={`/app/${to}`} className={`ws-link child ${cls}${on ? " on" : ""}`} aria-current={on ? "page" : undefined} title={label}
       onClick={(e) => { e.preventDefault(); go(to); }}>
      <span aria-hidden="true">{icon}</span><span className="ell">{label}</span>
    </a>
  );
}

function TopBar({ page, sub, onMenu }: { page: string; sub: string; onMenu: () => void }) {
  const { me, go, resumes } = useNav();
  const { save, saveError, site } = useStore();
  const [copied, setCopied] = useState(false);
  const publicUrl = `${location.origin}/u/${me.username}`;
  const crumbs: ReactNode[] = [<a key="ws" href="/app/home" onClick={(e) => { e.preventDefault(); go("home"); }}>{me.name ? `${me.name.split(" ")[0]}'s space` : "Workspace"}</a>,
    <span key="p">{TITLES[page]?.label}</span>];
  if (page === "resume" || page === "resumes") crumbs.splice(1, 1, <span key="f">Resumes</span>, ...(page === "resume" ? [<span key="m">Master resume</span>] : []));
  if (sub && page === "resumes") crumbs.push(<span key="s">{sub === "new" ? "New resume" : resumes.find((r) => r.id === sub)?.title ?? "…"}</span>);
  else if (sub) crumbs.push(<span key="s">{site?.content.projects.find((p) => p.slug === sub)?.title ?? sub}</span>);
  return (
    <div className="ws-top">
      <button className="ws-menu" aria-label="Open menu" onClick={onMenu}>☰</button>
      <nav className="ws-crumbs" aria-label="Breadcrumb">{crumbs.map((c, i) => <span key={i}>{i > 0 && <span className="sep">/</span>}{c}</span>)}</nav>
      <span className={`ws-save ${save}`} role="status" title={saveError}>
        {save === "saving" ? "Saving…" : save === "saved" ? "Saved" : save === "error" ? `Not saved: ${saveError}` : ""}
      </span>
      <a className="btn quiet sm" href="/preview" target="_blank" rel="noopener">👁 Recruiter view</a>
      {site?.published
        ? <Btn small kind="primary" onClick={async () => { setCopied(await copy(publicUrl)); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied ✓" : "Share"}</Btn>
        : <Btn small kind="primary" onClick={() => go("appearance")}>Publish</Btn>}
    </div>
  );
}

function Page({ page, sub }: { page: string; sub: string }) {
  const { go, refreshCounts, refreshResumes } = useNav();
  const [roles, setRoles] = useState<RoleOption[]>([]);
  useEffect(() => { api<RoleOption[]>("/app/roles").then(setRoles).catch(() => {}); }, []);
  switch (page) {
    case "home": return <HomePage />;
    case "inbox": return <InboxPage />;
    case "profile": return <ProfilePage />;
    case "projects": return <ProjectsPage slug={sub} />;
    case "experience": return <ExperiencePage />;
    case "imports": return <ImportsPage />;
    case "resume": return <MasterResumePage roles={roles} />;
    case "match": return <MatchPage />;
    case "tailor": {
      const jd = sessionStorage.getItem("pf-jd") ?? "";
      sessionStorage.removeItem("pf-jd");
      return <div className="legacy"><TailorTab initialJd={jd} onSaved={() => { refreshCounts(); refreshResumes(); go("resume"); }} /></div>;
    }
    case "versions": case "resumes":
      if (!sub || sub === "new") return <NewResumePage roles={roles} />;
      return <RoleResumePage vid={sub} roles={roles} />;
    case "links": return <LinksPage />;
    case "appearance": return <AppearancePage />;
    case "settings": return <SettingsPage />;
    case "fields": return <div className="legacy"><ContentTab /></div>;
    default: return <HomePage />;
  }
}
