// Port of ObsidianCore `proposal_idea_utils.js`: planning of "Keep as Idea" for AI proposals.
// Behavior and messages must stay identical (parity-tested against the original).
export const PROPOSAL_ROOT = "04-AI/Proposals";
export const IDEA_ROOT = "05-Idea";
export const PROPOSAL_TYPE = "knowledge-proposal";
const SHA256 = /^[0-9a-f]{64}$/;
const PROVENANCE = /^<!-- oa-proposal: (\{.*\}) -->[ \t]*$/;
const PROPOSAL_EMBED =
  /^```meta-bind-embed[ \t]*\n[ \t]*\[\[(?:98-System\/02-embed\/00-meta\/)?knowledge-proposal-meta(?:\|knowledge-proposal-meta)?\]\][ \t]*\n```[ \t]*\n*/m;

export function requireSha(value: unknown, label: string): string {
  const text = String(value ?? "").trim();
  if (!SHA256.test(text)) throw new Error(`${label}が不正です`);
  return text;
}

// Only a Markdown file directly inside 04-AI/Proposals/ is a proposal note.
export function isProposalPath(path: unknown): boolean {
  const value = String(path ?? "");
  const prefix = `${PROPOSAL_ROOT}/`;
  if (!value.startsWith(prefix) || !value.endsWith(".md")) return false;
  const name = value.slice(prefix.length, -3);
  return Boolean(name) && !name.includes("/") && name !== "." && name !== "..";
}

export function isProposalNote(path: unknown, frontmatter: Record<string, unknown> | null | undefined): boolean {
  return isProposalPath(path) && String(frontmatter?.type ?? "").trim() === PROPOSAL_TYPE;
}

export function ideaTitleFromPath(path: unknown): string {
  if (!isProposalPath(path)) throw new Error("提案ノートのパスではありません");
  return String(path).slice(`${PROPOSAL_ROOT}/`.length, -3);
}

// The provenance comment is the last non-blank line written by ObsidianAutomation.
export function parseProvenance(content: unknown): { sourceSha256: string; generationSha256: string; lineIndex: number } {
  const lines = String(content ?? "").replace(/\r\n/g, "\n").split("\n");
  let index = lines.length - 1;
  while (index >= 0 && lines[index].trim() === "") index -= 1;
  const match = index >= 0 ? lines[index].match(PROVENANCE) : null;
  if (!match) throw new Error("提案の出所の記録が見つかりません");
  let record: any;
  try {
    record = JSON.parse(match[1]);
  } catch {
    throw new Error("提案の出所の記録を読み取れません");
  }
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("提案の出所の記録が不正です");
  return {
    sourceSha256: requireSha(record.source_sha256, "source_sha256"),
    generationSha256: requireSha(record.generation_sha256, "generation_sha256"),
    lineIndex: index
  };
}

// Remove everything that belongs to the proposal workflow; keep the note body.
export function stripProposalEnvelope(content: unknown): string {
  const text = String(content ?? "").replace(/\r\n/g, "\n");
  if (text.includes("\r")) throw new Error("提案ノートにlone CRがあります");
  if (!text.startsWith("---\n")) throw new Error("提案ノートにfrontmatterがありません");
  const close = text.indexOf("\n---\n", 4);
  if (close < 0) throw new Error("提案ノートのfrontmatterが閉じていません");
  const frontmatter = text.slice(4, close).split("\n");
  if (!frontmatter.some(line => line.trim() === `type: ${PROPOSAL_TYPE}`)) throw new Error("knowledge-proposalではありません");

  parseProvenance(text); // the trailing record must be present and valid
  const lines = text.slice(close + 5).split("\n");
  let last = lines.length - 1;
  while (last >= 0 && lines[last].trim() === "") last -= 1;
  if (last < 0 || !PROVENANCE.test(lines[last])) throw new Error("提案の出所の記録が末尾にありません");

  let body = lines.slice(0, last).join("\n").replace(/^\n+/, "");
  if (!PROPOSAL_EMBED.test(body)) throw new Error("提案の承認用の埋め込みが見つかりません");
  body = body.replace(PROPOSAL_EMBED, "");
  if (!body.trim()) throw new Error("Ideaとして保存する本文が空です");
  return body.replace(/\s+$/, "") + "\n";
}

const yamlString = (value: unknown) => JSON.stringify(String(value ?? ""));

