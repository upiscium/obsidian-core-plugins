// Doctor Phase 1 must never write. Fail if a write-capable Obsidian API appears in src/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const srcDirs = [path.join(import.meta.dirname, "..", "src"), path.join(import.meta.dirname, "..", "..", "..", "packages", "doctor-core", "src")];
const files = srcDirs.flatMap(dir => fs.readdirSync(dir, { recursive: true }).filter(f => String(f).endsWith(".ts")).map(f => path.join(dir, String(f))));
const FORBIDDEN = [
  /processFrontMatter/, /\.modify\s*\(/, /\.process\s*\(/, /\.create\s*\(/, /\.createFolder\s*\(/, /\.delete\s*\(/,
  /\.trash\s*\(/, /\.rename\s*\(/, /\.append\s*\(/, /\.copy\s*\(/, /adapter\s*\./, /\.write\s*\(/, /\.writeBinary\s*\(/,
  /fileManager/, /requestUrl|fetch\s*\(/, /require\s*\(/, /from\s+["'](?:fs|path|child_process|electron)/
];

test("Doctor sources contain no write, network or Node-only APIs", () => {
  assert.ok(files.length > 0);
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8").replace(/\/\/.*$/gm, "");
    for (const pattern of FORBIDDEN) assert.doesNotMatch(text, pattern, `${file}: ${pattern}`);
  }
});

test("built Doctor bundle does not require Node built-ins", async () => {
  const bundle = path.join(import.meta.dirname, "..", "..", "..", "dist", "doctor", "main.js");
  if (!fs.existsSync(bundle)) return; // `npm run build` precedes CI tests
  const text = fs.readFileSync(bundle, "utf8");
  assert.doesNotMatch(text, /require\(["'](?:fs|path|child_process|electron|os)["']\)/);
});
