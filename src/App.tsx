import { useEffect, useState } from "react";
import "./styles/tokens.css";
import "./styles/site.css";
import "./styles/themes.css";
import { applyTheme } from "./themes";
import { resolveTheme, rememberVisitorTheme, useSite, type SiteSource } from "./site/useSite";
import { setSiteLinks } from "./site/links";
import { useSpotlight } from "./site/useSpotlight";
import { useReveal } from "./useReveal";
import { Navigation } from "./components/Navigation";
import { Hero } from "./components/Hero";
import { Domains } from "./components/Domains";
import { Work } from "./components/Work";
import { ExperienceSection } from "./components/ExperienceSection";
import { Stack } from "./components/Stack";
import { GitHubSection } from "./components/GitHubSection";
import { About } from "./components/About";
import { Contact } from "./components/Contact";
import { Footer } from "./components/Footer";
import type { GitHubSnapshot, SiteSettings } from "./content/types";

/** A user's public portfolio (/u/:username), or the owner's draft preview (/preview). */
export function App({ source }: { source: SiteSource }) {
  const state = useSite(source);
  if (state.status === "loading") return <div className="boot" aria-busy="true">LOADING</div>;
  if (state.status === "missing") return <NotFound preview={source.kind === "preview"} />;
  const s = state.site;
  setSiteLinks({ resume: source.kind === "preview" ? "/app/resume" : `/u/${s.username}/resume` });
  return <Site site={s} preview={source.kind === "preview"} />;
}

function NotFound({ preview }: { preview: boolean }) {
  useEffect(() => { document.title = "Not found"; applyTheme("notes"); }, []);
  return (
    <main className="nf">
      <p className="label">404</p>
      <h1>{preview ? "Sign in to preview your page." : "This page isn't here."}</h1>
      <p>{preview ? "Your draft is only visible to you." : "The profile doesn't exist, or its owner hasn't published it yet."}</p>
      <a className="text-link" href={preview ? "/login" : "/"}>{preview ? "Sign in →" : "Make your own →"}</a>
    </main>
  );
}

function Site({ site, preview }: { site: SiteSettings & { github?: GitHubSnapshot | null }; preview: boolean }) {
  const [theme, setTheme] = useState(() => resolveTheme(site));
  const c = site.content;
  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => { document.title = c.meta.siteTitle || c.person.name || "Portfolio"; }, [c.meta.siteTitle, c.person.name]);
  useSpotlight(theme === "spotlight");
  useReveal(theme);

  const pickTheme = (id: string) => { rememberVisitorTheme(id); setTheme(id); };
  // number only the sections that render
  const has = {
    domains: c.domains.length > 0, work: c.projects.length + c.archive.length > 0, experience: c.experience.length > 0,
    github: !!site.github,
    stack: c.skills.some((g) => g.items.length), about: c.about.paragraphs.length + c.education.length > 0,
  };
  let n = 0;
  const num = (on: boolean) => (on ? String(++n).padStart(2, "0") : "");

  return (
    <div className="page-container">
      {preview && <div className="preview-ribbon">Preview — this is what recruiters see{site.published ? "" : " once you publish"}. <a href="/app">Back to workspace</a></div>}
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navigation content={c} />
      <main id="main-content">
        <Hero content={c} />
        <Domains domains={c.domains} projects={c.projects} num={num(has.domains)} />
        <Work projects={c.projects} archive={c.archive} categories={c.categories} num={num(has.work)} />
        <GitHubSection gh={site.github} num={num(has.github)} />
        <ExperienceSection items={c.experience} num={num(has.experience)} />
        <Stack groups={c.skills} num={num(has.stack)} />
        <About content={c} num={num(has.about)} />
        <Contact person={c.person} num={num(true)} />
      </main>
      <Footer content={c} theme={theme} onTheme={site.allowThemeSwitch ? pickTheme : undefined} />
    </div>
  );
}
