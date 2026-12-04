import { useRef, useState } from "react";
import { api } from "../../admin/api";
import { removeAt, setAt, useStore } from "../store";
import { Btn, InlineArea, InlineText, Prop, TagInput, Toggle } from "../ui";

export function ProfilePage() {
  const { site, updateContent } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [upErr, setUpErr] = useState("");
  if (!site) return <p className="muted page">Loading…</p>;
  const c = site.content;
  const p = c.person;
  const setP = (patch: Partial<typeof p>) => updateContent((x) => ({ ...x, person: { ...x.person, ...patch } }));

  const upload = async (f: File) => {
    setUpErr("");
    try {
      const r = await api<{ url: string }>("/app/media", { method: "POST", body: f, headers: { "content-type": f.type } });
      setP({ photo: r.url });
    } catch (e) { setUpErr((e as Error).message); }
  };

  return (
    <div className="page">
      <div className="profile-head">
        <button className="avatar-up" onClick={() => fileRef.current?.click()} aria-label="Upload photo">
          {p.photo ? <img src={p.photo} alt="" /> : <span>{(p.name || "?").split(" ").map((w) => w[0]).join("").slice(0, 2)}</span>}
          <em>Change</em>
        </button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        <div className="grow">
          <InlineText as="title" value={p.name} onChange={(v) => setP({ name: v })} placeholder="Your name" label="Name" />
          <InlineText className="il-lead" value={p.headline} onChange={(v) => setP({ headline: v })} placeholder="Headline — e.g. Backend & AI systems engineer" label="Headline" />
        </div>
      </div>
      {upErr && <p className="err">{upErr}</p>}
      <div className="props">
        <Prop label="Location" icon="📍"><InlineText value={p.location} onChange={(v) => setP({ location: v })} placeholder="City, Country" label="Location" /></Prop>
        <Prop label="Email" icon="✉️"><InlineText value={p.email} onChange={(v) => setP({ email: v })} placeholder="you@example.com" label="Email" /></Prop>
        <Prop label="Phone" icon="📞">
          <div className="row"><InlineText value={p.phone} onChange={(v) => setP({ phone: v })} placeholder="+91 …" label="Phone" />
            <span className="muted small">Show publicly</span><Toggle checked={p.showPhone} onChange={(v) => setP({ showPhone: v })} label="Show phone publicly" /></div>
        </Prop>
        <Prop label="Focus" icon="🎯"><TagInput value={p.focus} onChange={(v) => setP({ focus: v.slice(0, 6) })} placeholder="Backend, AI agents…" label="Focus areas" /></Prop>
        <Prop label="Status" icon="🟢"><InlineText value={c.hero.statusLine} onChange={(v) => updateContent((x) => ({ ...x, hero: { ...x.hero, statusLine: v } }))} placeholder="e.g. Open to summer 2027 internships" label="Status line" /></Prop>
      </div>

      <section className="block">
        <h2>Summary</h2>
        <InlineArea value={p.summary} onChange={(v) => setP({ summary: v })} placeholder="Two or three sentences: what you build, and what you want to build next." minRows={2} label="Summary" />
      </section>

      <section className="block">
        <div className="block-head"><h2>Links</h2><Btn small kind="quiet" onClick={() => setP({ links: [...p.links, { label: "", href: "" }] })}>+ Add link</Btn></div>
        {p.links.map((l, i) => (
          <div className="link-row" key={i}>
            <InlineText value={l.label} onChange={(v) => setP({ links: setAt(p.links, i, { ...l, label: v }) })} placeholder="GitHub" label={`Link ${i + 1} label`} />
            <InlineText value={l.href} onChange={(v) => setP({ links: setAt(p.links, i, { ...l, href: v }) })} placeholder="https://…" label={`Link ${i + 1} URL`} />
            <button className="x" aria-label="Remove link" onClick={() => setP({ links: removeAt(p.links, i) })}>×</button>
          </div>
        ))}
        {p.links.length === 0 && <p className="muted">No links yet.</p>}
      </section>

      <section className="block">
        <div className="block-head"><h2>Skills</h2><Btn small kind="quiet" onClick={() => updateContent((x) => ({ ...x, skills: [...x.skills, { label: "", items: [] }] }))}>+ Add group</Btn></div>
        {c.skills.map((g, i) => (
          <div className="skill-row" key={i}>
            <InlineText value={g.label} onChange={(v) => updateContent((x) => ({ ...x, skills: setAt(x.skills, i, { ...g, label: v }) }))} placeholder="Group (e.g. Backend)" label={`Skill group ${i + 1}`} />
            <TagInput value={g.items} onChange={(v) => updateContent((x) => ({ ...x, skills: setAt(x.skills, i, { ...g, items: v }) }))} label={`${g.label || "Group"} skills`} />
            <button className="x" aria-label="Remove group" onClick={() => updateContent((x) => ({ ...x, skills: removeAt(x.skills, i) }))}>×</button>
          </div>
        ))}
      </section>

      <section className="block">
        <div className="block-head"><h2>About</h2><Btn small kind="quiet" onClick={() => updateContent((x) => ({ ...x, about: { paragraphs: [...x.about.paragraphs, ""] } }))}>+ Paragraph</Btn></div>
        {c.about.paragraphs.map((para, i) => (
          <div className="para-row" key={i}>
            <InlineArea value={para} onChange={(v) => updateContent((x) => ({ ...x, about: { paragraphs: setAt(x.about.paragraphs, i, v) } }))} placeholder="Tell your story…" label={`About paragraph ${i + 1}`} />
            <button className="x" aria-label="Remove paragraph" onClick={() => updateContent((x) => ({ ...x, about: { paragraphs: removeAt(x.about.paragraphs, i) } }))}>×</button>
          </div>
        ))}
      </section>
    </div>
  );
}
