import { useState } from "react";
import { api } from "./api";

export function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try { await api("/admin/login", { method: "POST", json: { password } }); onLoggedIn(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); setPassword(""); }
  };
  return (
    <div className="adm-login">
      <form onSubmit={submit} className="adm-card">
        <h1>Sign in</h1>
        <label className="sf-field"><span>Password</span>
          <input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="adm-error" role="alert">{error}</p>}
        <button className="adm-primary" disabled={busy || !password}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="adm-muted">5 wrong attempts locks sign-in for 15 minutes.</p>
      </form>
    </div>
  );
}
