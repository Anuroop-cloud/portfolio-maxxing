import type { PortfolioContent } from "../content/types";
import { ActionLink } from "./ActionLink";
import { siteLinks } from "../site/links";

export function Contact({ person, num }: { person: PortfolioContent["person"]; num: string }) {
  const links = person.links.filter((l) => l.href);
  return (
    <section className="section contact-section" id="contact">
      <div className="contact-inner" data-reveal>
        <span className="section-num">{num} // CONTACT</span>
        <h2 className="contact-title">Let's build<br />something solid.</h2>
        <p className="contact-sub">The fastest way to reach me is email.</p>
        <div className="contact-actions">
          <ActionLink href={`mailto:${person.email}`}>{person.email}</ActionLink>
          {person.showPhone && person.phone && <a className="text-link" href={`tel:${person.phone.replace(/\s+/g, "")}`}>{person.phone}</a>}
          <a className="text-link" href={siteLinks().resume}>Resume ↗</a>
          {links.map((l) => <a key={l.label} className="text-link" href={l.href} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>)}
        </div>
      </div>
    </section>
  );
}
