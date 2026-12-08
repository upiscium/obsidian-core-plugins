async function loadExpression(path) {
  const source = await dv.io.load(path);
  if (!source) throw new Error(`Dataview library not found: ${path}`);
  return new Function(`"use strict"; return (${source});`)();
}

const I = await loadExpression("98-System/01-script/idea_meta_utils.js");
const R = await loadExpression("98-System/01-script/reference_utils.js");
const V = await loadExpression("98-System/05-lib/shared/view_utils.js");

const config = {
  mode: "active", // active | adopted | archived | all
  workspace: null,
  project: null,        // the related Project (`project`) is this one
  adoptedProject: null, // the formally adopted Project (`adopted_project`) is this one
  limit: null,
  emptyMessage: "対象のIdeaはありません。",
  ...(input ?? {})
};

const allowedModes = new Set(["active", "adopted", "archived", "all"]);
if (!allowedModes.has(config.mode)) {
  throw new Error(`idea_table requires mode: active | adopted | archived | all (got: ${String(config.mode)})`);
}

let pages = dv.pages('"05-Idea"')
  .where(page => page.type === "idea");

if (config.mode !== "all") {
  pages = pages.where(page => I.normalizeStatus(page.status) === config.mode);
}
if (config.workspace) {
  pages = pages.where(page => R.matchesReference(page.workspace, config.workspace));
}
if (config.project) {
  pages = pages.where(page => R.matchesReference(page.project, config.project));
}
if (config.adoptedProject) {
  pages = pages.where(page => R.matchesReference(page.adopted_project, config.adoptedProject));
}

let rows = Array.from(pages)
  .sort((a, b) => V.compareFileMtimeDesc(a, b, dv.compare));

if (Number.isInteger(config.limit) && config.limit > 0) {
  rows = rows.slice(0, config.limit);
}

// A reference becomes a link only when it resolves to exactly one existing page of the
// expected kind (full path, or a unique name). Anything else is shown as plain text and
// marked unresolved: never a guessed link.
const workspaces = Array.from(dv.pages('"03-Workspace"').where(page => page.type === "workspace"));
const projects = Array.from(dv.pages('"10-Project"').where(page => page.type === "project"));
function cell(value, candidates) {
  if (!I.hasAdoptionValue(value)) return "—";
  const label = R.referenceLabel(value) || "—";
  const result = R.inspectReference(value, candidates);
  if (result.status === "resolved" && result.target?.file?.path) {
    return dv.fileLink(result.target.file.path, false, label);
  }
  return `${label}（未解決）`;
}
function adoptedCell(page) {
  const state = I.adoptionState(page);
  if (state === "complete") return cell(page.adopted_project, projects);
  if (state === "none") return "—";
  return "未設定（旧形式）"; // an old adopted record without a formal target is shown, never hidden
}
function adoptedDate(page) {
  return I.hasAdoptionValue(page.adopted_at) ? (I.normalizeAdoptionDate(page.adopted_at) ?? "—") : "—";
}

if (rows.length === 0) {
  dv.paragraph(config.emptyMessage);
} else if (config.mode === "active") {
  dv.table(
    ["Idea", "Workspace", "関連Project", "Status", "最終更新日"],
    rows.map(page => [
      page.file.link,
      cell(page.workspace, workspaces),
      cell(page.project, projects),
      I.statusLabel(page.status),
      V.normalizeDate(page.file.mday) ?? "—"
    ])
  );
} else {
  // adopted / archived / all: the formal target and its date are shown next to the related Project.
  dv.table(
    ["Idea", "Workspace", "関連Project", "採用先Project", "採用日", "Status", "最終更新日"],
    rows.map(page => [
      page.file.link,
      cell(page.workspace, workspaces),
      cell(page.project, projects),
      adoptedCell(page),
      adoptedDate(page),
      I.statusLabel(page.status),
      V.normalizeDate(page.file.mday) ?? "—"
    ])
  );
}
