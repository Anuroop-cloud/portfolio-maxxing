import { useCallback, useState } from "react";
import { api } from "./api";
import { THEMES } from "../themes";
import { Status, fromError, type StatusState } from "./Status";
import { useLoad } from "./useLoad";
import type { SiteSettings } from "../content/types";

export function ThemeTab() {
  const load = useCallback(() => api<SiteSettings>("/app/site"), []);
  const { data, setData, error } = useLoad(load);
  const [status, setStatus] = useState<StatusState>({ kind: "idle" });
  if (error) return <p className="adm-error">{error}</p>;
  if (!data) return <p className="adm-muted">Loading…</p>;

  const save = async (next: SiteSettings) => {
    setData(next); setStatus({ kind: "busy" });
    try {
      const latest = await api<SiteSettings>("/app/site"); // keep content edits made elsewhere
      await api("/app/site", { method: "PUT", json: { ...latest, theme: next.theme, allowThemeSwitch: next.allowThemeSwitch } });
      setStatus({ kind: "ok", text: "Theme saved." });
    } catch (e) { setStatus(fromError(e)); }
  };

  return (
    <div className="adm-page">
      <div className="adm-bar"><div><h1>Theme</h1><p className="adm-muted">Same content, different design. Preview opens the live site in that theme without saving.</p></div></div>
      <Status s={status} />
      <div className="theme-grid">
        {THEMES.filter((t) => !t.hidden).map((t) => {
          const on = data.theme === t.id;
          return (
            <article key={t.id} className={`theme-card${on ? " on" : ""}`}>
              <div className="theme-swatch" style={{ background: t.swatch[0], color: t.swatch[1] }} aria-hidden="true">
                <span className="ts-title">Aa</span>
                <span className="ts-line" style={{ background: t.swatch[1] }} />
                <span className="ts-line short" style={{ background: t.swatch[1], opacity: .5 }} />
                <span className="ts-dot" style={{ background: t.swatch[2] }} />
              </div>
              <div className="theme-body">
                <h3>{t.name} {on && <span className="pill">Active</span>}</h3>
                <p>{t.description}</p>
                <p className="adm-muted">Style reference: {t.reference}</p>
                <div className="adm-actions">
                  <a className="adm-ghost" href={`/preview?theme=${t.id}`} target="_blank" rel="noopener">Preview ↗</a>
                  <button className="adm-primary" disabled={on} onClick={() => save({ ...data, theme: t.id })}>{on ? "In use" : "Use theme"}</button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <label className="sf-check adm-card">
        <input type="checkbox" checked={data.allowThemeSwitch} onChange={(e) => save({ ...data, allowThemeSwitch: e.target.checked })} />
        <span>Let visitors switch themes</span><small>Adds a theme picker to the footer. Their choice is remembered in their browser only.</small>
      </label>
    </div>
  );
}
