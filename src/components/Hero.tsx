import type { PortfolioContent } from "../content/types";
import { ActionLink } from "./ActionLink";

export function Hero({ content }: { content: PortfolioContent }) {
  const { person, hero } = content;
  const [first, ...rest] = person.name.split(" ");

  return (
    <section className="hero-section" id="hero">
      <div className="hero-grid-lines" aria-hidden="true">
        <div className="grid-line" /><div className="grid-line" /><div className="grid-line" /><div className="grid-line" />
      </div>
      <div className="hero-spotlight" aria-hidden="true" />
      <div className="hero-bg-watermark-layer" aria-hidden="true">
        {hero.watermark.map((line, i) => (
          <div key={line} className={`bg-watermark-line line-${(i % 3) + 1}`}>{line}</div>
        ))}
      </div>

      <div className="hero-fg-layer">
        <div className="hero-fg-left">
          {hero.badge && <div className="hero-fg-badge"><span className="badge-dot" /><span>{hero.badge}</span></div>}
          <h1 className="hero-fg-headline">
            <span className="hl-line">{first}</span>
            <span className="hl-line">{rest.join(" ")}</span>
          </h1>
          <div className="hero-fg-subheadline">
            {person.focus.map((f) => <span className="sub-word" key={f}>{f}</span>)}
          </div>
          <ActionLink href="#work">View work</ActionLink>
        </div>

        <div className="hero-portrait-wrapper">
          <figure className={`hero-portrait${person.photo ? "" : " is-empty"}`}>
            {person.photo
              ? <img src={person.photo} alt={`Portrait of ${person.name}`} width={560} height={700} fetchPriority="high" />
              : <figcaption className="portrait-placeholder"><span className="portrait-initials">{person.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}</span></figcaption>}
            <span className="portrait-corner tl" aria-hidden="true" /><span className="portrait-corner tr" aria-hidden="true" />
            <span className="portrait-corner bl" aria-hidden="true" /><span className="portrait-corner br" aria-hidden="true" />
          </figure>
        </div>

        <div className="hero-fg-right">
          {person.summary && <div className="hero-editorial-panel"><p className="editorial-quote">{person.summary}</p></div>}
          {(hero.statusLine || hero.tags.length > 0) && <div className="hero-telemetry-status">
            {hero.statusLine && <div className="status-live-indicator">
              <span className="status-dot-pulse" /><span className="status-kernel-text">{hero.statusLine}</span>
            </div>}
            <div className="telemetry-tags">{hero.tags.map((t) => <span className="telemetry-tag" key={t}>{t}</span>)}</div>
          </div>}
        </div>
        <div className="hero-ground-gradient" aria-hidden="true" />
      </div>

      {hero.strip.length > 0 && <div className="hero-strip">
        <ul className="hero-strip-items">{hero.strip.map((s) => <li className="strip-item" key={s}>{s}</li>)}</ul>
      </div>}
    </section>
  );
}
