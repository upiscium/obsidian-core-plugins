import esbuild from "esbuild";
import fs from "node:fs";
import { builtinModules } from "node:module";

// Builds every plugin under plugins/* into dist/<plugin>/{main.js,manifest.json}.
// `node esbuild.config.mjs [plugin ...]` builds only the given plugins.
const watch = process.argv.includes("watch");
const requested = process.argv.slice(2).filter(arg => arg !== "watch");
const plugins = fs.readdirSync("plugins").filter(name =>
  fs.existsSync(`plugins/${name}/manifest.json`) && (requested.length === 0 || requested.includes(name)));

for (const name of plugins) {
  const outdir = `dist/${name}`;
  fs.mkdirSync(outdir, { recursive: true });
  fs.copyFileSync(`plugins/${name}/manifest.json`, `${outdir}/manifest.json`);
  if (fs.existsSync(`plugins/${name}/styles.css`)) fs.copyFileSync(`plugins/${name}/styles.css`, `${outdir}/styles.css`);
  const context = await esbuild.context({
    entryPoints: [`plugins/${name}/src/main.ts`],
    bundle: true,
    external: ["obsidian", "electron", ...builtinModules],
    format: "cjs",
    target: "es2020",
    platform: "browser", // mobile-safe: no Node built-ins in the bundle
    logLevel: "info",
    sourcemap: watch ? "inline" : false,
    minify: !watch,
    outfile: `${outdir}/main.js`
  });
  if (watch) await context.watch(); else { await context.rebuild(); await context.dispose(); }
}
