// Bundles the framework-free Doctor core for Node tests (no `obsidian` import involved).
import esbuild from "esbuild";
await esbuild.build({
  entryPoints: ["plugins/doctor/src/core/diagnose.ts"],
  bundle: true, format: "esm", platform: "node", target: "node22",
  outfile: ".test-build/doctor-core.mjs", logLevel: "warning"
});
