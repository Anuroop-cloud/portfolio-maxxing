import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";

/* Path routing. Each area is its own lazy chunk, so a recruiter opening /u/name never downloads the workspace.
     /                 landing page            /login, /signup   auth
     /app/*            workspace (signed in)    /preview          your draft, as recruiters will see it
     /u/:user          public portfolio         /u/:user/resume   public resume
     /r/:token         tracked resume link      /admin/*          old bookmarks → /app                 */
const Landing = lazy(() => import("./landing/Landing").then((m) => ({ default: m.Landing })));
const AuthPage = lazy(() => import("./auth/AuthPage").then((m) => ({ default: m.AuthPage })));
const Workspace = lazy(() => import("./workspace/Workspace").then((m) => ({ default: m.Workspace })));
const Site = lazy(() => import("./App").then((m) => ({ default: m.App })));
const ResumePage = lazy(() => import("./resume/ResumePage").then((m) => ({ default: m.ResumePage })));
const Admin = lazy(() => import("./admin/AdminApp").then((m) => ({ default: m.AdminApp })));

const path = window.location.pathname.replace(/\/+$/, "") || "/";
const seg = path.split("/").filter(Boolean).map(decodeURIComponent);

function route() {
  if (path === "/") return <Landing />;
  if (path === "/login" || path === "/signup") return <AuthPage mode={path === "/login" ? "login" : "signup"} />;
  if (seg[0] === "app") return <Workspace />;
  if (seg[0] === "admin") return <Admin />;
  if (path === "/preview") return <Site source={{ kind: "preview" }} />;
  if (seg[0] === "u" && seg[1] && seg[2] === "resume") return <ResumePage source={{ kind: "public", username: seg[1].toLowerCase() }} />;
  if (seg[0] === "u" && seg[1]) return <Site source={{ kind: "public", username: seg[1].toLowerCase() }} />;
  if (seg[0] === "r" && seg[1]) return <ResumePage source={{ kind: "link", token: seg[1] }} />;
  if (path === "/resume") { window.location.replace("/"); return null; }
  return <Site source={{ kind: "public", username: "" }} />;   // renders the 404 page
}

createRoot(document.getElementById("app")!).render(<Suspense fallback={null}>{route()}</Suspense>);
