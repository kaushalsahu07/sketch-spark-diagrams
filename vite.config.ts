import { defineConfig, loadEnv } from "vite";
import { createAI } from "./server/ai.mjs";
import react from "@vitejs/plugin-react";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  envPrefix: "SKETCH_PUBLIC_",
  optimizeDeps: { include: ["pdf-lib"] },
  server: {
    host: "127.0.0.1",
    cors: false,
    port: 8080,
  },
  plugins: [react(), {
    name: "sketchspark-api",
    configureServer(server) {
      server.middlewares.use(createAI(loadEnv(mode, process.cwd(), "")));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createAI(loadEnv(mode, process.cwd(), "")));
    },
  }],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    // Optimize chunk splitting for faster loads
    rollupOptions: {
      output: {
        manualChunks: {
          'fabric': ['fabric'],
          'vendor': ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
}));
