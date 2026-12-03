import { useCallback, useState } from "react";
import { api } from "./api";
import { SchemaForm, type Json } from "./SchemaForm";
import { Status, fromError, type StatusState } from "./Status";
import { useLoad } from "./useLoad";
import type { SiteSettings, PortfolioContent } from "../content/types";

export function ContentTab() {
  const load = useCallback(async () => {
    const [site, defaults] = await Promise.all([
      api<SiteSettings>("/admin/site"),
      api<{ content: PortfolioContent }>("/admin/defaults"),
    ]);
    return { site, defaults: defaults.content };
  }, []);
  const { data, setData, error } = useLoad(load);
  const [status, setStatus] = useState<StatusState>({ kind: "idle" });
  const [dirty, setDirty] = useState(false);

  if (error) return <p className="adm-error">{error}</p>;
  if (!data) return <p className="adm-muted">Loading…</p>;

  const save = async () => {
    setStatus({ kind: "busy" });
    try {
      // re-read theme so saving content never overwrites a theme change made in another tab
      const latest = await api<SiteSettings>("/admin/site");
      await api("/admin/site", { method: "PUT", json: { ...latest, content: data.site.content } });
      setDirty(false); setStatus({ kind: "ok", text: "Published. The public site updates within a minute (CDN cache)." });
    } catch (e) { setStatus(fromError(e)); }
  };

  return (
    <div className="adm-page">
      <div className="adm-bar">
        <div><h1>Content</h1><p className="adm-muted">Everything on the public page. Lists can be reordered, added to and removed.</p></div>
        <div className="adm-actions">
          <a className="adm-ghost" href="/" target="_blank" rel="noopener">View site ↗</a>
          <button className="adm-primary" onClick={save} disabled={!dirty || status.kind === "busy"}>{dirty ? "Save & publish" : "Saved"}</button>
        </div>
      </div>
      <Status s={status} />
      <SchemaForm value={data.site.content as unknown as Json} defaults={data.defaults as unknown as Json}
                  onChange={(v) => { setDirty(true); setData({ ...data, site: { ...data.site, content: v as unknown as PortfolioContent } }); }} />
    </div>
  );
}
