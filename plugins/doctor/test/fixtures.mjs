// Shared Vault fixture: path -> frontmatter. Covers healthy and broken Workspace / Project / Task / Idea.
const W = "[[03-Workspace/Research|Research]]";
const P = "[[10-Project/Alpha|Alpha]]";
const idea = (extra = {}) => ({ type: "idea", title: "T", created: "2026-11-01", workspace: W, project: "", status: "active",
  adopted_project: "", adopted_at: "", aliases: [], tags: [], ...extra });
const task = (extra = {}) => ({ type: "task", status: "todo", priority: "high", workspace: W, project: P, due: "2026-12-01", ...extra });

export const fixtures = {
  healthy: {
    "03-Workspace/Research.md": { type: "workspace", uid: "w1", lifecycle: "active" },
    "03-Workspace/Personal.md": { type: "workspace", uid: "w2", lifecycle: "inactive" },
    "10-Project/Alpha.md": { type: "project", uid: "p1", status: "running", priority: "high", workspace: W },
    "02-Task/Do.md": task(),
    "05-Idea/Good.md": idea({ project: P }),
    "05-Idea/Adopted.md": idea({ status: "adopted", adopted_project: P, adopted_at: "2026-11-02" })
  },
  entities: {
    "03-Workspace/NoUid.md": { type: "workspace", lifecycle: "active" },
    "03-Workspace/Dup1.md": { type: "workspace", uid: "dup", lifecycle: "weird", status: "active", priority: "high" },
    "03-Workspace/Dup2.md": { type: "workspace", uid: " dup ", lifecycle: "archived" },
    "10-Project/Bad.md": { type: "project", uid: "p9", status: "paused", priority: "urgent", workspace: "Research" },
    "10-Project/Done.md": { type: "project", uid: "p8", status: "done", github_watch: true, workspace: "[[Missing]]" },
    "10-Project/NoWs.md": { type: "project", uid: "p7", status: "running" },
    "10-Project/Obj.md": { type: "project", uid: "p6", status: "stable", workspace: { path: "03-Workspace/Dup2.md", display: "x" } }
  },
  tasks: {
    "03-Workspace/Research.md": { type: "workspace", uid: "w1", lifecycle: "active" },
    "03-Workspace/Other.md": { type: "workspace", uid: "w2", lifecycle: "active" },
    "10-Project/Alpha.md": { type: "project", uid: "p1", status: "running", workspace: W },
    "10-Project/Orphan.md": { type: "project", uid: "p2", status: "running", workspace: "[[Nope]]" },
    "02-Task/Pack.md": { type: "task-pack", status: "todo" },
    "02-Task/Old.md": { type: "todo", status: "wip", priority: "p0" },
    "02-Task/DoneNoDate.md": task({ status: "done" }),
    "02-Task/DoneBadDate.md": task({ status: "done", completed: "2026-13-40" }),
    "02-Task/DoneGood.md": task({ status: "done", completed: "2026-11-30T09:30:00+09:00" }),
    "02-Task/TodoCompleted.md": task({ completed: "2026-11-01" }),
    "02-Task/Reversed.md": task({ start: "2026-12-05", due: "2026-12-01" }),
    "02-Task/Compact.md": task({ start: "20261201", due: "2026-12-02" }),
    "02-Task/NoDue.md": task({ triaged: true, due: null }),
    "02-Task/Backlog.md": task({ triaged: true, backlog: true, due: null }),
    "02-Task/StringRefs.md": task({ workspace: "Research", project: "Alpha" }),
    "02-Task/Mismatch.md": task({ workspace: "[[03-Workspace/Other|Other]]" }),
    "02-Task/NoWs.md": task({ workspace: null }),
    "02-Task/OrphanProject.md": task({ project: "[[10-Project/Orphan|Orphan]]" }),
    "02-Task/Unresolved.md": task({ workspace: "[[Ghost]]", project: "[[Phantom]]" }),
    "02-Task/LinkObj.md": task({ workspace: { path: "03-Workspace/Research.md" } })
  },
  ideas: {
    "03-Workspace/Research.md": { type: "workspace", uid: "w1", lifecycle: "active" },
    "03-Workspace/Other.md": { type: "workspace", uid: "w2", lifecycle: "active" },
    "10-Project/Alpha.md": { type: "project", uid: "p1", status: "running", workspace: W },
    "10-Project/Beta.md": { type: "project", uid: "p2", status: "running", workspace: "[[03-Workspace/Other|Other]]" },
    "10-Project/Alpha-dup.md": { type: "project", uid: "p3", status: "running", workspace: W },
    "99-Elsewhere/Alpha.md": { type: "project", uid: "px" },
    "05-Idea/NoTitle.md": idea({ title: "  " }),
    "05-Idea/BadDate.md": idea({ created: "yesterday" }),
    "05-Idea/BadStatus.md": idea({ status: "todo" }),
    "05-Idea/BadArrays.md": idea({ aliases: "a", tags: [1] }),
    "05-Idea/Legacy.md": idea({ status: "adopted" }),
    "05-Idea/Partial.md": idea({ status: "adopted", adopted_project: P }),
    "05-Idea/ActiveAdopted.md": idea({ adopted_project: P, adopted_at: "2026-11-02" }),
    "05-Idea/BadAdoptedAt.md": idea({ status: "adopted", adopted_project: P, adopted_at: "2026-02-30" }),
    "05-Idea/Complete.md": idea({ status: "archived", adopted_project: P, adopted_at: "2026-11-02" }),
    "05-Idea/NoWorkspace.md": idea({ workspace: null }),
    "05-Idea/ArrayWs.md": idea({ workspace: [W] }),
    "05-Idea/ShortWs.md": idea({ workspace: "[[Research]]" }),
    "05-Idea/PlainWs.md": idea({ workspace: "Research" }),
    "05-Idea/Ghost.md": idea({ workspace: "[[Ghost]]", project: "[[Phantom]]" }),
    "05-Idea/AmbigProject.md": idea({ project: "[[Alpha]]" }),
    "05-Idea/StaleQualified.md": idea({ project: "[[10-Project/Gone|Gone]]" }),
    "05-Idea/CrossWs.md": idea({ project: "[[10-Project/Beta|Beta]]" }),
    "05-Idea/CrossAdopted.md": idea({ status: "adopted", adopted_project: "[[10-Project/Beta|Beta]]", adopted_at: "2026-11-02" }),
    "05-Idea/FragmentRef.md": idea({ project: "[[10-Project/Alpha#H|Alpha]]" }),
    "05-Idea/MultiRef.md": idea({ project: "[[10-Project/Alpha]] [[10-Project/Beta]]" })
  },
  notes: {
    "03-Workspace/Research.md": { type: "workspace", uid: "w1", lifecycle: "active" },
    "03-Workspace/Other.md": { type: "workspace", uid: "w2", lifecycle: "active" },
    "10-Project/Alpha.md": { type: "project", uid: "p1", status: "running", workspace: W },
    "10-Project/Orphan.md": { type: "project", uid: "p2", status: "running", workspace: "[[Nope]]" },
    "03-Workspace/GoodNote.md": { type: "workspace-note", workspace: W, lifecycle: "active", category: "memo", aliases: [], tags: [] },
    "03-Workspace/BadNote.md": { type: "workspace-note", lifecycle: "gone", category: "poem", aliases: "x", tags: [2], status: "x", priority: "y" },
    "10-Project/GoodPNote.md": { type: "project-note", project: P, workspace: W, lifecycle: "archived", aliases: [], tags: [] },
    "10-Project/PNoteNoWs.md": { type: "project-note", project: P, lifecycle: "active", aliases: [], tags: [] },
    "10-Project/PNoteCross.md": { type: "project-note", project: P, workspace: "[[03-Workspace/Other|Other]]", lifecycle: "active", aliases: [], tags: [] },
    "10-Project/PNoteOrphan.md": { type: "project-note", project: "[[10-Project/Orphan|Orphan]]", workspace: W, lifecycle: "active", aliases: [], tags: [] },
    "10-Project/PNoteGhost.md": { type: "project-note", project: "Ghost", lifecycle: "active", aliases: [], tags: [] },
    "10-Project/PNoteNone.md": { type: "project-note", lifecycle: "active", aliases: [], tags: [] }
  },
  knowledge: {
    "11-Knowledge/Good.md": { type: "knowledge-note", status: "active", category: "spec", maturity: "stable", source_type: "web" },
    "11-Knowledge/Optional.md": { type: "knowledge-note", status: "outdated" },
    "11-Knowledge/Bad.md": { type: "knowledge-note", status: "bogus", category: "essay", maturity: "ripe", source_type: "dream" },
    "11-Knowledge/Other.md": { type: "memo", status: "bogus" }
  },
  dependencies: {
    "02-Task/A.md": task({ depends_on: ["[[02-Task/B|B]]"] }),
    "02-Task/B.md": task({ depends_on: ["[[02-Task/C|C]]"] }),
    "02-Task/C.md": task({ depends_on: ["[[02-Task/A|A]]"] }),
    "02-Task/Self.md": task({ depends_on: ["[[02-Task/Self|Self]]"] }),
    "02-Task/Dup.md": task({ depends_on: ["[[02-Task/Ok|Ok]]", "[[Ok]]"] }),
    "02-Task/Ok.md": task(),
    "02-Task/Scalar.md": task({ depends_on: "[[02-Task/Ok|Ok]]" }),
    "02-Task/Plain.md": task({ depends_on: ["Ok"] }),
    "02-Task/Missing.md": task({ depends_on: ["[[Ghost]]", "[[05-Idea/NotTask]]"] }),
    "02-Task/Empty.md": task({ depends_on: [] }),
    "02-Task/Null.md": task({ depends_on: null }),
    "02-Task/Pack.md": { type: "task-pack", status: "todo", depends_on: ["[[Ghost]]"] },
    "02-Task/Dependent.md": task({ depends_on: ["[[02-Task/A|A]]"] }),
    "05-Idea/NotTask.md": idea()
  },
  ignoredTypes: {
    "03-Workspace/Research.md": { type: "workspace", uid: "w1", lifecycle: "active" },
    "02-Task/NotATask.md": { type: "memo" },
    "02-Task/Plain.md": {},
    "00-Misc/Loose.md": { type: "idea", title: "" },
    "05-Idea/Plain.md": {}
  },
  empty: {}
};
