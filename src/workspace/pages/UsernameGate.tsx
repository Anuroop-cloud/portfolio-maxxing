import { useEffect, useState } from "react";
import { api } from "../../admin/api";
import type { Me } from "../Workspace";
import { Btn } from "../ui";

/** Google sign-ups arrive without a username; pick one before entering the workspace. */
export function UsernameGate({ me, onDone }: { me: Me; onDone: (m: Me) => void }) {
  const suggestion = (me.name || me.email.split("@")[0]).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
  const [u, setU] = useState(suggestion);
  const [avail, setAvail] = useState<{ available: boolean; reason: string } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!u) { setAvail(null); return; }
    const t = setTimeout(() => api<{ available: boolean; reason: string }>(`/auth/username-available?username=${encodeURIComponent(u)}`).then(setAvail).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [u]);
  const save = async () => {
    setErr("");
    try { onDone(await api<Me>("/app/account/username", { method: "PUT", json: { username: u } })); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="gate">
      <form className="gate-card" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h1>Claim your link</h1>
        <p className="muted">This is where recruiters will find you. You can change it later.</p>
        <label className="claim"><span>{location.host}/u/</span><input autoFocus value={u} onChange={(e) => setU(e.target.value.toLowerCase())} aria-label="Username" /></label>
        <p className={`small ${avail?.available ? "ok" : "err"}`} aria-live="polite">{avail ? (avail.available ? "Available ✓" : avail.reason) : " "}</p>
        {err && <p className="err">{err}</p>}
        <Btn type="submit" kind="primary" disabled={!avail?.available}>Continue</Btn>
      </form>
    </div>
  );
}
