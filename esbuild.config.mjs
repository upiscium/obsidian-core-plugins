import esbuild from "esbuild";
import { builtinModules } from "node:module";

const watch = process.argv[2] === "watch";
const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", ...builtinModules],
  format: "cjs",
  target: "es2020",
  platform: "browser", // mobile-safe: no Node built-ins in the bundle
  logLevel: "info",
  sourcemap: watch ? "inline" : false,
  minify: !watch,
  outfile: "main.js"
});
if (watch) await context.watch(); else { await context.rebuild(); await context.dispose(); }
