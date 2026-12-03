import { defineConfig, loadEnv } from "vite";

// Same convention as Velvet Fox: nothing hardcoded. /api is proxied to FastAPI in dev.
// changeOrigin stays false so the API sees the browser's Host and the CSRF origin check matches.
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const apiHost = env.API_HOST || "127.0.0.1";
  const apiPort = env.API_PORT || "8000";
  return {
    server: {
      port: Number(env.WEB_PORT) || 5173,
      host: env.WEB_HOST || "127.0.0.1",
      proxy: { "/api": { target: env.API_TARGET || `http://${apiHost}:${apiPort}`, changeOrigin: false, xfwd: true } },
    },
  };
});
