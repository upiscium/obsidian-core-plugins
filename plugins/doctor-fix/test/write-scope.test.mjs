// The only write this plugin may perform is `processFrontMatter` (plus its own settings / log via saveData).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const shared = path.join(import.meta.dirname, "..", "..", "..", "packages", "shared", "src");
const dirs = [path.join(import.meta.dirname, "..", "src"), path.join(shared, "safe-fix.ts"), path.join(shared, "ledger-fix.ts")];
const files = [...fs.readdirSync(dirs[0]).map(f => path.join(dirs[0], f)), dirs[1], dirs[2]];
const FORBIDDEN = [/\.modify\s*\(/, /\.create\s*\(/, /\.createFolder\s*\(/, /\.delete\s*\(/, /\.trash\s*\(/, /trashFile/, /\.rename\s*\(/,
  /renameFile/, /\.append\s*\(/, /\.copy\s*\(/, /adapter\s*\./, /\.write\s*\(/, /requestUrl|fetch\s*\(/, /require\s*\(/, /from\s+["'](?:fs|path|child_process|electron)/];

test("Doctor Fix writes only through processFrontMatter", () => {
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8").replace(/\/\/.*$/gm, "");
    for (const pattern of FORBIDDEN) assert.doesNotMatch(text, pattern, `${path.basename(file)}: ${pattern}`);
  }
  const main = fs.readFileSync(path.join(dirs[0], "main.ts"), "utf8");
  assert.equal((main.match(/processFrontMatter/g) ?? []).length, 1);
  // The only other write: replacing the text of a Monthly Note in one step, for the planned ledger lines.
  assert.equal((main.match(/vault\.process\(/g) ?? []).length, 1);
  for (const file of files.filter(f => !f.endsWith("main.ts"))) assert.doesNotMatch(fs.readFileSync(file, "utf8"), /\.process\s*\(/, file);
});
