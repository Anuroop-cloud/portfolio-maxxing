import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../admin/api";

type Field = HTMLInputElement | HTMLTextAreaElement;
interface Open { el: Field; slash: number; lineStart: number; top: number; left: number }
interface Result { text: string; warnings: string[] }

const COMMANDS = [
  { id: "shorten", label: "Shorten", hint: "Same facts, fewer words" },
  { id: "punchier", label: "Make it punchier", hint: "Strong verb first, result up front" },
  { id: "keywords", label: "Make tools explicit", hint: "Name the tech it already uses, scannable" },
  { id: "fix", label: "Fix grammar", hint: "Nothing else changes" },
  { id: "summarize", label: "Summarize", hint: "One or two sentences" },
];
const SKIP_TYPES = new Set(["password", "email", "url", "number", "search", "tel", "checkbox", "radio", "file"]);

function eligible(t: EventTarget | null): t is Field {
  if (t instanceof HTMLTextAreaElement) return !t.closest("[data-no-slash]") && !!t.closest(".ws");
  return t instanceof HTMLInputElement && !SKIP_TYPES.has(t.type) && !t.closest("[data-no-slash]") && !!t.closest(".ws");
}

/** Change a React-controlled field: set the DOM value the way the browser would, then fire `input`
 *  so React's onChange runs and the app's state (and autosave) picks it up. */
