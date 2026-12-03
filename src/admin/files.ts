import { api } from "./api";
import type { Resume } from "../resume/types";

export async function fetchTex(resume: Resume): Promise<string> {
  return api<string>("/admin/resume/tex", { method: "POST", json: resume });
}

export function safeFileName(...parts: string[]) {
  return parts.filter(Boolean).join("_").replace(/[^A-Za-z0-9 _.-]+/g, "").replace(/\s+/g, "_").slice(0, 80) || "resume";
}

export async function downloadTex(resume: Resume, name: string) {
  const tex = await fetchTex(resume);
  const url = URL.createObjectURL(new Blob([tex], { type: "application/x-tex" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${name}.tex` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Overleaf's documented "open snippet" API: POST encoded_snip to https://www.overleaf.com/docs. */
export async function openInOverleaf(resume: Resume, name: string) {
  const tex = await fetchTex(resume);
  const form = Object.assign(document.createElement("form"), { method: "POST", action: "https://www.overleaf.com/docs", target: "_blank" });
  const add = (n: string, v: string) => form.appendChild(Object.assign(document.createElement("input"), { type: "hidden", name: n, value: v }));
  add("encoded_snip", encodeURIComponent(tex));
  add("snip_name", `${name}.tex`);
  add("engine", "pdflatex");
  document.body.appendChild(form); form.submit(); form.remove();
}
