import { createContext, useContext, useEffect, useRef, useState } from "react";
import { api } from "./api";

/**
 * Generic editor that renders a form from the *shape of the JSON itself*:
 *   string → input/textarea · boolean → checkbox · string[] → textarea (one item per line)
 *   object → fieldset · object[] → reorderable, collapsible cards with add/remove
 * New list items are cloned (and blanked) from the shipped defaults, so the shape always
 * matches the backend schema. The same component edits site content and resumes.
 */
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };

/** For lists that must be filled from elsewhere (the master resume takes projects/experience/education
 *  only from the Profile): list path ("projects") -> the items you may add. Replaces the blank "+ Add". */
export interface AddOption { key: string; label: string; value: Json; used: boolean }
export interface AddSource { options: AddOption[]; noun: string; manageHref: string; manageLabel: string }
export const AddFromContext = createContext<Record<string, AddSource>>({});

/** Bookkeeping the server owns (resume links, see backend/links.py): never shown as fields. */
const HIDDEN_KEYS = new Set(["ref", "own", "id"]);
const LONG_KEYS = new Set(["summary", "description", "tagline", "jobDescription"]);
const UPLOAD_KEYS = new Set(["photo", "poster"]);
const SELECTS: Record<string, string[]> = { kind: ["video", "embed", "image"] };
const ORDERED_ENUMS = new Set(["sectionOrder"]);
const HINTS: Record<string, string> = {
  highlights: "One per line. Wrap key terms in **double asterisks** to bold them.",
  bullets: "One per line. Wrap key terms in **double asterisks** to bold them (as on your PDF).",
  evidence: "Project or company names. Exact project titles become links to that project.",
  src: "Video: a hosted .mp4 URL · Embed: a YouTube/Vimeo/Loom *embed* URL · Image: upload or URL.",
  watermark: "Up to 3 lines of giant background text (Jidou theme).",
  showPhone: "Off = your phone number is never sent to visitors.",
  featured: "Show this project in Selected Work.",
  slug: "Lowercase letters, numbers and dashes. Used in links (#project-slug).",
};

export const humanize = (k: string) =>
  k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

const isObj = (v: Json): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Blank copy of a template value (keeps structure + enum-ish defaults). */
function blank(v: Json, key = ""): Json {
  if (typeof v === "string") return key === "kind" ? v : key === "slug" ? `new-${Date.now() % 100000}` : "";
  if (typeof v === "boolean") return key === "featured" ? true : false;
  if (typeof v === "number") return 0;
  if (Array.isArray(v)) return [];
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blank(x, k)]));
  return null;
}

/** Walk the defaults along a path (array indices → 0) to find a template for new items. */
function templateAt(defaults: Json | undefined, path: (string | number)[]): Json | undefined {
  let cur: Json | undefined = defaults;
  for (const p of path) {
    if (cur === undefined || cur === null) return undefined;
    if (Array.isArray(cur)) cur = cur[0];
    else if (isObj(cur)) cur = cur[p as string];
    else return undefined;
  }
  return Array.isArray(cur) ? cur[0] : undefined;
}

const titleOf = (v: Json, i: number) => {
  if (isObj(v)) for (const k of ["title", "name", "company", "label", "school"]) {
    const s = v[k];
    if (typeof s === "string" && s.trim()) return s.replace(/\*\*/g, "");
  }
  return `Item ${i + 1}`;
};

interface FieldProps {
  name: string;
  value: Json;
  onChange: (v: Json) => void;
  path: (string | number)[];
  defaults?: Json;
  depth?: number;
}

export function SchemaForm({ value, onChange, defaults, path = [] }: { value: Json; onChange: (v: Json) => void; defaults?: Json; path?: (string | number)[] }) {
  if (!isObj(value)) return null;
  return (
    <div className="sf">
      {Object.entries(value).filter(([k]) => !HIDDEN_KEYS.has(k)).map(([k, v]) => (
        <Field key={k} name={k} value={v} path={[...path, k]} defaults={defaults} depth={0}
               onChange={(nv) => onChange({ ...value, [k]: nv })} />
      ))}
    </div>
  );
}