function setFieldValue(el: Field, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function labelOf(el: Field): string {
  const lab = el.closest("label")?.querySelector("span")?.textContent ?? el.getAttribute("aria-label") ?? el.placeholder ?? "";
  return lab.trim().slice(0, 80);
}

/**
 * "/" at the start of a field or after a space opens a small AI menu for that field (the current
 * line, in multi-line fields). Typing after "/" filters the commands or becomes a free-form request.
 * Nothing changes until you press Replace or Insert below.
 */
export function SlashAI() {
  const [open, setOpen] = useState<Open | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const openRef = useRef<Open | null>(null); openRef.current = open;
  const resultRef = useRef<Result | null>(null); resultRef.current = result;
  const queryRef = useRef(""); queryRef.current = query;

  const close = useCallback(() => { setOpen(null); setQuery(""); setResult(null); setErr(""); setBusy(false); setActive(0); }, []);
  /** Discard = put the field back exactly as it was before you typed "/…". */
  const discard = () => {
    const o = openRef.current;
    if (o && o.el.value[o.slash] === "/") {
      const v = o.el.value;
      setFieldValue(o.el, v.slice(0, o.slash) + v.slice(o.slash + 1 + queryRef.current.length));
      o.el.focus();
    }
    close();
  };
  const options = [
    ...COMMANDS.filter((c) => !query || c.label.toLowerCase().includes(query.toLowerCase())),
    ...(query.trim() ? [{ id: "free", label: `Ask AI: “${query.trim()}”`, hint: "Your own instruction" }] : []),
  ];

  // The text this request is about: the line the "/" is on (multi-line fields) or the whole value,
  // minus the "/query" itself. Read fresh from the field each time; it changes as you type.
  const span = (o: Open) => {
    const v = o.el.value;
    const qEnd = o.slash + 1 + queryRef.current.length;
    const nl = v.indexOf("\n", qEnd);
    const lineEnd = nl < 0 ? v.length : nl;
    return { before: v.slice(o.lineStart, o.slash), after: v.slice(qEnd, lineEnd), v, qEnd, lineEnd };
  };
  // One bullet per textarea (Projects' bullet editor) can't take a second line; one-item-per-line lists can.
  const canInsertBelow = (el: Field) => el instanceof HTMLTextAreaElement && !el.closest(".bl");

  const run = async (id: string) => {
    const o = openRef.current; if (!o) return;
    const { before, after } = span(o);
    const text = (before + after).trim();
    if (!text) { setErr("Write something first, then type / to improve it."); return; }
    setBusy(true); setErr("");
    try {
      const res = await api<Result>("/app/ai/assist", { method: "POST",
        json: { text, instruction: id === "free" ? query.trim() : id, context: labelOf(o.el) } });
      setResult(res);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const accept = (mode: "replace" | "below") => {
    const o = openRef.current, r = resultRef.current; if (!o || !r) return;
    const { v, before, after, lineEnd } = span(o);
    const next = mode === "replace" || !canInsertBelow(o.el)
      ? v.slice(0, o.lineStart) + r.text + v.slice(lineEnd)
      : v.slice(0, o.lineStart) + before + after + "\n" + r.text + v.slice(lineEnd);
    setFieldValue(o.el, next);
    o.el.focus();
    close();
  };

  useEffect(() => {
    const onInput = (e: Event) => {
      const el = e.target;
      if (!eligible(el)) return;
      const o = openRef.current;
      if (o && o.el === el) {   // typing after "/": that's the query
        const caret = el.selectionStart ?? 0;
        const q = el.value.slice(o.slash + 1, caret);
        if (el.value[o.slash] !== "/" || caret <= o.slash || q.includes("\n") || q.length > 200) { close(); return; }
        setQuery(q); setActive(0); setResult(null);
        return;
      }
      const ie = e as InputEvent;
      if (ie.data !== "/") return;
      const caret = el.selectionStart ?? 0;
      const prev = el.value[caret - 2];
      if (caret >= 2 && prev !== undefined && !/\s/.test(prev)) return;   // "CI/CD", "Python/Go": not a command
      const lineStart = el.value.lastIndexOf("\n", caret - 2) + 1;
      const r = el.getBoundingClientRect();
      setOpen({ el, slash: caret - 1, lineStart,
        top: Math.min(r.bottom + 6, window.innerHeight - 260), left: Math.max(8, Math.min(r.left, window.innerWidth - 348)) });
      setQuery(""); setActive(0); setResult(null); setErr("");
    };
    // capture on window, so Enter/arrows go to the menu before the field's own handlers (e.g. "new bullet")
    const onKey = (e: KeyboardEvent) => {
      const o = openRef.current; if (!o || e.target !== o.el) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (resultRef.current) discardRef.current(); else close(); return; }
      if (resultRef.current) {
        if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); acceptRef.current("replace"); }
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); e.stopPropagation();
        setActive((a) => { const n = document.querySelectorAll(".slash-opt").length || 1; return (a + (e.key === "ArrowDown" ? 1 : n - 1)) % n; });
      } else if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault(); e.stopPropagation();
        (document.querySelectorAll<HTMLButtonElement>(".slash-opt")[activeRef.current])?.click();
      }
    };
    const onDown = (e: MouseEvent) => {
      const o = openRef.current; if (!o) return;
      const t = e.target as HTMLElement;
      if (!t.closest(".slash-pop") && t !== o.el) close();
    };
    window.addEventListener("input", onInput, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown, true);
    return () => { window.removeEventListener("input", onInput, true); window.removeEventListener("keydown", onKey, true); window.removeEventListener("mousedown", onDown, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [close]);
  const activeRef = useRef(0); activeRef.current = active;
  const acceptRef = useRef(accept); acceptRef.current = accept;
  const discardRef = useRef(discard); discardRef.current = discard;

  if (!open) return null;
  return (
    <div className="slash-pop" role="dialog" aria-label="AI for this field" style={{ top: open.top, left: open.left }}>
      {result ? (
        <>
          <div className="slash-head">✨ Suggestion</div>
          <p className="slash-result">{result.text.replace(/\*\*/g, "")}</p>
          {result.warnings.length > 0 && (
            <p className="slash-warn">Check before using: it {result.warnings.join("; ")}. Only keep it if that's true.</p>
          )}
          <div className="slash-actions">
            <button className="btn primary sm" onClick={() => accept("replace")}>Replace <kbd>↵</kbd></button>
            {canInsertBelow(open.el) && <button className="btn sm" onClick={() => accept("below")}>Insert below</button>}
            <button className="btn quiet sm" onClick={discard}>Discard <kbd>esc</kbd></button>
          </div>
        </>
      ) : busy ? (
        <div className="slash-head">✨ Thinking…</div>
      ) : (
        <>
          <div className="slash-head">✨ AI for this {open.el instanceof HTMLTextAreaElement ? "line" : "field"} <span className="muted">· type to filter or ask</span></div>
          <div role="listbox" aria-label="AI commands">
            {options.map((c, i) => (
              <button key={c.id} role="option" aria-selected={i === active} className={`slash-opt${i === active ? " on" : ""}`}
                onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => void run(c.id)}>
                <span>{c.label}</span><small className="muted">{c.hint}</small>
              </button>
            ))}
            {options.length === 0 && <p className="muted tiny slash-empty">Keep typing to ask anything.</p>}
          </div>
        </>
      )}
      {err && <p className="slash-err">{err}{/Settings/.test(err) && <> <a href="/app/settings">Settings →</a></>}</p>}
    </div>
  );
}
