// The ledger plugin may only append to the Monthly Note (vault.process) and maintain the Workplace
// registry and the ledger settings file (both via process / create / createFolder); it must never modify, delete, rename or trash anything else.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const src = path.join(import.meta.dirname, "..", "src");
const shared = path.join(import.meta.dirname, "..", "..", "..", "packages", "shared", "src");
const files = [...fs.readdirSync(src).map(f => path.join(src, f)), ...["work.ts", "workplace-registry.ts", "ledger.ts", "ledger-aggregate.ts", "ledger-settings.ts", "ui.ts"].map(f => path.join(shared, f))];
const FORBIDDEN = [/\.modify\s*\(/, /\.delete\s*\(/, /\.trash\s*\(/, /trashFile/, /\.rename\s*\(/, /renameFile/, /processFrontMatter/, /adapter\s*\./,
  /\.write\s*\(/, /requestUrl|fetch\s*\(/, /require\s*\(/, /from\s+["'](?:fs|path|child_process|electron)/];

test("Ledger writes only through vault.process / create / createFolder", () => {
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8").replace(/\/\/.*$/gm, "");
    for (const pattern of FORBIDDEN) assert.doesNotMatch(text, pattern, `${path.basename(file)}: ${pattern}`);
  }
});

test("only the Monthly Note path and the registry path are ever targeted", () => {
  const flow = fs.readFileSync(path.join(src, "work-flow.ts"), "utf8");
  assert.equal((flow.match(/deps\.vault\.process\(/g) ?? []).length, 1);
  assert.match(flow, /MONTHLY_FOLDER}\/\$\{year\}\/\$\{month\}\.md/);
});
