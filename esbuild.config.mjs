import esbuild from "esbuild";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { builtinModules } from "node:module";

// Builds every plugin under plugins/* into dist/<plugin>/{main.js,manifest.json}.
// `node esbuild.config.mjs [plugin ...]` builds only the given plugins.
// A plugin with its own `esbuild.config.mjs` (e.g. sync: bundled third-party notices, its own dependencies) is built by that
// config, in its own folder, and only when it is named: `node esbuild.config.mjs sync` (after `npm ci --prefix plugins/sync`).
const ownBuild = name => fs.existsSync(`plugins/${name}/esbuild.config.mjs`);
const watch = process.argv.includes("watch");
const requested = process.argv.slice(2).filter(arg => arg !== "watch");
const plugins = fs.readdirSync("plugins").filter(name =>
  fs.existsSync(`plugins/${name}/manifest.json`) && (requested.length === 0 ? !ownBuild(name) : requested.includes(name)));

for (const name of plugins) {
  const outdir = `dist/${name}`;
  fs.mkdirSync(outdir, { recursive: true });
  fs.copyFileSync(`plugins/${name}/manifest.json`, `${outdir}/manifest.json`);
  if (fs.existsSync(`plugins/${name}/styles.css`)) fs.copyFileSync(`plugins/${name}/styles.css`, `${outdir}/styles.css`);
  if (ownBuild(name)) {
    if (watch) throw new Error(`${name}: run \`npm run dev --prefix plugins/${name}\` instead`);
    execFileSync(process.execPath, ["esbuild.config.mjs"], { cwd: `plugins/${name}`, stdio: "inherit" });
    fs.copyFileSync(`plugins/${name}/main.js`, `${outdir}/main.js`);
    continue;
  }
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