function Field({ name, value, onChange, path, defaults, depth = 0 }: FieldProps) {
  const id = `f-${path.join("-")}`;
  const hint = HINTS[name];

  if (typeof value === "boolean") {
    return (
      <label className="sf-check">
        <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
        <span>{humanize(name)}</span>{hint && <small>{hint}</small>}
      </label>
    );
  }

  if (typeof value === "string") {
    if (SELECTS[name]) {
      return (
        <label className="sf-field" htmlFor={id}>
          <span>{humanize(name)}</span>
          <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
            {SELECTS[name].map((o) => <option key={o}>{o}</option>)}
          </select>
        </label>
      );
    }
    const long = LONG_KEYS.has(name) || value.length > 90;
    return (
      <label className="sf-field" htmlFor={id}>
        <span>{humanize(name)}</span>
        <div className="sf-row">
          {long
            ? <textarea id={id} value={value} rows={Math.min(8, Math.max(2, Math.ceil(value.length / 80)))} onChange={(e) => onChange(e.target.value)} />
            : <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />}
          {(UPLOAD_KEYS.has(name) || name === "src") && <UploadButton onUploaded={onChange} />}
        </div>
        {hint && <small>{hint}</small>}
      </label>
    );
  }

  if (Array.isArray(value)) {
    if (ORDERED_ENUMS.has(name)) return <OrderList name={name} value={value as string[]} onChange={onChange} />;
    const tpl = templateAt(defaults, path);
    const isStrings = value.every((x) => typeof x === "string") && (value.length > 0 || typeof tpl === "string" || tpl === undefined);
    if (isStrings) return <LinesField id={id} name={name} value={value as string[]} onChange={onChange} hint={hint} />;
    return <ObjectList name={name} value={value} onChange={onChange} path={path} defaults={defaults} template={tpl} depth={depth} />;
  }

  if (isObj(value)) {
    return (
      <fieldset className={`sf-group depth-${depth}`}>
        <legend>{humanize(name)}</legend>
        {Object.entries(value).filter(([k]) => !HIDDEN_KEYS.has(k)).map(([k, v]) => (
          <Field key={k} name={k} value={v} path={[...path, k]} defaults={defaults} depth={depth + 1}
                 onChange={(nv) => onChange({ ...value, [k]: nv })} />
        ))}
      </fieldset>
    );
  }
  return null;
}

