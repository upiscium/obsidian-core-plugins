# ObsidianCore の埋め込みを、プラグインのコードブロックへ置き換える設計案

**状態: 提案（User の承認待ち）。ObsidianCore には何も変更していない。**
調査対象: ObsidianCore `f037120`（`98-System/02-embed/**` の `dv.view(...)` 48 ファイル）。

## 1. 現状
Entry ノート・Dashboard は、`meta-bind-embed` で `98-System/02-embed/**` のノートを読み込み、
その中の ` ```dvjs ` ブロックが `dv.view("98-System/04-view/…")` を呼んでいる。
置き換えるのは、**この 02-embed のノートの中身（` ```dvjs ` ブロック）だけ**。Entry ノートや Dashboard は変更しない。

`current`（このブロックを置いたノート）は、Dataview の `dv.current()` と同じく、ブロックを描画するときの `sourcePath` で決まる。
Meta Bind の埋め込みの中でも Dataview が動いている以上、プラグインのブロックも同じ `sourcePath` を受け取るはずだが、**実機での確認が必要**（最初の PR の確認項目に入れる）。

## 2. 置き換えの対応表
| 02-embed のファイル | 旧（`04-view/…`） | 新（コードブロック） |
|---|---|---|
| `03-table/active-idea-table` ほか Idea 表 9 本 | `ideas/idea_table` | `core-ideas`（`mode`、`workspace: current` / `project: current` / `adoptedProject: current`、`limit`） |
| `03-table/knowledge-table`、`updated-knowledge-table` | `knowledge/*` | `core-knowledge`、`core-recent-knowledge` |
| `03-table/active-project-table`、`archived-project-table` | `projects/project_table` | `core-projects`（`mode`） |
| `03-table/active-/archived-project-note-table`、`…workspace-note-table` | `projects/note_table` | `core-notes`（`type`、`mode`） |
| `03-table/project-hub-active-/archived-table` | `projects/project_hub_table` | `core-project-hub` |
| `03-table/workspace-table`、`high-priority-project-table` | `projects/*` | `core-workspaces`、`core-high-priority-projects` |
| `03-table/project-github-status` | `projects/project_github_status` | `core-github-status` |
| `03-table/subscription-table` | `finance/subscription_table` | `core-subscriptions` |
| `dashboard/ai`、`hub/ai-hub` | `ai/proposal_table` | `core-proposals`（`mode: summary` / table） |
| `04-viz/budget-visualiser` | `finance/budget_visualiser` | `ledger-summary` |
| `04-viz/daily-budget`、`per-day-budget` | `finance/daily_budget`、`per_day_budget` | `ledger-daily`、`ledger-per-day` |
| `04-viz/categorized-expense-/income-visualiser` | `finance/categorized_*` | `ledger-categories`、`ledger-income-categories` |
| `dashboard/finance-summary` | `finance/dashboard_finance_summary` | `ledger-dashboard` |
| `04-viz/daily-work`、`work-visualiser`、`work-summary` | `work/*` | `ledger-work-daily`、`ledger-work-monthly`、`ledger-work-summary` |
| `05-task/*`（13 本、`task_table` 19 呼び出し、`task_attention`） | `tasks/task_table`、`task_attention` | `core-tasks`、`core-task-attention` |
| `05-task/recurring-tasks` | `tasks/recurring_tasks` | **置き換えない**（編集 UI。Automation の方針待ち） |
| `03-template/01-note/task-note-template.md` | `98-System/04-view/task_dependencies` | **対象外。このパスのファイルは存在しない**（既存の壊れた参照。別 Issue で扱う） |

## 3. 方針と順序
1. **グループごとに別の PR**にして、1 グループずつ実機で確認する（Core の PR・マージは、毎回 User の承認を取る）。
   1. Ledger（Finance / Work）。プラグイン側の確認が済んでいる。
   2. Idea / Project / Workspace / Note / Knowledge / AI / GitHub 状況 / サブスク。
   3. **Task の表は最後**。旧版の「完了」「削除」「Inboxへ」「整理」の操作列が、プラグイン側にまだない。操作列を移してから置き換える（置き換えると機能が減るため）。
2. **旧 `04-view/*.js` と `05-lib`、旧テストは、このとき消さない。** 全グループが実機で確認できてから、別の PR で退役させる（戻せる状態を保つ）。
3. 戻し方: 各 PR は、`02-embed` のファイルの中身だけを変えるので、`git revert` 1 回で元の Dataview に戻る。

## 4. プラグインが入っていない端末の扱い
置き換えると、プラグインが入っていない端末では、ブロックが**ただのコードとして表示される**（Dataview のようなエラーも出ない）。
- 案 A（推奨）: Core の README に「`upiscium-core-views`、`upiscium-core-ledger` が必要」と明記し、Doctor に「必要なプラグインが有効か」の検査を足す（読み取り専用）。BRAT 経由で入れる前提は変わらない。
- 案 B: 旧 `dvjs` ブロックを、プラグインのブロックと並べて残す（二重表示になるので非推奨）。
- 案 C: プラグインが有効なときだけ描画する薄いラッパーを Meta Bind 側に作る（複雑。今回は見送り）。

## 5. Core 側の影響
- Core の CI は `98-System/99-dev/test/*.test.mjs` が、埋め込みの中身（`04-view/tasks/task_table` 等の文字列）を検査している（約 18 ファイル: `task-view-organization`、`task-list-order-contracts`、`idea-v1-contracts`、`project-github-status-table`、`dataview-retirement-contracts` ほか）。置き換えと同じ PR で、検査の期待値を新しいブロックに更新する。
- `99-dev/tools/system-reference-audit.mjs --check-interfaces`（公開インターフェースの保護）が、埋め込みの basename（`[[active-idea-table]]` など）を保護している。**02-embed のファイル名は変えない**ので、影響しない見込み。実装時に実行して確認する。
- Core は公開用の投影（`Sync public projection from ObsidianVault`）のため、Live Vault 側の同じファイルとの食い違いに注意が必要。PR を出す前に、Live Vault に同じ変更を入れる手順を User と確認する。

## 6. 承認してほしいこと
1. 上の対応表と、順序（Ledger → Idea 等 → Task は操作列のあと）でよいか。
2. プラグインがない端末の扱いは案 A でよいか。
3. 最初の PR は Ledger（Finance / Work の 02-embed 9 ファイル）でよいか。
