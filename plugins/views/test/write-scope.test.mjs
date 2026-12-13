// The views plugin draws lists; its only writes are the Task table buttons: `processFrontMatter` of one Task and moving one Task to the local trash.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const src = path.join(import.meta.dirname, "..", "src");
const sources = fs.readdirSync(src).filter(f => f.endsWith(".ts")).map(f => [f, fs.readFileSync(path.join(src, f), "utf8")]);
const strip = text => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

test("the views plugin does not use write APIs other than processFrontMatter and vault.trash", () => {
  const forbidden = /\.(create|createFolder|modify|process|append|rename|renameFile|copy|delete|trashFile|write|writeBinary)\s*\(|adapter\.|saveData\s*\(/;
  for (const [file, text] of sources) {
    const code = strip(text).split("\n").filter(line => !/createEl\(|createDiv\(|createSpan\(/.test(line)).join("\n");
    const hit = forbidden.exec(code);
    assert.equal(hit, null, `${file}: ${hit?.[0]}`);
  }
});

test("the writes are in the action code only", () => {
  const writers = sources.filter(([, text]) => /processFrontMatter|vault\.trash/.test(strip(text))).map(([file]) => file);
  assert.deepEqual(writers, ["main.ts"]);
  assert.match(strip(fs.readFileSync(path.join(src, "main.ts"), "utf8")), /processFrontMatter\(file as unknown as TFile, mutate\)/);
});