/** string[] as a textarea; keeps local text so typing a trailing newline works. */
function LinesField({ id, name, value, onChange, hint }: { id: string; name: string; value: string[]; onChange: (v: Json) => void; hint?: string }) {
  const [text, setText] = useState(value.join("\n"));
  const emitted = useRef<string[] | null>(null);
  // Resync only when the value changed from outside (reload, AI draft), not from our own typing.
  useEffect(() => { if (value !== emitted.current) setText(value.join("\n")); }, [value]);
  const long = value.some((v) => v.length > 60);
  return (
    <label className="sf-field" htmlFor={id}>
      <span>{humanize(name)} <em>{value.length}</em></span>
      <textarea id={id} value={text} rows={Math.min(12, Math.max(long ? 4 : 2, text.split("\n").length + (long ? 2 : 0)))}
                className={long ? "" : "sf-short"}
                onChange={(e) => {
                  const items = e.target.value.split("\n").map((l) => l.trim()).filter(Boolean);
                  emitted.current = items; setText(e.target.value); onChange(items);
                }} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

function ObjectList({ name, value, onChange, path, defaults, template, depth }: {
  name: string; value: Json[]; onChange: (v: Json) => void; path: (string | number)[]; defaults?: Json; template?: Json; depth: number;
}) {
  const source = useContext(AddFromContext)[path.join(".")];
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value]; [next[i], next[j]] = [next[j], next[i]]; onChange(next);
  };
  const add = () => {
    const base = template ?? value[0];
    if (base !== undefined) onChange([...value, blank(base)]);
  };
  return (
    <fieldset className={`sf-group sf-list depth-${depth}`}>
      <legend>{humanize(name)} <em>{value.length}</em></legend>
      {value.map((item, i) => (
        <details key={i} className="sf-item">
          <summary>
            <span className="sf-item-title">{titleOf(item, i)}</span>
            {isObj(item) && typeof item.ref === "string" && !item.ref.startsWith("m:") && item.ref && (
              Array.isArray(item.own) && item.own.length > 0
                ? <span className="sf-link own" title={`Changed here: ${(item.own as string[]).join(", ")}. The rest follows Profile.`} onClick={(e) => e.preventDefault()}>
                    edited here <button type="button" onClick={() => onChange(value.map((x, j) => (j === i ? { ...(x as Obj), own: [] } : x)))}>Reset to Profile</button></span>
                : <span className="sf-link" title="Linked to Profile: edits there show up here">linked</span>)}
            <span className="sf-item-actions" onClick={(e) => e.preventDefault()}>
              <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" aria-label="Move down" disabled={i === value.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" aria-label="Remove" className="danger"
                      onClick={() => { if (confirm(`Remove "${titleOf(item, i)}"?`)) onChange(value.filter((_, j) => j !== i)); }}>✕</button>
            </span>
          </summary>
          <div className="sf-item-body">
            {isObj(item) && Object.entries(item).filter(([k]) => !HIDDEN_KEYS.has(k)).map(([k, v]) => (
              <Field key={k} name={k} value={v} path={[...path, i, k]} defaults={defaults} depth={depth + 1}
                     onChange={(nv) => onChange(value.map((x, j) => (j === i ? { ...(x as Obj), [k]: nv } : x)))} />
            ))}
          </div>
        </details>
      ))}
      {source ? (
        <div className="sf-add-from">
          <select className="sf-add" value="" aria-label={`Add ${source.noun} from your profile`}
                  onChange={(e) => { const o = source.options.find((x) => x.key === e.target.value); if (o) onChange([...value, o.value]); }}>
            <option value="">+ Add {source.noun} from your profile…</option>
            {source.options.map((o) => <option key={o.key} value={o.key} disabled={o.used}>{o.label}{o.used ? " (already here)" : ""}</option>)}
          </select>
          <a href={source.manageHref}>{source.options.length ? "Not listed? " : ""}{source.manageLabel} →</a>
        </div>
      ) : (
        <button type="button" className="sf-add" onClick={add} disabled={template === undefined && !value.length}>+ Add {humanize(name).replace(/s$/, "").toLowerCase()}</button>
      )}
    </fieldset>
  );
}

function OrderList({ name, value, onChange }: { name: string; value: string[]; onChange: (v: Json) => void }) {
  const move = (i: number, d: number) => {
    const j = i + d; if (j < 0 || j >= value.length) return;
    const n = [...value]; [n[i], n[j]] = [n[j], n[i]]; onChange(n);
  };
  return (
    <fieldset className="sf-group">
      <legend>{humanize(name)}</legend>
      <ol className="sf-order">
        {value.map((v, i) => (
          <li key={v}><span>{humanize(v)}</span>
            <button type="button" aria-label={`Move ${v} up`} disabled={!i} onClick={() => move(i, -1)}>↑</button>
            <button type="button" aria-label={`Move ${v} down`} disabled={i === value.length - 1} onClick={() => move(i, 1)}>↓</button>
          </li>
        ))}
      </ol>
    </fieldset>
  );
}

function UploadButton({ onUploaded }: { onUploaded: (url: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) { alert("Max 4 MB. Compress the image first (e.g. squoosh.app)."); return; }
    setBusy(true);
    try {
      const r = await api<{ url: string }>("/app/media", { method: "POST", body: f, headers: { "content-type": f.type } });
      onUploaded(r.url);
    } catch (e) { alert((e as Error).message); }
    finally { setBusy(false); if (ref.current) ref.current.value = ""; }
  };
  return (
    <>
      <button type="button" className="sf-upload" disabled={busy} onClick={() => ref.current?.click()}>{busy ? "Uploading…" : "Upload image"}</button>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
    </>
  );
}
