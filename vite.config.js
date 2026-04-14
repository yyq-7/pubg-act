const { defineConfig } = require("vite");
const vue = require("@vitejs/plugin-vue");
const path = require("path");

module.exports = defineConfig({
  root: path.resolve(__dirname, "renderer-vite"),
  base: "./",
  plugins: [vue()],
  build: {
    outDir: path.resolve(__dirname, "renderer-dist"),
    emptyOutDir: true
  }
});
