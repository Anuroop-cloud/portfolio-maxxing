import { useEffect, useState } from "react";
import "./styles/tokens.css";
import "./styles/site.css";
import "./styles/themes.css";
import { applyTheme } from "./themes";
import { resolveTheme, rememberVisitorTheme, useSite } from "./site/useSite";
import { useSpotlight } from "./site/useSpotlight";
import { useReveal } from "./useReveal";
import { Navigation } from "./components/Navigation";
import { Hero } from "./components/Hero";
import { Domains } from "./components/Domains";
import { Work } from "./components/Work";
import { ExperienceSection } from "./components/ExperienceSection";
import { Stack } from "./components/Stack";
import { About } from "./components/About";
import { Contact } from "./components/Contact";
import { Footer } from "./components/Footer";
import type { SiteSettings } from "./content/types";

export function App() {
  const site = useSite();
  if (!site) return <div className="boot" aria-busy="true">LOADING</div>;
  return <Site site={site} />;
}

function Site({ site }: { site: SiteSettings }) {
  const [theme, setTheme] = useState(() => resolveTheme(site));
  const c = site.content;
  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => { document.title = c.meta.siteTitle; }, [c.meta.siteTitle]);
  useSpotlight(theme === "spotlight");
  useReveal(theme);

  const pickTheme = (id: string) => { rememberVisitorTheme(id); setTheme(id); };

  return (
    <div className="page-container">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navigation content={c} />
      <main id="main-content">
        <Hero content={c} />
        <Domains domains={c.domains} projects={c.projects} num="01" />
        <Work projects={c.projects} archive={c.archive} num="02" />
        <ExperienceSection items={c.experience} num="03" />
        <Stack groups={c.skills} num="04" />
        <About content={c} num="05" />
        <Contact person={c.person} num="06" />
      </main>
      <Footer content={c} theme={theme} onTheme={site.allowThemeSwitch ? pickTheme : undefined} />
    </div>
  );
}
