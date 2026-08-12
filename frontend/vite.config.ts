import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const certDir = path.resolve(__dirname, "../certs/app");
const keyPath = path.join(certDir, "privkey.pem");
const certPath = path.join(certDir, "fullchain.pem");
const https =
  fs.existsSync(keyPath) && fs.existsSync(certPath)
    ? { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }
    : undefined;

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    https,
    headers: {
      // Explicitly allow capture APIs for this origin (helps nested/iframe cases too).
      "Permissions-Policy": "camera=(self), microphone=(self), display-capture=(self)",
      "Feature-Policy": "camera 'self'; microphone 'self'; display-capture 'self'",
    },
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/media": {
        target: "ws://127.0.0.1:8081",
        ws: true,
      },
    },
  },
});
