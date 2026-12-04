import type { Media } from "../content/types";

/** Video/embed/image slot for a project. Empty src renders nothing on public pages, or a placeholder if asked. */
export function MediaSlot({ media, label, placeholder = false }: { media: Media; label: string; placeholder?: boolean }) {
  if (!media.src && !placeholder) return null;
  if (!media.src) {
    return (
      <div className="media-slot is-empty" role="img" aria-label={`${label} demo coming soon`}>
        <span className="media-empty-label">[ DEMO {media.kind === "image" ? "IMAGE" : "VIDEO"} ]</span>
        <span className="media-empty-sub">// PENDING UPLOAD</span>
      </div>
    );
  }
  if (media.kind === "embed") {
    return (
      <div className="media-slot">
        <iframe src={media.src} title={media.alt || `${label} demo`} loading="lazy" allow="fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" />
      </div>
    );
  }
  if (media.kind === "image") {
    return <div className="media-slot"><img src={media.src} alt={media.alt} loading="lazy" /></div>;
  }
  // preload="none" + poster keeps the page light; user opts in to download the video.
  return (
    <div className="media-slot">
      <video src={media.src} poster={media.poster || undefined} controls muted playsInline preload="none" aria-label={media.alt || `${label} demo`} />
    </div>
  );
}
