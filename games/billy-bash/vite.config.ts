import { defineConfig } from 'vite'

export default defineConfig({
  base: "/billy-bash/",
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
