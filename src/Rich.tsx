import { Fragment } from "react";

/** Renders **bold** spans (same markup the LaTeX renderer understands). Never uses innerHTML. */
export function Rich({ text }: { text: string }) {
  const parts = text.split("**");
  if (parts.length % 2 === 0) return <>{text}</>;
  return <>{parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>))}</>;
}
