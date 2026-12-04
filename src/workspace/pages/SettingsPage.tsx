import { useState } from "react";
import { api } from "../../admin/api";
import { SettingsTab } from "../../admin/SettingsTab";
import { useNav, type Me } from "../Workspace";
import { Btn, Callout, PageHeader, Prop } from "../ui";

export function SettingsPage() {
  const { me, setMe } = useNav();
  const [username, setUsername] = useState(me.username);
  const [pw, setPw] = useState({ current: "", next: "" });
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState("");
  const say = (tone: "ok" | "error", text: string) => setMsg({ tone, text });

  const saveUsername = async () => {
    try { setMe(await api<Me>("/app/account/username", { method: "PUT", json: { username } })); say("ok", "Username changed. Your old /u/ link stops working."); }
    catch (e) { say("error", (e as Error).message); }
  };
  const savePw = async () => {
    try { await api("/app/account/password", { method: "PUT", json: { current: pw.current, new: pw.next } }); setPw({ current: "", next: "" }); say("ok", "Password updated. Other devices were signed out."); setMe({ ...me, hasPassword: true }); }
    catch (e) { say("error", (e as Error).message); }
  };
  const del = async () => {
    try { await api("/app/account", { method: "DELETE", json: { confirm: confirmDel } }); location.href = "/"; }
    catch (e) { say("error", (e as Error).message); }
  };

  return (
    <div className="page">
      <PageHeader icon="⚙️" title="Settings" />
      {msg && <Callout tone={msg.tone} icon={msg.tone === "ok" ? "✓" : "⚠️"}>{msg.text}</Callout>}
      <section className="block">
        <h2>Account</h2>
        <div className="props">
          <Prop label="Email" icon="✉️"><span>{me.email}</span></Prop>
          <Prop label="Sign-in" icon="🔑"><span>{[me.hasPassword && "Password", me.google && "Google"].filter(Boolean).join(" + ") || "—"}</span></Prop>
          <Prop label="Plan" icon="🏷"><span className="pill">{me.plan}</span></Prop>
        </div>
        <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void saveUsername(); }}>
          <label className="row"><span className="muted">/u/</span><input className="il boxed" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} aria-label="Username" /></label>
          <Btn type="submit" disabled={username === me.username}>Change username</Btn>
        </form>
        <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void savePw(); }}>
          {me.hasPassword && <input className="il boxed" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} placeholder="Current password" aria-label="Current password" />}
          <input className="il boxed" type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} placeholder={me.hasPassword ? "New password (8+ chars)" : "Set a password (8+ chars)"} aria-label="New password" />
          <Btn type="submit" disabled={pw.next.length < 8}>{me.hasPassword ? "Change password" : "Set password"}</Btn>
        </form>
      </section>
      <div className="legacy"><SettingsTab /></div>
      <section className="block danger-zone">
        <h2>Delete account</h2>
        <p className="muted">Deletes your profile, resumes, versions, links, images and stored keys. This can't be undone. Type <strong>{me.username}</strong> to confirm.</p>
        <div className="row"><input className="il boxed" value={confirmDel} onChange={(e) => setConfirmDel(e.target.value)} aria-label="Type your username to confirm" />
          <Btn kind="danger" disabled={confirmDel !== me.username} onClick={del}>Delete everything</Btn></div>
      </section>
    </div>
  );
}
