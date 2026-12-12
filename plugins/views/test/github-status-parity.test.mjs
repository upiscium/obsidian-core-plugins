// The Project's GitHub status: the element tree must be the one project_github_status.js drew.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { El, dump } from "../../ledger/test/fake-dom.mjs";
import { renderGithubStatus } from "../../../.test-build/views-github-status.mjs";

const source = fs.readFileSync(path.join(import.meta.dirname, "legacy", "project_github_status.js"), "utf8");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const page = (p, fm) => ({ ...fm, file: { path: p, name: p.split("/").pop().replace(/\.md$/, ""), basename: p.split("/").pop().replace(/\.md$/, ""), folder: p.split("/").slice(0, -1).join("/"), mtime: 0, ctime: 0, mday: "" } });
const project = fm => page("10-Project/Web/Web.md", { type: "project", github_repo: "o/web", github_watch: true, ...fm });
const status = fm => page("10-Project/Web/Status.md", { github_status_managed: true, github_repo: "o/web", ...fm });
const issue = (n, title, url = `https://github.com/o/web/issues/${n}`) => ({ number: n, title, url });

async function legacy(pages, current) {
  const root = new El("div");
  const dv = { container: root, current: () => current, page: p => pages.find(x => x.file.path === p || x.file.path === `${p}.md`) ?? null };
  await new AsyncFunction("dv", source)(dv);
  return dump(root);
}
function mine(pages, current) { const root = new El("div"); renderGithubStatus(root, pages, current); return dump(root); }

const CASES = {
  "watching is off": [project({ github_watch: false })],
  "no repository": [project({ github_repo: "" })],
  "watch given as text": [project({ github_watch: "Yes" }), status({ github_issues: [], github_pull_requests: [] })],
  "no Status note": [project({})],
  "Status not managed": [project({}), status({ github_status_managed: false })],
  "Status of another repository": [project({}), status({ github_repo: "o/other" })],
  "not synced yet": [project({}), status({})],
  "nothing open": [project({}), status({ github_issues: [], github_pull_requests: [] })],
  "issues": [project({}), status({ github_issues: [issue(3, "Fix login"), issue(12, ""), { number: "x", title: "No number", url: "" }, { number: 7, title: "No url", url: "" }, { title: "Bare" }], github_pull_requests: [] })],
  "pull requests": [project({}), status({ github_issues: [], github_pull_requests: [
    { number: 5, title: "Add search", url: "https://github.com/o/web/pull/5", status: "draft", bound_issues: [issue(3, "x"), { number: 9, url: "https://github.com/o/lib/issues/9", repository: "o/lib" }, { number: 2, url: "https://github.com/o/web/issues/2", repository: "o/web" }, { number: 4, url: "" }] },
    { number: 6, title: "", url: "https://github.com/o/web/pull/6", status: "READY" },
    { number: 0, title: "Odd", url: "", status: "closed", bound_issues: [] },
    { title: "", url: "", status: "" }
  ] })]
};

for (const [name, pages] of Object.entries(CASES)) {
  test(`GitHub status: ${name}`, async () => {
    const current = pages[0];
    assert.deepEqual(mine(pages, current), await legacy(pages, current));
  });
}
test("GitHub status: both lists are drawn for a managed Status", () => {
  const tree = mine(CASES.pull_requests ?? CASES["pull requests"], CASES["pull requests"][0]);
  assert.deepEqual(tree.children.map(c => c.tag), ["h1", "h2", "p", "h2", "table"]);
});
