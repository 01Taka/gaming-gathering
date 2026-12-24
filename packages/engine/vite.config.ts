import { resolve } from "node:path";

import { defineConfig } from "vite";

// GGエンジンを <script> で読み込める1ファイル（IIFE）にまとめる。
// ES Modules を使わないので、index.html をダブルクリックで開いても動く。
export default defineConfig({
  build: {
    outDir: resolve(import.meta.dirname, "../../dist/engine"),
    emptyOutDir: true,
    lib: {
      entry: resolve(import.meta.dirname, "src/index.ts"),
      name: "GGEngine",
      formats: ["iife"],
      fileName: () => "gg-engine.js",
    },
  },
});
