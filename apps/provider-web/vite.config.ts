import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Optional dev API proxy:
 *   VITE_PROXY_API=https://samba-health.onrender.com npm run provider
 *
 * Pointing the dev server straight at a deployment makes the browser send a
 * foreign Origin, which production CORS rejects on purpose (same-origin only).
 * Proxying `/v1` server-side keeps the browser same-origin and lets the proxy
 * speak as a plain server call.
 */
const proxyApi = process.env.VITE_PROXY_API?.trim();

export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || "/",
  server: {
    port: 5173,
    host: true,
    proxy: proxyApi
      ? {
          "/v1": {
            target: proxyApi,
            changeOrigin: true,
            configure: (proxy) => {
              // Drop the browser's Origin: the API trusts origin-less server calls.
              proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
            },
          },
        }
      : undefined,
  },
});
