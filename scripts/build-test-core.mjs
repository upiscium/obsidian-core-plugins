// Bundles the framework-free cores for Node tests (no `obsidian` import involved).
import esbuild from "esbuild";
const common = { bundle: true, format: "esm", platform: "node", target: "node22", logLevel: "warning" };
await esbuild.build({ ...common, entryPoints: ["plugins/doctor/src/core/diagnose.ts"], outfile: ".test-build/doctor-core.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/tasks/src/reschedule-flow.ts"], outfile: ".test-build/tasks-reschedule.mjs" });
await esbuild.build({ ...common, entryPoints: ["packages/shared/src/schedule.ts"], outfile: ".test-build/shared-schedule.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/tasks/src/preview.ts"], outfile: ".test-build/tasks-preview.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/tasks/src/dependency-flow.ts"], outfile: ".test-build/tasks-dependency.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/tasks/src/context-flow.ts"], outfile: ".test-build/tasks-context.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/entities/src/create-idea-flow.ts"], outfile: ".test-build/entities-create-idea.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/entities/src/transition-flow.ts"], outfile: ".test-build/entities-transition.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/entities/src/idea-context-flow.ts"], outfile: ".test-build/entities-idea-context.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/entities/src/create-entity-flow.ts"], outfile: ".test-build/entities-create-entity.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/review/src/flows.ts"], outfile: ".test-build/review-flows.mjs" });
await esbuild.build({ ...common, entryPoints: ["packages/shared/src/proposal.ts"], outfile: ".test-build/shared-proposal.mjs" });
await esbuild.build({ ...common, entryPoints: ["packages/shared/src/knowledge-promotion.ts"], outfile: ".test-build/shared-knowledge-promotion.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/tasks/src/delete-task-flow.ts"], outfile: ".test-build/tasks-delete.mjs" });
await esbuild.build({ ...common, entryPoints: ["plugins/entities/src/delete-entity-flow.ts"], outfile: ".test-build/entities-delete.mjs" });
