import { useCallback, useState } from "react";
import { api } from "./api";
import { Status, fromError, type StatusState } from "./Status";
import { useLoad } from "./useLoad";

interface AISettings { provider: "anthropic" | "openai"; model: string; defaultModels: Record<string, string>; hasKey: boolean; keyHint: string; storageAvailable: boolean }

export function SettingsTab() {
  const load = useCallback(() => api<AISettings>("/admin/ai/settings"), []);
  const { data, setData, error } = useLoad(load);
  const [key, setKey] = useState("");
  const [status, setStatus] = useState<StatusState>({ kind: "idle" });
  if (error) return <p className="adm-error">{error}</p>;
  if (!data) return <p className="adm-muted">Loading…</p>;

  const save = async (extra: { clearKey?: boolean } = {}) => {
    setStatus({ kind: "busy" });
    try {
      const s = await api<AISettings>("/admin/ai/settings", { method: "PUT", json: { provider: data.provider, model: data.model, apiKey: key, ...extra } });
      setData(s); setKey(""); setStatus({ kind: "ok", text: extra.clearKey ? "Key removed." : "Saved." });
    } catch (e) { setStatus(fromError(e)); }
  };
  const test = async () => {
    setStatus({ kind: "busy" });
    try { const r = await api<{ reply: string; model: string }>("/admin/ai/test", { method: "POST" }); setStatus({ kind: "ok", text: `Connected to ${r.model}. Reply: “${r.reply}”` }); }
    catch (e) { setStatus(fromError(e)); }
  };

  return (
    <div className="adm-page">
      <div className="adm-bar"><div><h1>Settings</h1></div></div>
      <section className="adm-card">
        <h2>AI provider</h2>
        {!data.storageAvailable && <p className="adm-status error">APP_SECRET isn't set on the server, so keys can't be stored. Run <code>python -m backend.setup</code>.</p>}
        <div className="seg" role="radiogroup" aria-label="Provider">
          {(["anthropic", "openai"] as const).map((p) => (
            <button key={p} role="radio" aria-checked={data.provider === p} className={data.provider === p ? "on" : ""} onClick={() => setData({ ...data, provider: p })}>
              {p === "anthropic" ? "Claude (Anthropic)" : "OpenAI"}
            </button>
          ))}
        </div>
        <label className="sf-field"><span>Model</span>
          <input value={data.model} onChange={(e) => setData({ ...data, model: e.target.value })} placeholder={`Default: ${data.defaultModels[data.provider]}`} />
          <small>Leave empty for the default. Model names change; check your provider's docs if a call fails.</small>
        </label>
        <label className="sf-field"><span>API key {data.hasKey && <em>saved {data.keyHint}</em>}</span>
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={data.hasKey ? "Leave empty to keep the saved key" : "Paste your key"} />
          <small>Encrypted on the server (Fernet). Never sent back to the browser; only the last 4 characters are shown.</small>
        </label>
        <div className="adm-actions">
          <button className="adm-primary" onClick={() => save()} disabled={status.kind === "busy"}>Save</button>
          <button className="adm-ghost" onClick={test} disabled={!data.hasKey || status.kind === "busy"}>Test connection</button>
          {data.hasKey && <button className="adm-ghost danger" onClick={() => confirm("Remove the saved key?") && save({ clearKey: true })}>Remove key</button>}
        </div>
        <Status s={status} />
      </section>
      <section className="adm-card">
        <h2>Admin password</h2>
        <p className="adm-muted">The password lives in the server's environment as a scrypt hash (<code>ADMIN_PASSWORD_HASH</code>), not in the database. To change it, run <code>python -m backend.setup</code> and update the env var on Vercel.</p>
      </section>
    </div>
  );
}
