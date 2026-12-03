import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ResumeDocument } from "../resume/ResumeDocument";
import type { Resume } from "../resume/types";

/** Renders the resume into a print-only layer and opens the print dialog ("Save as PDF").
 *  document.title becomes the suggested PDF file name. */
export function PrintArea({ resume, fileName, onDone }: { resume: Resume; fileName: string; onDone: () => void }) {
  useEffect(() => {
    const prev = document.title;
    document.title = fileName;
    document.body.classList.add("printing-resume");
    const t = setTimeout(async () => {
      await document.fonts.ready;
      window.print();
      document.title = prev;
      document.body.classList.remove("printing-resume");
      onDone();
    }, 150);
    return () => clearTimeout(t);
  }, [fileName, onDone]);
  return createPortal(<div className="print-layer"><ResumeDocument resume={resume} /></div>, document.body);
}
