import { useEffect } from "react";

/** The single-owner /admin became the multi-user workspace at /app. Old bookmarks land there. */
export function AdminApp() {
  useEffect(() => { window.location.replace("/app" + window.location.pathname.replace(/^\/admin/, "").replace(/^\/content/, "/fields")); }, []);
  return null;
}
