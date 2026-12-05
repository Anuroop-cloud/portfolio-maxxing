import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Rich } from "../Rich";

/** Notion-like editing primitives: text that looks like text until you click it. */

export function InlineText({ value, onChange, placeholder, className = "", as = "input", label }: {
  value: string; onChange: (v: string) => void; placeholder?: string; className?: string; as?: "input" | "title"; label?: string;
}) {
  return (
    <input className={`il ${as === "title" ? "il-title" : ""} ${className}`} value={value} placeholder={placeholder}
      aria-label={label ?? placeholder} onChange={(e) => onChange(e.target.value)} spellCheck />
  );
}

/** Auto-growing textarea. */
export function InlineArea({ value, onChange, placeholder, className = "", label, minRows = 1 }: {
  value: string; onChange: (v: string) => void; placeholder?: string; className?: string; label?: string; minRows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return <textarea ref={ref} rows={minRows} className={`il il-area ${className}`} value={value} placeholder={placeholder}
    aria-label={label ?? placeholder} onChange={(e) => onChange(e.target.value)} spellCheck />;
}

/** Chips; Enter or comma adds, Backspace on empty removes the last. */
export function TagInput({ value, onChange, placeholder = "Add…", label, suggestions = [] }: {
  value: string[]; onChange: (v: string[]) => void; placeholder?: string; label?: string; suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const items = raw.split(",").map((s) => s.trim()).filter(Boolean).filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()));
    if (items.length) onChange([...value, ...items]);
    setDraft("");
  };
  const listId = useRef(`tags-${Math.random().toString(36).slice(2)}`).current;
  return (
    <div className="tags" role="group" aria-label={label}>
      {value.map((t, i) => (
        <span className="tag" key={t + i}>{t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
        </span>
      ))}
      <input value={draft} placeholder={value.length ? "" : placeholder} aria-label={label ?? placeholder} list={suggestions.length ? listId : undefined}
        onChange={(e) => { if (e.target.value.endsWith(",")) add(e.target.value); else setDraft(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); add(draft); }
          if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => draft && add(draft)} />
      {suggestions.length > 0 && <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>}
    </div>
  );
}

/** Bulleted list editor: each bullet is an auto-growing line; Enter makes a new bullet. */
export function BulletList({ value, onChange, placeholder = "Write a bullet. **bold** works.", label = "Bullets" }: {
  value: string[]; onChange: (v: string[]) => void; placeholder?: string; label?: string;
}) {
  const refs = useRef<(HTMLTextAreaElement | null)[]>([]);
  const [focus, setFocus] = useState<number | null>(null);
  useEffect(() => { if (focus !== null) { refs.current[focus]?.focus(); setFocus(null); } }, [focus, value.length]);
  // Size every box to its text, not just the one being typed in: otherwise long bullets open cut to one line.
  useLayoutEffect(() => {
    for (const t of refs.current) if (t) { t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; }
  }, [value]);
  const items = value.length ? value : [""];
  return (
    <ul className="bl" aria-label={label}>
      {items.map((b, i) => (
        <li key={i}>
          <span className="bl-dot" aria-hidden="true">•</span>
          <textarea ref={(el) => { refs.current[i] = el; }} rows={1} value={b} placeholder={i === 0 ? placeholder : ""}
            aria-label={`${label} ${i + 1}`}
            onInput={(e) => { const t = e.currentTarget; t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; }}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value.replace(/\n/g, " ") : x)).filter((x, j) => x || j === i))}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); const next = [...items]; next.splice(i + 1, 0, ""); onChange(next); setFocus(i + 1); }
              if (e.key === "Backspace" && !b && items.length > 1) { e.preventDefault(); onChange(items.filter((_, j) => j !== i)); setFocus(Math.max(0, i - 1)); }
            }} />
        </li>
      ))}
    </ul>
  );
}

export function Prop({ label, icon, children }: { label: string; icon?: string; children: ReactNode }) {
  return (
    <div className="prop">
      <div className="prop-label">{icon && <span aria-hidden="true">{icon}</span>}{label}</div>
      <div className="prop-value">{children}</div>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`toggle${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}><span /></button>
  );
}

export function PageHeader({ icon, title, subtitle, actions }: { icon: string; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="ph">
      <div className="ph-icon" aria-hidden="true">{icon}</div>
      <div className="ph-row">
        <h1 className="ph-title">{title}</h1>
        {actions && <div className="ph-actions">{actions}</div>}
      </div>
      {subtitle && <p className="ph-sub">{subtitle}</p>}
    </header>
  );
}

export function Callout({ icon = "💡", children, tone = "plain" }: { icon?: string; children: ReactNode; tone?: "plain" | "warn" | "ok" | "error" }) {
  return <div className={`callout ${tone}`} role={tone === "error" ? "alert" : undefined}><span aria-hidden="true">{icon}</span><div>{children}</div></div>;
}

export function Btn({ children, onClick, kind = "ghost", disabled, type = "button", title, small }: {
  children: ReactNode; onClick?: () => void; kind?: "primary" | "ghost" | "danger" | "quiet"; disabled?: boolean; type?: "button" | "submit"; title?: string; small?: boolean;
}) {
  return <button type={type} className={`btn ${kind}${small ? " sm" : ""}`} onClick={onClick} disabled={disabled} title={title}>{children}</button>;
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return <div className="empty"><div aria-hidden="true">{icon}</div><h3>{title}</h3>{children}</div>;
}

export function RichPreview({ text }: { text: string }) { return <Rich text={text} />; }

export function relTime(iso: string): string {
  if (!iso) return "";
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  if (d < 86400 * 30) return `${Math.floor(d / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function copy(text: string): Promise<boolean> {
  return navigator.clipboard?.writeText(text).then(() => true, () => false) ?? Promise.resolve(false);
}
