import { defineConfig, loadEnv } from "vite";
import { createAI } from "./server/ai/ai.middleware.mjs";
import { createRooms } from "./server/rooms/rooms.middleware.mjs";
import react from "@vitejs/plugin-react";
import path from "path";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import { discovery } from "./server/discovery";
import Privacy from "./src/pages/Privacy";
import Terms from "./src/pages/Terms";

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
  plugins: [react(), discovery(Privacy, Terms), {
    name:"offline-workspace",
    apply:"build",
    enforce:"post",
    generateBundle(_,bundle){
      const files=Object.keys(bundle).filter(name=>name.startsWith("assets/") && !name.endsWith(".map"));
      const assets=JSON.stringify(["/","/theme.js","/pencil.png",...files.map(name=>"/"+name)]);
      const worker=readFileSync(path.resolve(__dirname,"offline-worker.js"),"utf8");
      const html=bundle["index.html"];
      const version=createHash("sha256").update(assets).update(worker)
        .update(readFileSync(path.resolve(__dirname,"public/theme.js")))
        .update(html?.type==="asset"?html.source:"").digest("hex");
      this.emitFile({type:"asset",fileName:"sw.js",source:
        "const version="+JSON.stringify(version)+", assets="+assets+";\n"+worker});
    },
  }, {
    name: "sketchspark-api",
    configResolved(config) {
      const env=config.env;
      const key=env.SKETCH_PUBLIC_SUPABASE_KEY;
      if(key && !key.startsWith("sb_publishable_")) throw Error("Use only a Supabase publishable key in the frontend.");
      if(mode!=="cloud")return;
      for(const name of ["SKETCH_PUBLIC_API_ORIGIN","SKETCH_PUBLIC_SUPABASE_URL"]){
        const url=env[name];
        if(!url?.startsWith("https://") || URL.parse(url)?.origin!==url)
          throw Error(name+" must be an HTTPS origin without a trailing slash.");
      }
      if(!key)throw Error("Missing SKETCH_PUBLIC_SUPABASE_KEY.");
    },
    configureServer(server) {
      const rooms=createRooms(loadEnv(mode, process.cwd(), ""));
      server.middlewares.use(rooms);
      server.httpServer?.once("close",rooms.close);
      server.middlewares.use(createAI(loadEnv(mode, process.cwd(), ""),fetch,rooms));
    },
    configurePreviewServer(server) {
      const rooms=createRooms(loadEnv(mode, process.cwd(), ""));
      server.middlewares.use(rooms);
      server.httpServer?.once("close",rooms.close);
      server.middlewares.use(createAI(loadEnv(mode, process.cwd(), ""),fetch,rooms));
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
      input: ["index.html", "guide.html"],
      output: {
        manualChunks: {
          'fabric': ['fabric'],
          'vendor': ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
}));
