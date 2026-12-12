// The Project's GitHub status (open Issues / open Pull Requests) from its `Status` note. Port of `project_github_status.js`;
// the element tree is the same, so the Vault's themes and snippets keep working.
import type { Page } from "../../../packages/shared/src/views-model";

export interface GhNode {
  createEl(tag: string, options?: { cls?: string; text?: string; attr?: Record<string, string> }): GhNode;
  empty(): void;
  setText(text: string): void;
  appendText(text: string): void;
}

const isTrue = (value: unknown) => value === true || ["true", "yes", "1", "on"].includes(String(value ?? "").trim().toLowerCase());
const array = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value : value && typeof (value as { array?: unknown }).array === "function" ? (value as { array(): unknown[] }).array() : Array.from(value as ArrayLike<unknown>)) as Record<string, unknown>[];
const positive = (value: unknown) => { const n = Number(value); return Number.isInteger(n) && n > 0 ? n : null; };

function externalLink(parent: GhNode, label: string, href: string) {
  parent.createEl("a", { text: label, cls: "external-link", attr: { href, target: "_blank", rel: "noopener noreferrer" } });
}

function openIssues(root: GhNode, status: Page) {
  root.createEl("h2", { text: "Open Issues" });
  if (status.github_issues == null) { root.createEl("p", { text: "GitHub Issue詳細はまだ同期されていません。" }); return; }
  const issues = array(status.github_issues);
  if (issues.length === 0) { root.createEl("p", { text: "Open Issueはありません。" }); return; }
  const table = root.createEl("table", { cls: "dataview table-view-table" });
  const head = table.createEl("thead").createEl("tr");
  for (const label of ["Issue", "Title"]) head.createEl("th", { text: label });
  const body = table.createEl("tbody");
  for (const issue of issues) {
    const row = body.createEl("tr");
    const numberCell = row.createEl("td"), titleCell = row.createEl("td");
    const number = positive(issue?.number);
    const title = String(issue?.title ?? "").trim(), url = String(issue?.url ?? "").trim();
    if (number !== null && url) externalLink(numberCell, `#${number}`, url);
    else numberCell.setText(number !== null ? `#${number}` : "-");
    if (title) { if (url) externalLink(titleCell, title, url); else titleCell.setText(title); }
    else titleCell.setText("-");
  }
}

function openPullRequests(root: GhNode, status: Page, repository: string) {
  root.createEl("h2", { text: "Open Pull Requests" });
  if (status.github_pull_requests == null) { root.createEl("p", { text: "GitHub PR詳細はまだ同期されていません。" }); return; }
  const pulls = array(status.github_pull_requests);
  if (pulls.length === 0) { root.createEl("p", { text: "Open PRはありません。" }); return; }
  const table = root.createEl("table", { cls: "dataview table-view-table" });
  const head = table.createEl("thead").createEl("tr");
  for (const label of ["PR", "PR Status", "Bound Issue"]) head.createEl("th", { text: label });
  const body = table.createEl("tbody");
  for (const pull of pulls) {
    const row = body.createEl("tr");
    const prCell = row.createEl("td");
    const number = positive(pull?.number);
    const title = String(pull?.title ?? "").trim(), url = String(pull?.url ?? "").trim();
    const state = String(pull?.status ?? "").trim().toLowerCase();
    if (number !== null && url) externalLink(prCell, `#${number}${title ? ` ${title}` : ""}`, url);
    else prCell.setText(title || "-");
    row.createEl("td").setText(state === "draft" ? "Draft" : state === "ready" ? "Ready" : "Unknown");
    const issueCell = row.createEl("td");
    const bound = pull?.bound_issues ? array(pull.bound_issues) : [];
    if (bound.length === 0) { issueCell.setText("-"); continue; }
    bound.forEach((issue, index) => {
      if (index > 0) issueCell.appendText(", ");
      const issueNumber = positive(issue?.number), issueUrl = String(issue?.url ?? "").trim();
      if (issueNumber !== null && issueUrl) {
        const issueRepository = String(issue?.repository ?? "").trim();
        externalLink(issueCell, issueRepository && issueRepository !== repository ? `${issueRepository}#${issueNumber}` : `#${issueNumber}`, issueUrl);
      } else issueCell.appendText("-");
    });
  }
}

/** Draws the status of `current` (a Project Entry). Draws nothing when GitHub watching is off. */
export function renderGithubStatus(root: GhNode, pages: Page[], current: Page): void {
  root.empty();
  const repository = String(current?.github_repo ?? "").trim();
  if (!(isTrue(current?.github_watch) && repository.length > 0)) return;
  root.createEl("h1", { text: "GitHub Status" });
  const statusPath = `${current.file.folder}/Status`;
  const status = pages.find(p => p.file.path === statusPath || p.file.path === `${statusPath}.md`) ?? null;
  if (!status) { root.createEl("p", { text: "GitHub Statusはまだ同期されていません。" }); return; }
  if (!isTrue(status.github_status_managed) || String(status.github_repo ?? "").trim() !== repository) {
    root.createEl("p", { text: "GitHub Statusの同期データがProjectと一致しません。" }); return;
  }
  openIssues(root, status);
  openPullRequests(root, status, repository);
}
