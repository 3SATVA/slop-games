import { defineConfig } from "vite";

export default defineConfig({
  base: "/bolt-hull/",
  server: {
    host: true,
    port: 47321,
    strictPort: true,
  },
  preview: {
    host: true,
    port: 47321,
    strictPort: true,
  },
  build: {
    target: "es2022",
  },
});
