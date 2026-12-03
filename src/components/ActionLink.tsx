import type { ComponentPropsWithoutRef } from "react";

/** The Jidou pill: label + circular arrow. Renders as <a>. */
export function ActionLink({ children, className = "", ...props }: ComponentPropsWithoutRef<"a">) {
  return (
    <a {...props} className={`action-pill ${className}`}>
      <span className="action-pill-label">{children}</span>
      <span className="action-pill-icon" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6H9.5M9.5 6L6.5 3M9.5 6L6.5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
    </a>
  );
}
