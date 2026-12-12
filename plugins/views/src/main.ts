import { type MarkdownPostProcessorContext, MarkdownRenderChild, Plugin } from "obsidian";
import { type Args, parseArgs, resolveCurrent } from "./args";
import {
  type IdeaConfig, type ProposalConfig, defaultIdeaConfig, defaultKnowledgeConfig, defaultProposalConfig, defaultRecentConfig,
  highPriorityProjects, ideaTable, knowledgeTable, noteTable, projectHubTable, projectTable, proposalTable, recentKnowledge, updatedWorkspaces, workspaceTable
} from "./models";
import { type TaskConfig, TASK_MODES, defaultTaskConfig, taskAttention, taskTable } from "./task-models";
import { type Node, draw } from "./render";
import { subscriptionTable } from "./subscription-model";
import { type GhNode, renderGithubStatus } from "./github-status";
import { readPages } from "./pages";
import type { Page, ViewModel } from "../../../packages/shared/src/views-model";

/** A block that redraws itself (after a short pause) when notes change, like the Dataview views did. */
class LiveBlock extends MarkdownRenderChild {
  private timer: number | null = null;
  constructor(el: HTMLElement, private plugin: ViewsPlugin, private build: (pages: Page[]) => ViewModel | ((root: HTMLElement) => void)) { super(el); }
  onload() {
    this.paint();
    const again = () => this.schedule();
    this.registerEvent(this.plugin.app.metadataCache.on("changed", again));
    this.registerEvent(this.plugin.app.vault.on("create", again));
    this.registerEvent(this.plugin.app.vault.on("delete", again));
    this.registerEvent(this.plugin.app.vault.on("rename", again));
  }
  onunload() { if (this.timer !== null) window.clearTimeout(this.timer); }
  private schedule() {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.paint(), 800);
  }
  private paint() {
    let model: ViewModel;
    try {
      const built = this.build(readPages(this.plugin.app));
      if (typeof built === "function") { built(this.containerEl); return; }
      model = built;
    } catch (error) {
      model = { kind: "paragraph", text: `表示できません: ${String((error as Error)?.message ?? error)}` };
    }
    draw(this.containerEl as unknown as Node, model, path => { void this.plugin.app.workspace.openLinkText(path, "", false); });
  }
}

export default class ViewsPlugin extends Plugin {
  async onload() {
    this.block("core-ideas", (args, source) => {
      const c: IdeaConfig = { ...defaultIdeaConfig(), mode: (args.mode as IdeaConfig["mode"]) ?? "active",
        workspace: resolveCurrent(args.workspace, source), project: resolveCurrent(args.project, source), adoptedProject: resolveCurrent(args.adoptedProject, source),
        limit: typeof args.limit === "number" ? args.limit : null, emptyMessage: typeof args.emptyMessage === "string" ? args.emptyMessage : defaultIdeaConfig().emptyMessage };
      return pages => ideaTable(pages, c);
    });
    this.block("core-knowledge", args => {
      const c = { ...defaultKnowledgeConfig(), ...(typeof args.source === "string" ? { source: args.source } : {}), ...(typeof args.emptyMessage === "string" ? { emptyMessage: args.emptyMessage } : {}) };
      return pages => knowledgeTable(pages, c);
    });
    this.block("core-recent-knowledge", args => {
      const c = { ...defaultRecentConfig(), ...(typeof args.source === "string" ? { source: args.source } : {}), ...(typeof args.days === "number" ? { days: args.days } : {}), ...(typeof args.limit === "number" ? { limit: args.limit } : {}) };
      return pages => {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        return recentKnowledge(pages, c, today.getTime());
      };
    });
    const msg = (v: unknown, d: string) => typeof v === "string" ? v : d;
    const mode = (v: unknown) => v === "archived" ? "archived" as const : "active" as const;
    // The project / workspace tables of a Workspace Entry: `current` is the note holding the block.
    this.block("core-projects", (args, source) => pages => {
      const current = pages.find(p => p.file.path === source);
      if (!current) throw new Error("このブロックは、Workspace のノートの中に置いてください。");
      return projectTable(pages, current, { mode: mode(args.mode), emptyMessage: msg(args.emptyMessage, "対象のProjectはありません。") });
    });
    this.block("core-workspaces", args => pages => workspaceTable(pages, msg(args.emptyMessage, "Workspaceはまだありません。")));
    this.block("core-project-hub", args => pages => projectHubTable(pages, { mode: mode(args.mode), emptyMessage: msg(args.emptyMessage, "対象のProjectはありません。") }));
    this.block("core-high-priority-projects", args => pages => highPriorityProjects(pages, msg(args.emptyMessage, "High Priority Projectはありません。")));
    this.block("core-notes", (args, source) => pages => {
      const current = pages.find(p => p.file.path === source);
      if (!current) throw new Error("このブロックは、ノートの中に置いてください。");
      return noteTable(pages, current, { source: msg(args.source, current.file.folder), type: args.type as never, mode: mode(args.mode),
        excludeCurrentFile: args.excludeCurrentFile === "false" ? false : true, emptyMessage: msg(args.emptyMessage, "対象のノートはありません。") });
    });
    this.block("core-updated-workspaces", () => pages => { const t = new Date(); t.setHours(0, 0, 0, 0); return updatedWorkspaces(pages, t.getTime()); });
    const midnight = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t.getTime(); };
    // Task tables (read-only: no done / delete / triage buttons). `project: current` / `workspace: current` filter by the note holding the block.
    this.block("core-tasks", (args, source) => pages => {
      const mode = (typeof args.mode === "string" ? args.mode : "primary") as TaskConfig["mode"];
      if (!TASK_MODES.includes(mode)) throw new Error(`mode は ${TASK_MODES.join(" | ")} のいずれかにしてください (指定: ${String(args.mode)})`);
      const c: TaskConfig = { ...defaultTaskConfig(), mode, source: msg(args.source, "02-Task"), emptyMessage: msg(args.emptyMessage, defaultTaskConfig().emptyMessage),
        project: resolveCurrent(args.project, source), workspace: resolveCurrent(args.workspace, source) };
      return taskTable(pages, c, midnight());
    });
    this.block("core-task-attention", args => pages => taskAttention(pages, midnight(), typeof args.doingStaleDays === "number" ? { doingStaleDays: args.doingStaleDays } : {}));
    // The GitHub status of the Project Entry holding the block (reads the Project's `Status` note).
    this.block("core-github-status", (_args, source) => pages => {
      const current = pages.find(p => p.file.path === source);
      if (!current) throw new Error("このブロックは、Project のノートの中に置いてください。");
      return root => renderGithubStatus(root as unknown as GhNode, pages, current);
    });
    this.block("core-subscriptions", () => pages => subscriptionTable(pages));
    this.block("core-proposals", args => {
      const c: ProposalConfig = { ...defaultProposalConfig(), ...(args.mode === "summary" || args.mode === "table" ? { mode: args.mode } : {}), ...(typeof args.emptyMessage === "string" ? { emptyMessage: args.emptyMessage } : {}) };
      return pages => proposalTable(pages, c);
    });
  }

  private block(name: string, make: (args: Args, sourcePath: string) => (pages: Page[]) => ViewModel | ((root: HTMLElement) => void)) {
    this.registerMarkdownCodeBlockProcessor(name, (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
      ctx.addChild(new LiveBlock(el, this, make(parseArgs(source), ctx.sourcePath)));
    });
  }
}
