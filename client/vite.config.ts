import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// changeOrigin: false keeps the browser's Host header, so the API's
// same-site check (Origin host must equal Host) works through the proxy.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": { target: "http://127.0.0.1:3001", changeOrigin: false } } },
});
