/** Replaced by src/auth/AuthPage.tsx (email/password + Google). Kept as a redirect for old imports. */
export function Login() {
  if (typeof window !== "undefined") window.location.replace("/login");
  return null;
}
