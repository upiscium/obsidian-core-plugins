import { type MarkdownPostProcessorContext, MarkdownRenderChild, Plugin } from "obsidian";
import { type Args, parseArgs, resolveCurrent } from "./args";
import {
  type IdeaConfig, type ProposalConfig, defaultIdeaConfig, defaultKnowledgeConfig, defaultProposalConfig, defaultRecentConfig,
  ideaTable, knowledgeTable, proposalTable, recentKnowledge
} from "./models";
import { type Node, draw } from "./render";
import { readPages } from "./pages";
import type { Page, ViewModel } from "../../../packages/shared/src/views-model";

/** A block that redraws itself (after a short pause) when notes change, like the Dataview views did. */
class LiveBlock extends MarkdownRenderChild {
  private timer: number | null = null;
  constructor(el: HTMLElement, private plugin: ViewsPlugin, private build: (pages: Page[]) => ViewModel) { super(el); }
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
      model = this.build(readPages(this.plugin.app));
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
    this.block("core-proposals", args => {
      const c: ProposalConfig = { ...defaultProposalConfig(), ...(args.mode === "summary" || args.mode === "table" ? { mode: args.mode } : {}), ...(typeof args.emptyMessage === "string" ? { emptyMessage: args.emptyMessage } : {}) };
      return pages => proposalTable(pages, c);
    });
  }

  private block(name: string, make: (args: Args, sourcePath: string) => (pages: Page[]) => ViewModel) {
    this.registerMarkdownCodeBlockProcessor(name, (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
      ctx.addChild(new LiveBlock(el, this, make(parseArgs(source), ctx.sourcePath)));
    });
  }
}
