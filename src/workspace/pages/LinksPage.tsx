import { useCallback, useEffect, useState } from "react";
import { api } from "../../admin/api";
import { Btn, Callout, Empty, InlineText, PageHeader, Toggle, copy, relTime } from "../ui";

interface LinkRow { token: string; label: string; versionId: string; versionTitle: string; views: number; lastViewAt: string; createdAt: string; revoked: boolean; showPhone: boolean }
interface View { at: string; bot: boolean; referrer: string; mobile: boolean }

export function LinksPage() {
  const [links, setLinks] = useState<LinkRow[] | null>(null);
  const [versions, setVersions] = useState<{ id: string; title: string }[]>([]);
  const [label, setLabel] = useState("");
  const [versionId, setVersionId] = useState("");
  const [showPhone, setShowPhone] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const [open, setOpen] = useState<{ token: string; views: View[] } | null>(null);
  const load = useCallback(() => { api<LinkRow[]>("/app/links").then(setLinks).catch((e) => setErr((e as Error).message)); }, []);
  useEffect(() => { load(); api<{ id: string; title: string }[]>("/app/resume/versions").then(setVersions).catch(() => {}); }, [load]);

  const create = async () => {
    setErr("");
    try {
      const l = await api<LinkRow>("/app/links", { method: "POST", json: { label: label.trim(), versionId, showPhone } });
      setLabel(""); load();
      if (await copy(`${location.origin}/r/${l.token}`)) { setCopied(l.token); setTimeout(() => setCopied(""), 2000); }
    } catch (e) { setErr((e as Error).message); }
  };
  const url = (t: string) => `${location.origin}/r/${t}`;

  return (
    <div className="page">
      <PageHeader icon="🔗" title="Tracked links" subtitle="One link per application. When a recruiter opens it, you see it here. Your own visits and link-preview bots aren't counted." />
      <section className="block">
        <h2>New link</h2>
        <div className="row wrap">
          <InlineText className="boxed grow" value={label} onChange={setLabel} placeholder="Who it's for — e.g. Razorpay SDE intern (only you see this)" label="Link label" />
          <select className="il boxed" value={versionId} onChange={(e) => setVersionId(e.target.value)} aria-label="Resume version">
            <option value="">Master resume (always current)</option>
            {versions.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
          </select>
          <label className="row small"><Toggle checked={showPhone} onChange={setShowPhone} label="Include phone number" />Phone</label>
          <Btn kind="primary" disabled={!label.trim()} onClick={create}>Create &amp; copy</Btn>
        </div>
      </section>
      {err && <Callout tone="error" icon="⚠️">{err}</Callout>}
      {links && links.length === 0 && <Empty icon="🔗" title="No links yet"><p>Make one for each application, so you know which ones got opened.</p></Empty>}
      {links && links.length > 0 && (
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>For</th><th>Resume</th><th>Opens</th><th>Last opened</th><th /></tr></thead>
            <tbody>{links.map((l) => (
              <tr key={l.token} className={l.revoked ? "muted" : ""}>
                <td><strong>{l.label}</strong><div className="small muted mono">/r/{l.token}</div></td>
                <td className="small">{l.revoked ? "Turned off (version deleted)" : l.versionTitle}</td>
                <td><button className="link-btn" onClick={async () => setOpen({ token: l.token, views: await api<View[]>(`/app/links/${l.token}/views`) })}>{l.views}</button></td>
                <td className="small">{l.lastViewAt ? relTime(l.lastViewAt) : "Not yet"}</td>
                <td className="row">
                  <Btn small onClick={async () => { if (await copy(url(l.token))) { setCopied(l.token); setTimeout(() => setCopied(""), 1500); } }}>{copied === l.token ? "Copied ✓" : "Copy"}</Btn>
                  <a className="btn quiet sm" href={`/r/${l.token}`} target="_blank" rel="noopener">Open</a>
                  <Btn small kind="danger" onClick={async () => { if (confirm("Delete this link? Anyone with it will get a 'not found' page.")) { await api(`/app/links/${l.token}`, { method: "DELETE" }); load(); } }}>Delete</Btn>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {open && (
        <section className="block">
          <div className="block-head"><h2>Opens for /r/{open.token}</h2><Btn small kind="quiet" onClick={() => setOpen(null)}>Close</Btn></div>
          {open.views.length === 0 ? <p className="muted">No opens yet.</p> : (
            <ul className="views">{open.views.map((v, i) => (
              <li key={i}>{new Date(v.at).toLocaleString()} · {v.mobile ? "📱 phone" : "💻 desktop"}{v.referrer && ` · from ${v.referrer}`}{v.bot && <span className="pill">preview bot</span>}</li>
            ))}</ul>
          )}
          <p className="muted small">We store the time, device type and referring site. No IP addresses.</p>
        </section>
      )}
    </div>
  );
}
