import type { PortfolioContent } from "../content/types";
import { THEMES } from "../themes";
import { sectionHas } from "./Navigation";
import { siteLinks } from "../site/links";

interface Props { content: PortfolioContent; theme: string; onTheme?: (id: string) => void }

export function Footer({ content, theme, onTheme }: Props) {
  const { person } = content;
  const links = person.links.filter((l) => l.href);
  return (
    <footer className="footer">
      <div className="footer-top">
        <div className="footer-brand-lockup">
          <div className="footer-logo">{person.name.split(" ")[0]}</div>
          <div className="footer-telemetry"><span className="telemetry-active-dot" />{[person.location, content.hero.statusLine.replace(/^NOW \/\/ /, "")].filter(Boolean).join(" // ")}</div>
        </div>
        <div className="footer-links-grid">
          <div className="footer-col">
            <span className="label">Index</span>
            {["domains", "work", "experience", "stack", "about"].filter((id) => sectionHas(content, `#${id}`)).map((id) => (
              <a key={id} className="footer-link" href={`#${id}`}>{id[0].toUpperCase() + id.slice(1)}</a>
            ))}
          </div>
          <div className="footer-col">
            <span className="label">Elsewhere</span>
            <a className="footer-link" href={`mailto:${person.email}`}>Email</a>
            <a className="footer-link" href={siteLinks().resume}>Resume</a>
            {links.map((l) => <a key={l.label} className="footer-link" href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} {person.name.toUpperCase()}</span>
        {onTheme ? (
          <label className="theme-switch">
            <span>THEME</span>
            <select value={theme} onChange={(e) => onTheme(e.target.value)}>
              {THEMES.filter((t) => !t.hidden).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        ) : null}
        <a className="made-with" href="/">MADE WITH PROOFOLIO</a>
      </div>
    </footer>
  );
}
