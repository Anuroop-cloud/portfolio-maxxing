import type { Resume } from "./types";

/** Fields that can follow their source (see backend/links.py). Editing one on a resume marks it as that
 *  resume's own; everything else keeps following Profile (master) or the master (role resumes). */
export const LINKED: Record<"projects" | "experience" | "education", string[]> = {
  projects: ["name", "stack", "link", "bullets"],
  experience: ["company", "role", "location", "start", "end", "bullets"],
  education: ["school", "location", "degree", "detail", "start", "end"],
};
const HEADER = ["name", "tagline", "phone", "email", "location", "links"];

type Entry = { ref?: string; own?: string[] } & Record<string, unknown>;
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sameOwn = (a?: string[], b?: string[]) => eq([...(a ?? [])].sort(), [...(b ?? [])].sort());

function mark<T extends Entry>(before: T | undefined, after: T, fields: string[]): T {
  // A change that also changed `own` is deliberate (e.g. "Reset to master"): leave it exactly as given.
  if (!before || !sameOwn(before.own, after.own)) return after;
  const changed = fields.filter((f) => !eq(before[f], after[f]) && !(after.own ?? []).includes(f));
  return changed.length ? { ...after, own: [...(after.own ?? []), ...changed] } : after;
}

/** Call on every edit: next = markOwn(previous, edited). Entries are matched by `ref`, so reordering,
 *  adding and removing are not mistaken for edits. */
export function markOwn(prev: Resume, next: Resume): Resume {
  let out: Resume = { ...next, header: mark(prev.header as unknown as Entry, next.header as unknown as Entry, HEADER) as unknown as Resume["header"] };
  for (const s of Object.keys(LINKED) as (keyof typeof LINKED)[]) {
    const byRef = new Map((prev[s] as unknown as Entry[]).filter((e) => e.ref).map((e) => [e.ref, e]));
    out = { ...out, [s]: (next[s] as unknown as Entry[]).map((e) => (e.ref ? mark(byRef.get(e.ref), e, LINKED[s]) : e)) };
  }
  return out;
}

export const ownLabel = (own?: string[]) => (own?.length ? `Changed on this resume: ${own.join(", ")}` : "");
