import { defineConfig } from 'vite'

export default defineConfig({
  base: "/derby-dash/",
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
  },
  server: {
    host: true,
    port: 5173,
  },
})
