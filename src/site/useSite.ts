import { useEffect, useState } from "react";
import { defaultContent } from "../content";
import type { SiteSettings } from "../content/types";
import { THEMES } from "../themes";

const VISITOR_KEY = "pf-visitor-theme";

/** Loads published content. Falls back to the shipped JSON if the API is slow (>2.5s) or down,
 *  so the public site never renders blank. */
export function useSite(): SiteSettings | null {
  const [site, setSite] = useState<SiteSettings | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const fallback = window.setTimeout(() => ctrl.abort(), 2500);
    fetch("/api/site", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((s: SiteSettings) => setSite(s))
      .catch(() => setSite({ content: defaultContent, theme: "jidou", allowThemeSwitch: false }))
      .finally(() => window.clearTimeout(fallback));
    return () => ctrl.abort();
  }, []);
  return site;
}

/** Which theme to show: ?theme= preview link > visitor's own pick (if allowed) > owner's choice. */
export function resolveTheme(site: SiteSettings): string {
  const valid = (t: string | null) => !!t && THEMES.some((x) => x.id === t);
  const q = new URLSearchParams(window.location.search).get("theme");
  if (valid(q)) return q!;
  if (site.allowThemeSwitch) {
    try { const v = localStorage.getItem(VISITOR_KEY); if (valid(v)) return v!; } catch { /* storage blocked */ }
  }
  return site.theme;
}

export function rememberVisitorTheme(id: string) {
  try { localStorage.setItem(VISITOR_KEY, id); } catch { /* storage blocked: choice lasts this page only */ }
}
