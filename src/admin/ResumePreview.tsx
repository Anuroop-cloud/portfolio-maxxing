import { useEffect, useRef, useState } from "react";
import { ResumeDocument } from "../resume/ResumeDocument";
import type { Resume } from "../resume/types";

/** Scales the 8.5in page to the column width and shows whether it still fits on one page. */
/** `onEdit`: the page itself becomes editable (click any text). */
export function ResumePreview({ resume, onPages, onEdit, editSkills }: { resume: Resume; onPages?: (n: number) => void; onEdit?: (r: Resume) => void; editSkills?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  const [pages, setPages] = useState(1);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / 816))); // 8.5in = 816 CSS px
    ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const h = page.current?.firstElementChild?.scrollHeight ?? 0;
      const n = Math.max(1, Math.ceil((h - 2) / 1056)); // 11in = 1056 CSS px
      setPages(n); onPages?.(n);
    });
    return () => cancelAnimationFrame(id);
  });
  return (
    <div className="rv" ref={wrap}>
      <p className={`rv-pages ${pages > 1 ? "warn" : ""}`}>{pages > 1 ? `Runs to ${pages} pages — trim bullets to fit one.` : "Fits on one page"}{onEdit && <span className="rv-hint"> · Click any text on the page to edit it</span>}</p>
      <div className="rv-frame" style={{ height: 1056 * pages * scale }}>
        <div ref={page} style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: 816 }}>
          <ResumeDocument resume={resume} onEdit={onEdit} editSkills={editSkills} />
        </div>
      </div>
    </div>
  );
}
