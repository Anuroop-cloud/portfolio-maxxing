import { useCallback, useEffect, useState } from "react";
import { api } from "../../admin/api";
import { useNav } from "../Workspace";
import { useStore } from "../store";
import { Btn, Callout, Empty, PageHeader, relTime } from "../ui";

interface Note { id: string; kind: string; title: string; body: string; status: string; createdAt: string; payload: Record<string, unknown> }
const ICON: Record<string, string> = { resolved: "✓", better_project: "🚀", new_skill: "🧠", stack_drift: "🛠" };

export function InboxPage() {
  const { refreshCounts } = useNav();
  const { reload } = useStore();
  const [tab, setTab] = useState<"open" | "all">("open");
  const [items, setItems] = useState<Note[] | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => { api<Note[]>(`/app/inbox?status=${tab}`).then(setItems).catch((e) => setMsg((e as Error).message)); }, [tab]);
  useEffect(load, [load]);

  const act = async (n: Note, action: "accept" | "dismiss") => {
    setMsg("");
    try {
      await api(`/app/inbox/${n.id}/${action}`, { method: "POST" });
      if (action === "accept") { setMsg(`Done: “${n.title.replace(/\?$/, "")}”. Your master resume was updated.`); await reload(); }
      load(); refreshCounts();
    } catch (e) { setMsg((e as Error).message); }
  };
  const run = async () => {
    setMsg("");
    try { const r = await api<{ created: number }>("/app/inbox/run", { method: "POST" }); setMsg(r.created ? `${r.created} new suggestion(s).` : "Nothing new. Your resume reflects your strongest work."); load(); refreshCounts(); }
    catch (e) { setMsg((e as Error).message); }
  };

  return (
    <div className="page">
      <PageHeader icon="🔔" title="Inbox" subtitle="The agent watches your projects and GitHub, and suggests resume updates. It never changes anything without you."
        actions={<Btn onClick={run}>Run check now</Btn>} />
      <div className="seg" role="tablist" aria-label="Filter">
        <button role="tab" aria-selected={tab === "open"} className={tab === "open" ? "on" : ""} onClick={() => setTab("open")}>Open</button>
        <button role="tab" aria-selected={tab === "all"} className={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>All</button>
      </div>
      {msg && <Callout icon="ℹ️">{msg}</Callout>}
      {items && items.length === 0 && <Empty icon="📭" title={tab === "open" ? "Nothing to review" : "No suggestions yet"}><p>Import GitHub repos or re-sync to give the agent fresh evidence.</p></Empty>}
      <ul className="inbox">
        {items?.map((n) => (
          <li key={n.id} className={`note ${n.status}`}>
            <span className="note-icon" aria-hidden="true">{ICON[n.kind] ?? "💡"}</span>
            <div className="grow">
              <strong>{n.title}</strong>
              <p>{n.body}</p>
              <small className="muted">{relTime(n.createdAt)}{n.status !== "open" && ` · ${n.status}`}</small>
            </div>
            {n.status === "open" && <div className="note-actions"><Btn small kind="primary" onClick={() => act(n, "accept")}>Accept</Btn><Btn small kind="quiet" onClick={() => act(n, "dismiss")}>Dismiss</Btn></div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
