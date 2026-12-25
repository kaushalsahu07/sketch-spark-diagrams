import { defineConfig, loadEnv } from "vite";
import { createAI } from "./server/ai/ai.middleware.mjs";
import { createRooms } from "./server/rooms/rooms.middleware.mjs";
import react from "@vitejs/plugin-react";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  envPrefix: "SKETCH_PUBLIC_",
  optimizeDeps: { include: ["pdf-lib"] },
  server: {
    host: "127.0.0.1",
    cors: false,
    fs: { deny: [".env",".env.*","*.{crt,pem}","**/.git/**","**/rooms.sqlite*"] },
    port: 8080,
  },
  plugins: [react(), {
    name: "sketchspark-api",
    configureServer(server) {
      const rooms=createRooms(loadEnv(mode, process.cwd(), ""));
      server.middlewares.use(rooms);
      server.httpServer?.once("close",rooms.close);
      server.middlewares.use(createAI(loadEnv(mode, process.cwd(), ""),fetch,rooms.reserve));
    },
    configurePreviewServer(server) {
      const rooms=createRooms(loadEnv(mode, process.cwd(), ""));
      server.middlewares.use(rooms);
      server.httpServer?.once("close",rooms.close);
      server.middlewares.use(createAI(loadEnv(mode, process.cwd(), ""),fetch,rooms.reserve));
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
