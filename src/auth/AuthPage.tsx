import { useEffect, useState } from "react";
import "../landing/landing.css";
import "./auth.css";

interface Cfg { appName: string; google: boolean; signupsOpen: boolean }

async function post(path: string, body: unknown) {
  const r = await fetch(`/api${path}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = data?.detail;
    const msg = typeof d === "string" ? d
      : Array.isArray(d) ? d.map((x: { loc?: string[]; msg?: string }) => {
          const m = x.msg ?? "";
          // Our own validators raise readable sentences; Pydantic prefixes them with "Value error, ".
          return m.startsWith("Value error, ") ? m.slice(13) : `${(x.loc ?? []).slice(-1)[0]}: ${m}`;
        }).join(" · ")
      : `Something went wrong (${r.status}).`;
    throw new Error(msg);
  }
  return data;
}

/** Only same-site paths are allowed as ?next= (an open redirect would make phishing links look like ours). */
const safeNext = () => {
  const n = new URLSearchParams(location.search).get("next") ?? "";
  return /^\/(?!\/)[\w\-/]*$/.test(n) ? n : "/app";
};

export function AuthPage({ mode }: { mode: "login" | "signup" }) {
  const q = new URLSearchParams(location.search);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [form, setForm] = useState({ name: "", username: (q.get("u") ?? "").slice(0, 30), email: "", password: "" });
  const [avail, setAvail] = useState<{ available: boolean; reason: string } | null>(null);
  const [err, setErr] = useState(q.get("error") === "google" ? "Google sign-in didn't complete. Try again." : q.get("error") === "closed" ? "Sign-ups are closed right now." : "");
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const signup = mode === "signup";

  useEffect(() => {
    document.title = signup ? "Create your page" : "Sign in";
    fetch("/api/auth/config").then((r) => r.json()).then(setCfg).catch(() => {});
    fetch("/api/me", { credentials: "same-origin" }).then((r) => { if (r.ok) location.replace(safeNext()); }).catch(() => {});
  }, [signup]);
  useEffect(() => {
    if (!signup || form.username.length < 3) { setAvail(null); return; }
    const t = setTimeout(() => fetch(`/api/auth/username-available?username=${encodeURIComponent(form.username)}`).then((r) => r.json()).then(setAvail).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [form.username, signup]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      if (signup) await post("/auth/signup", form);
      else await post("/auth/login", { email: form.email, password: form.password });
      location.href = signup ? "/app/imports" : safeNext();
    } catch (e2) { setErr((e2 as Error).message); setBusy(false); }
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: k === "username" ? e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") : e.target.value });

  return (
    <div className="lp auth">
      <header className="lp-nav"><a className="lp-logo" href="/"><span className="lp-mark" aria-hidden="true" />proofolio</a></header>
      <main className="auth-main">
        <form className="auth-card" onSubmit={submit} noValidate>
          <h1>{signup ? <>Make your page.<br /><em>Bring receipts.</em></> : <>Welcome back.</>}</h1>
          {cfg?.google && (
            <>
              <a className="auth-google" href="/api/auth/google/start">
                <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
                Continue with Google
              </a>
              <div className="auth-or"><span>or</span></div>
            </>
          )}
          {signup && (
            <>
              <label>Your name<input autoComplete="name" value={form.name} onChange={set("name")} placeholder="Ada Lovelace" /></label>
              <label>Your link
                <span className="auth-claim"><span>/u/</span><input required minLength={3} maxLength={30} value={form.username} onChange={set("username")} placeholder="ada" aria-describedby="u-hint" /></span>
                <small id="u-hint" className={avail ? (avail.available ? "ok" : "bad") : ""} aria-live="polite">{avail ? (avail.available ? "Available ✓" : avail.reason) : "3–30 lowercase letters, numbers, hyphens."}</small>
              </label>
            </>
          )}
          <label>Email<input type="email" required autoComplete="email" value={form.email} onChange={set("email")} placeholder="you@example.com" /></label>
          <label>Password
            <span className="auth-pw">
              <input type={showPw ? "text" : "password"} required minLength={signup ? 8 : 1} autoComplete={signup ? "new-password" : "current-password"} value={form.password} onChange={set("password")} placeholder={signup ? "8+ characters" : ""} aria-describedby={signup ? "pw-hint" : undefined} />
              <button type="button" className="auth-pw-toggle" onClick={() => setShowPw(!showPw)} aria-pressed={showPw} aria-label={showPw ? "Hide password" : "Show password"}>{showPw ? "Hide" : "Show"}</button>
            </span>
            {signup && <small id="pw-hint" className={form.password.length >= 8 ? "ok" : ""}>{form.password.length >= 8 ? "Good to go ✓" : "8+ characters. No symbols needed — three random words work great."}</small>}
          </label>
          {err && <p className="auth-err" role="alert">{err}</p>}
          <button className="auth-submit" disabled={busy || (signup && avail?.available === false)}>{busy ? "…" : signup ? "Create account" : "Sign in"}</button>
          <p className="auth-switch">{signup ? <>Have an account? <a href="/login">Sign in</a></> : <>New here? <a href="/signup">Create your page</a></>}</p>
          {signup && <p className="auth-fine">By signing up you agree to keep your resume honest. You can export or delete everything any time.</p>}
        </form>
      </main>
    </div>
  );
}
