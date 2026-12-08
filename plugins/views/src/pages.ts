import type { App, TFile } from "obsidian";
import { type Page, localDay } from "../../../packages/shared/src/views-model";

/** The Vault as Dataview-like pages: `file` information plus the note's frontmatter properties. */
export function readPages(app: App): Page[] {
  const pages: Page[] = [];
  for (const file of app.vault.getMarkdownFiles() as TFile[]) {
    const fm = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    pages.push({
      ...fm,
      file: {
        path: file.path, name: file.basename, basename: file.basename, folder: file.parent?.path === "/" ? "" : file.parent?.path ?? "",
        mtime: file.stat.mtime, ctime: file.stat.ctime, mday: localDay(file.stat.mtime)
      }
    });
  }
  return pages;
}
