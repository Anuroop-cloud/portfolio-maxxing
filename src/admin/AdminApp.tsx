import { useCallback, useEffect, useState } from "react";
import "./admin.css";
import { api, ApiError } from "./api";
import { Login } from "./Login";
import { ContentTab } from "./ContentTab";
import { ThemeTab } from "./ThemeTab";
import { ResumeTab } from "./ResumeTab";
import { TailorTab } from "./TailorTab";
import { VersionsTab } from "./VersionsTab";
import { SettingsTab } from "./SettingsTab";

const TABS = [
  { id: "content", label: "Content" },
  { id: "theme", label: "Theme" },
  { id: "resume", label: "Resume" },
  { id: "tailor", label: "AI tailor" },
  { id: "versions", label: "Versions" },
  { id: "settings", label: "Settings" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const tabFromPath = (): TabId => {
  const seg = window.location.pathname.split("/")[2] as TabId;
  return TABS.some((t) => t.id === seg) ? seg : "content";
};

export function AdminApp() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [bootError, setBootError] = useState("");
  const [tab, setTab] = useState<TabId>(tabFromPath);

  useEffect(() => {
    document.title = "Admin — Portfolio";
    const meta = document.createElement("meta"); // keep the admin out of search engines
    meta.name = "robots"; meta.content = "noindex, nofollow"; document.head.appendChild(meta);
    api("/admin/me").then(() => setAuthed(true)).catch((e) => {
      if (e instanceof ApiError && e.status !== 401) setBootError(e.message);
      setAuthed(false);
    });
    const onPop = () => setTab(tabFromPath());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = (id: TabId) => { history.pushState({}, "", `/admin/${id}`); setTab(id); };
  const logout = useCallback(async () => { await api("/admin/logout", { method: "POST" }).catch(() => {}); setAuthed(false); }, []);

  if (authed === null) return <div className="adm-boot">Checking session…</div>;
  if (!authed) return <>{bootError && <p className="adm-error adm-banner">{bootError}</p>}<Login onLoggedIn={() => setAuthed(true)} /></>;

  return (
    <div className="adm">
      <header className="adm-top">
        <a className="adm-brand" href="/" target="_blank" rel="noopener">Portfolio admin ↗</a>
        <nav className="adm-tabs" aria-label="Admin sections">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "on" : ""} aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>{t.label}</button>
          ))}
        </nav>
        <button className="adm-ghost" onClick={logout}>Sign out</button>
      </header>
      <main className="adm-main">
        {tab === "content" && <ContentTab />}
        {tab === "theme" && <ThemeTab />}
        {tab === "resume" && <ResumeTab />}
        {tab === "tailor" && <TailorTab onSaved={() => go("versions")} />}
        {tab === "versions" && <VersionsTab />}
        {tab === "settings" && <SettingsTab />}
      </main>
    </div>
  );
}
