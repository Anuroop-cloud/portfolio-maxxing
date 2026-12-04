import { useEffect, useState } from "react";
import type { GitHubSnapshot, SiteSettings } from "../content/types";
import { THEMES } from "../themes";

const VISITOR_KEY = "pf-visitor-theme";

export type SiteSource = { kind: "public"; username: string } | { kind: "preview" };
export type SiteState = { status: "loading" } | { status: "missing" } | { status: "ok"; site: SiteSettings & { username: string; github?: GitHubSnapshot | null } };

/** Loads a published profile by username, or (signed in) your own draft for "see what recruiters see". */
export function useSite(source: SiteSource): SiteState {
  const [state, setState] = useState<SiteState>({ status: "loading" });
  const key = source.kind === "public" ? source.username : "preview";
  useEffect(() => {
    const ctrl = new AbortController();
    const url = source.kind === "public" ? `/api/public/u/${encodeURIComponent(source.username)}` : "/api/app/preview";
    fetch(url, { signal: ctrl.signal, credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((s) => setState({ status: "ok", site: s }))
      .catch((e) => { if (e.name !== "AbortError") setState({ status: "missing" }); });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

/** Which theme to show: ?theme= preview link > visitor's own pick (if allowed) > owner's choice. */
export function resolveTheme(site: SiteSettings): string {
  const valid = (t: string | null) => !!t && THEMES.some((x) => x.id === t);
  const q = new URLSearchParams(window.location.search).get("theme");
  if (valid(q)) return q!;
  if (site.allowThemeSwitch) {
    try { const v = localStorage.getItem(VISITOR_KEY); if (valid(v)) return v!; } catch { /* storage blocked */ }
  }
  return site.theme === "jidou" ? "notes" : site.theme;
}

export function rememberVisitorTheme(id: string) {
  try { localStorage.setItem(VISITOR_KEY, id); } catch { /* storage blocked: choice lasts this page only */ }
}
