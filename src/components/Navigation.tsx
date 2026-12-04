import { useEffect, useState } from "react";
import type { PortfolioContent } from "../content/types";
import { ActionLink } from "./ActionLink";
import { siteLinks } from "../site/links";

const LINKS = [
  { href: "#domains", label: "Domains", sup: "01" },
  { href: "#work", label: "Work", sup: "02" },
  { href: "#experience", label: "Experience", sup: "03" },
  { href: "#stack", label: "Stack", sup: "04" },
  { href: "__resume__", label: "Resume", sup: "↗" },
];

/** Hide nav entries for sections this profile doesn't have. */
export function sectionHas(c: PortfolioContent, href: string): boolean {
  switch (href) {
    case "#domains": return c.domains.length > 0;
    case "#work": return c.projects.length + c.archive.length > 0;
    case "#experience": return c.experience.length > 0;
    case "#stack": return c.skills.some((g) => g.items.length > 0);
    case "#about": return c.about.paragraphs.length + c.education.length > 0;
    default: return true;
  }
}

export function Navigation({ content }: { content: PortfolioContent }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className={`top-nav${open ? " is-open" : ""}`}>
      <div className="nav-left">
        <a href="#hero" className="nav-brand" aria-label={`${content.person.name} — home`}>
          <span className="brand-title">{content.meta.brand}</span>
        </a>
      </div>
      <nav className={`nav-center${open ? " is-open" : ""}`} id="nav-menu" aria-label="Primary">
        <ul className="nav-links">
          {LINKS.filter((l) => sectionHas(content, l.href)).map((l, i) => ({ ...l, sup: l.sup === "↗" ? l.sup : String(i + 1).padStart(2, "0") })).map((l) => (
            <li key={l.href}>
              <a href={l.href === "__resume__" ? siteLinks().resume : l.href} className="nav-link" onClick={() => setOpen(false)}>
                {l.label}<sup className="nav-sup">{l.sup}</sup>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="nav-right">
        <ActionLink href="#contact" className="nav-cta">Get in touch</ActionLink>
        <button className="nav-mobile-toggle" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="nav-menu" onClick={() => setOpen((o) => !o)}>
          <span className="hamburger-bar" /><span className="hamburger-bar" /><span className="hamburger-bar" />
        </button>
      </div>
    </header>
  );
}
