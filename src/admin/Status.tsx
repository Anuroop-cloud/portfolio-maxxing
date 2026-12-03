import { ApiError } from "./api";

export type StatusState = { kind: "idle" | "busy" | "ok" | "error"; text?: string; details?: string[] };
export const fromError = (e: unknown): StatusState =>
  ({ kind: "error", text: (e as Error).message, details: e instanceof ApiError ? e.details : [] });

export function Status({ s }: { s: StatusState }) {
  if (s.kind === "idle") return null;
  return (
    <div className={`adm-status ${s.kind}`} role={s.kind === "error" ? "alert" : "status"}>
      {s.kind === "busy" ? "Working…" : s.text}
      {s.details && s.details.length > 0 && <ul>{s.details.map((d) => <li key={d}>{d}</li>)}</ul>}
    </div>
  );
}
