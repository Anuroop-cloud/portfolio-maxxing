import { useState } from "react";
import { THEMES } from "../../themes";
import { useNav } from "../Workspace";
import { useStore } from "../store";
import { Btn, Callout, PageHeader, Toggle, copy } from "../ui";

export function AppearancePage() {
  const { site, update } = useStore();
  const { me, go } = useNav();
  const [copied, setCopied] = useState(false);
  if (!site) return <p className="muted page">Loading…</p>;
  const url = `${location.origin}/u/${me.username}`;
  const thin = !site.content.person.name || site.content.projects.length + site.content.experience.length === 0;
  return (
    <div className="page">
      <PageHeader icon="🎨" title="Publish & theme" subtitle="Same content, different design. Switch any time; nothing is lost." />
      <section className="block publish">
        <div className="row spread wrap">
          <div>
            <h2>{site.published ? "Your page is live" : "Your page is private"}</h2>
            <p className="muted mono">{url}</p>
          </div>
          <div className="row">
            <Toggle checked={site.published} onChange={(v) => update((s) => ({ ...s, published: v }))} label="Published" />
            <strong>{site.published ? "Published" : "Draft"}</strong>
          </div>
        </div>
        {!site.published && thin && <Callout tone="warn" icon="⚠️">Your page is nearly empty. <button className="link-btn" onClick={() => go("imports")}>Import something first</button>, or publish anyway.</Callout>}
        <div className="row">
          <a className="btn sm" href="/preview" target="_blank" rel="noopener">👁 Preview as a recruiter</a>
          {site.published && <><a className="btn sm" href={url} target="_blank" rel="noopener">Open live page ↗</a>
            <Btn small onClick={async () => { setCopied(await copy(url)); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied ✓" : "Copy link"}</Btn></>}
        </div>
      </section>
      <div className="themes">
        {THEMES.filter((t) => !t.hidden).map((t) => {
          const on = site.theme === t.id;
          return (
            <button key={t.id} className={`theme${on ? " on" : ""}`} aria-pressed={on} onClick={() => update((s) => ({ ...s, theme: t.id }))}>
              <span className="theme-sw" style={{ background: t.swatch[0], color: t.swatch[1] }} aria-hidden="true">
                <b>Aa</b><i style={{ background: t.swatch[1] }} /><i className="short" style={{ background: t.swatch[1] }} /><em style={{ background: t.swatch[2] }} />
              </span>
              <span className="theme-name">{t.name}{on && " ✓"}</span>
              <small>{t.description}</small>
              <a className="small" href={`/preview?theme=${t.id}`} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>Preview ↗</a>
            </button>
          );
        })}
      </div>
      <label className="row block">
        <Toggle checked={site.allowThemeSwitch} onChange={(v) => update((s) => ({ ...s, allowThemeSwitch: v }))} label="Let visitors switch themes" />
        <Toggle checked={site.showGitHub ?? true} onChange={(v) => update((s) => ({ ...s, showGitHub: v }))} label="Show my GitHub stats and contribution graph" />
        <span><strong>Let visitors switch themes</strong><br /><small className="muted">Adds a picker to your footer. Their choice stays in their browser.</small></span>
      </label>
    </div>
  );
}