export function buildIdeaContent(args: {
  title: unknown; created: unknown; workspace: unknown; project?: unknown;
  sourceSha256: unknown; generationSha256: unknown; body: unknown;
}): string {
  const { title, created, workspace, project = null, sourceSha256, generationSha256, body } = args;
  const safeTitle = String(title ?? "").trim();
  const safeDate = String(created ?? "").trim();
  const safeWorkspace = String(workspace ?? "").trim();
  if (!safeTitle) throw new Error("Idea titleが空です");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(safeDate)) throw new Error("Idea createdが不正です");
  if (!safeWorkspace) throw new Error("Idea Workspaceが空です");

  const normalizedBody = String(body ?? "").replace(/\r\n/g, "\n");
  if (!normalizedBody.trim() || normalizedBody.includes("\r")) throw new Error("Idea bodyが不正です");

  return [
    "---",
    "type: idea",
    `title: ${yamlString(safeTitle)}`,
    `created: ${safeDate}`,
    `workspace: ${yamlString(safeWorkspace)}`,
    `project: ${project ? yamlString(project) : ""}`,
    "status: active",
    "adopted_project:",
    "adopted_at:",
    "aliases: []",
    "tags: []",
    "origin: ai-proposal",
    `ai_proposal_source_sha256: ${requireSha(sourceSha256, "source_sha256")}`,
    `ai_proposal_generation_sha256: ${requireSha(generationSha256, "generation_sha256")}`,
    "---",
    "```meta-bind-embed",
    "[[idea-meta]]",
    "```",
    "",
    normalizedBody.trimEnd(),
    ""
  ].join("\n");
}

export type IdeaPlan =
  | { ok: true; title: string; sourceSha256: string; generationSha256: string; content: string }
  | { ok: false; error: string };

// Pure planning step: everything that can be decided without touching the Vault.
export function planIdeaConversion(args: {
  sourcePath: string; frontmatter: Record<string, unknown> | null | undefined; content: unknown;
  created: unknown; workspace: unknown; project?: unknown;
}): IdeaPlan {
  const { sourcePath, frontmatter, content, created, workspace, project = null } = args;
  try {
    if (!isProposalNote(sourcePath, frontmatter)) return { ok: false, error: "04-AI/Proposals直下のknowledge-proposalではありません" };
    const provenance = parseProvenance(content);
    const body = stripProposalEnvelope(content);
    const title = ideaTitleFromPath(sourcePath);
    return {
      ok: true, title,
      sourceSha256: provenance.sourceSha256,
      generationSha256: provenance.generationSha256,
      content: buildIdeaContent({ title, created, workspace, project, sourceSha256: provenance.sourceSha256,
        generationSha256: provenance.generationSha256, body })
    };
  } catch (error) {
    return { ok: false, error: String((error as Error)?.message ?? error) };
  }
}

// ---- Keep as Workspace Note / Project Note (new in the plugin; no legacy script) ----

export type NoteKind = "workspace-note" | "project-note";

export function buildNoteContent(args: {
  kind: NoteKind; workspace: unknown; project?: unknown; sourceSha256: unknown; generationSha256: unknown; body: unknown;
}): string {
  const { kind, workspace, project = null, sourceSha256, generationSha256, body } = args;
  const safeWorkspace = String(workspace ?? "").trim();
  const safeProject = String(project ?? "").trim();
  if (!safeWorkspace) throw new Error("Note Workspaceが空です");
  if (kind === "project-note" && !safeProject) throw new Error("Note Projectが空です");
  const normalizedBody = String(body ?? "").replace(/\r\n/g, "\n");
  if (!normalizedBody.trim() || normalizedBody.includes("\r")) throw new Error("Note bodyが不正です");

  return [
    "---",
    `type: ${kind}`,
    ...(kind === "project-note" ? [`project: ${yamlString(safeProject)}`] : []),
    `workspace: ${yamlString(safeWorkspace)}`,
    "category:",
    "lifecycle: active",
    "aliases: []",
    "tags: []",
    "origin: ai-proposal",
    `ai_proposal_source_sha256: ${requireSha(sourceSha256, "source_sha256")}`,
    `ai_proposal_generation_sha256: ${requireSha(generationSha256, "generation_sha256")}`,
    "---",
    "```meta-bind-embed",
    `[[${kind}-meta]]`,
    "```",
    "",
    normalizedBody.trimEnd(),
    ""
  ].join("\n");
}

export type NotePlan =
  | { ok: true; title: string; sourceSha256: string; generationSha256: string; content: string }
  | { ok: false; error: string };

export function planNoteConversion(args: {
  kind: NoteKind; sourcePath: string; frontmatter: Record<string, unknown> | null | undefined; content: unknown;
  workspace: unknown; project?: unknown;
}): NotePlan {
  const { kind, sourcePath, frontmatter, content, workspace, project = null } = args;
  try {
    if (!isProposalNote(sourcePath, frontmatter)) return { ok: false, error: "04-AI/Proposals直下のknowledge-proposalではありません" };
    const provenance = parseProvenance(content);
    const body = stripProposalEnvelope(content);
    const title = ideaTitleFromPath(sourcePath);
    return {
      ok: true, title,
      sourceSha256: provenance.sourceSha256,
      generationSha256: provenance.generationSha256,
      content: buildNoteContent({ kind, workspace, project, sourceSha256: provenance.sourceSha256,
        generationSha256: provenance.generationSha256, body })
    };
  } catch (error) {
    return { ok: false, error: String((error as Error)?.message ?? error) };
  }
}
