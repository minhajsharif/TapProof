import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The built page may not contact any server, so what people paste stays in it.
// Left out of the dev server, which needs a connection for live reload.
const policy =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "content-security-policy",
      apply: "build",
      transformIndexHtml: () => [
        { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" },
      ],
    },
  ],
  test: { include: ["tests/**/*.test.ts"] },
});
