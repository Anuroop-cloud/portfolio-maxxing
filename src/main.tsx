import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";

// Route by path. Admin and resume are separate lazy chunks, so visitors never download the editor.
const path = window.location.pathname.replace(/\/+$/, "").toLowerCase() || "/";
const Admin = lazy(() => import("./admin/AdminApp").then((m) => ({ default: m.AdminApp })));
const ResumePage = lazy(() => import("./resume/ResumePage").then((m) => ({ default: m.ResumePage })));
const Site = lazy(() => import("./App").then((m) => ({ default: m.App })));

const root = path.startsWith("/admin") ? <Admin /> : path === "/resume" ? <ResumePage /> : <Site />;
createRoot(document.getElementById("app")!).render(<Suspense fallback={null}>{root}</Suspense>);
