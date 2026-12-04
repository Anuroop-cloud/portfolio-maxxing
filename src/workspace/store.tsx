import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "../admin/api";
import type { PortfolioContent, SiteSettings } from "../content/types";

/** Shared, autosaving copy of the user's site (profile, projects, theme, publish flag).
 *  Edits update local state instantly; a debounced PUT saves ~700ms after the last keystroke.
 *  Notion-style: there is no Save button, only a quiet "Saving… / Saved" indicator. */
export type SaveState = "idle" | "saving" | "saved" | "error";

interface Store {
  site: SiteSettings | null;
  error: string;
  save: SaveState;
  saveError: string;
  update: (fn: (s: SiteSettings) => SiteSettings) => void;
  updateContent: (fn: (c: PortfolioContent) => PortfolioContent) => void;
  reload: () => Promise<void>;
  flush: () => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function SiteProvider({ children }: { children: ReactNode }) {
  const [site, setSite] = useState<SiteSettings | null>(null);
  const [error, setError] = useState("");
  const [save, setSave] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState("");
  const pending = useRef<SiteSettings | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const reload = useCallback(async () => {
    try { setSite(await api<SiteSettings>("/app/site")); setError(""); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setSave("saving");
    try { await api("/app/site", { method: "PUT", json: next }); setSave("saved"); setSaveError(""); }
    catch (e) {
      setSave("error");
      setSaveError(e instanceof ApiError && e.details.length ? `${e.message} ${e.details[0]}` : (e as Error).message);
    }
  }, []);

  const update = useCallback((fn: (s: SiteSettings) => SiteSettings) => {
    setSite((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      pending.current = next;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 700);
      return next;
    });
    setSave("saving");
  }, [flush]);

  const updateContent = useCallback((fn: (c: PortfolioContent) => PortfolioContent) =>
    update((s) => ({ ...s, content: fn(s.content) })), [update]);

  // Don't lose the last edit if the tab closes mid-debounce.
  useEffect(() => {
    const onHide = () => {
      if (!pending.current) return;
      void fetch("/api/app/site", { method: "PUT", keepalive: true, credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify(pending.current) });
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  return <Ctx.Provider value={{ site, error, save, saveError, update, updateContent, reload, flush }}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside SiteProvider");
  return s;
}

/** Tiny immutable list helpers so pages stay readable. */
export const setAt = <T,>(xs: T[], i: number, v: T) => xs.map((x, j) => (j === i ? v : x));
export const removeAt = <T,>(xs: T[], i: number) => xs.filter((_, j) => j !== i);
export const move = <T,>(xs: T[], from: number, to: number) => {
  if (to < 0 || to >= xs.length) return xs;
  const out = xs.slice(); const [x] = out.splice(from, 1); out.splice(to, 0, x); return out;
};
