import { useEffect } from "react";

/** Feeds the cursor position to CSS (--mx/--my) for the Spotlight theme's light. Skipped on touch + reduced motion. */
export function useSpotlight(active: boolean) {
  useEffect(() => {
    if (!active || window.matchMedia("(pointer: coarse), (prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        document.documentElement.style.setProperty("--mx", `${e.clientX}px`);
        document.documentElement.style.setProperty("--my", `${e.clientY}px`);
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(frame); };
  }, [active]);
}
