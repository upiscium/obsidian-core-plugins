# コマンド対応表（ObsidianCore → プラグイン）

ObsidianCore `18ca849` の `98-System/00-command`（Templater の入口 30 本）を、スクリプト・書き込み内容・移行先で整理したもの。
ObsidianCore #243 の「コマンドごとの対応表」のたたき台。**公開 Core だけを読んで作った**もので、私有 Vault・QuickAdd・Startup の登録状況は含まない。

- 書き込み API は、スクリプト内の grep で機械的に拾った（`processFrontMatter` / `vault.create` / `vault.modify` / `vault.process` / `vault.trash` / `vault.rename`）。書き込む項目の列は、読んで確認した分だけ記載している。
- 旧経路は、移行が済んで実機で受入されるまで残す。新コマンドは別のコマンド ID で、自動実行はしない（二重発火なし）。

## 移行済み
| 旧コマンド | 新プラグイン / コマンド | 書き込む項目 | 状態 |
|---|---|---|---|
| `validate_vault`、`validate_task_dependencies`（Doctor の診断） | `doctor` / Run Doctor (read-only) | なし（読み取り専用） | 実機確認済み（旧検証との比較テストあり） |
| `reschedule_task` | `tasks` / Reschedule Task (start / due) | `start`, `due` | 実機確認済み（旧実装との比較テストあり） |
| `add_task_dependency` / `add_child_task_dependency` / `remove_task_dependency` | `tasks` / Add parent Task、Add child Task、Remove Task dependency | `depends_on`（開いている Task、または選んだ Task） | 実機確認済み（旧実装との比較テストあり） |
| `select_task_context` | `tasks` / Set Task Workspace / Project | `workspace`, `project`（開いている Task） | 実機確認済み（旧実装との比較テストあり） |
| `create_idea` | `entities` / Create Idea | `05-Idea/` に新規ノート 1 件（既存ノートは変更しない） | 実機確認済み（旧実装との比較テストあり） |
| `adopt_idea` / `cancel_idea_adoption` / `archive_idea` | `entities` / Adopt Idea into a Project、Cancel Idea adoption、Archive Idea | `status`, `adopted_project`, `adopted_at`（開いている Idea） | 実機確認済み（旧実装との比較テストあり。候補探索で frontmatter のないノートを無視する点だけ意図した違い） |
| `select_idea_context` | `entities` / Set Idea Workspace / Project | `workspace`, `project`（開いている Idea。採用履歴のある Idea は拒否） | 実機確認済み（旧実装との比較テストあり） |
| `create_workspace` / `create_workspace_project` / `create_workspace_note` / `create_project_note` | `entities` / Create Workspace、Create Project in this Workspace、Create Workspace Note、Create Project Note | 新規ノート 1 件と、その frontmatter の初期化（既存ノートは変更しない） | 実機確認済み（旧実装との比較テストあり） |
| `discard_proposal` / `keep_proposal_as_idea` / `promote_to_knowledge` | `review` / Discard proposal、Keep proposal as Idea、Promote note to Knowledge | 提案ノートの削除（ゴミ箱）、ノートの移動と内容の書き換え（失敗時は元に戻す）、昇格後の frontmatter の整理 | 実機確認済み（旧実装との比較テストあり。成功・失敗・ロールバックを含む） |
| `delete_task` | `tasks` / Delete Task (move to trash) | 開いている Task 1 件をローカルの `.trash` へ（#241 の仕様） | 実機確認済み（旧実装との比較テストあり） |
| `delete_entity` | `entities` / Delete Project / Workspace (move folder to trash) | Entry のフォルダ全体をローカルの `.trash` へ | 実機確認済み（旧実装との比較テストあり） |
| （新機能） | `review` / Keep proposal as Workspace Note、Keep proposal as Project Note | 提案ノートを Workspace / Project のフォルダへ移動して `workspace-note` / `project-note` に変換（失敗時は元に戻す） | 実装済み。**実機確認待ち**（旧 Core にはない機能） |
| `rename_entity` | `entities` / Rename Project / Workspace | Entry のファイル名とフォルダ名、`title` / `aliases`、名前を参照している全ノートの `project` / `workspace`（途中で失敗したら全て元に戻す） | 実機確認済み（旧実装との比較テストあり。失敗とロールバックを含む） |

## 未移行
行数は `01-script` の該当ファイル。

### Task 系（`tasks` プラグインの候補）
| 旧コマンド | 行 | 書き込み | 書き込む項目 | 移行の見立て |
|---|---|---|---|---|
| `create_recurring_task` | 191 | `createFolder`, `vault.create` | 新規ノート | Recurring の自動生成と競合しないよう、単一 Writer の確認が必要 |
| `generate_recurring_tasks` | 92 | `createFolder`, `vault.create` | 新規ノート | **自動 Writer（Startup から呼ばれる）。移行は最後**。プラグイン化の対象外とする案もある |
| Task の作成（`create_task` / `backlog_task` / `task_create_flow`） | 約 150〜240 | `vault.create` | 新規ノート | QuickAdd 経由（`00-command` には入口がない）。範囲が大きい |

### Idea / Entity 系（`entities` プラグインの候補）
| 旧コマンド | 行 | 書き込み | 書き込む項目 | 移行の見立て |
|---|---|---|---|---|

### Work / Finance 系（後回し）
| 旧コマンド | 行 | 書き込み | 移行の見立て |
|---|---|---|---|
| `add_work` | 266 | `vault.process` | 日報へ追記。`96-Global` の登録簿と互換が必要 |
| `manage_workplaces` | 88 | なし（登録簿の JSON は別経路） | — |
| `create_subscription` | 171 | `createFolder`, `vault.create` | 登録簿の互換が必要 |
| `sync_subscriptions` | 293 | `vault.process` | **自動 Writer（Mobile の 1 台に限定）。移行は最後** |

### その他
| 旧コマンド | 備考 |
|---|---|
| `system_doctor_safe_fix` | Doctor の自動修正。`processFrontMatter` を使う。Doctor は read-only を維持するため、別の段階・別のプラグインで、都度承認つきにする |
| `open_monthly_note` | ノートを開くだけ（書き込みなし）。Periodic Notes との関係を確認してから |
| Startup（`create_periodic_note` / `generate-recurring-tasks` / `startup-*`） | **Core 互換のまま**。Desktop と Mobile で内容が違う既知の食い違いを、先に User と整理する |

## 自動 Writer の方針（User 決定 2026-12-01）
- **Recurring の生成**（`create_recurring_task` / `generate_recurring_tasks`）は **Task 系（`tasks` プラグイン）に統合**する。
- **Subscription**（`create_subscription` / `sync_subscriptions`）は **Finance 系（Work & Finance プラグイン）に統合**する。
- 統合は決まったが、**移行の順序は最後**のまま。次の条件を満たしてから着手する。
  - 単一 Writer の契約を保つ（Subscription は Mobile 1 台のみが書く。Recurring は二重生成しない）。旧経路と新経路が同時に動かないことを、切り替えの手順として定義する。
  - Startup（Desktop と Mobile の食い違い）を、先に User と整理する。
  - 自動実行を担う Startup の登録は、端末ごとの設定なので、プラグインのインストールだけでは切り替わらない。切り替えと戻しの手順を、端末ごとに文書化する。

## 次の候補の推奨
1. Entities & Ideas の続き: `create_workspace` 系（`create_workspace` / `create_workspace_project` / `create_workspace_note` / `create_project_note`）。
2. Recurring の生成（上の条件を満たしてから）。
