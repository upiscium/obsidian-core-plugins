# コマンド対応表（ObsidianCore → プラグイン）

ObsidianCore `18ca849` の `98-System/00-command`（Templater の入口 30 本）を、スクリプト・書き込み内容・移行先で整理したもの。
ObsidianCore #243 の「コマンドごとの対応表」のたたき台。**公開 Core だけを読んで作った**もので、私有 Vault・QuickAdd・Startup の登録状況は含まない。

- 書き込み API は、スクリプト内の grep で機械的に拾った（`processFrontMatter` / `vault.create` / `vault.modify` / `vault.process` / `vault.trash` / `vault.rename`）。書き込む項目の列は、読んで確認した分だけ記載している。
- 旧経路は、移行が済んで実機で受入されるまで残す。新コマンドは別のコマンド ID で、自動実行はしない（二重発火なし）。

## 移行済み
| 旧コマンド | 新プラグイン / コマンド | 書き込む項目 | 状態 |
|---|---|---|---|
| `validate_vault`、`validate_task_dependencies`（Doctor の診断） | `doctor` / Run Doctor (read-only) | なし（読み取り専用） | 実機確認済み（旧検証との比較テストあり）。Core の埋め込みが使う `views` / `ledger` プラグインの未導入・無効の警告も追加（実機確認待ち） |
| `reschedule_task` | `tasks` / Reschedule Task (start / due) | `start`, `due` | 実機確認済み（旧実装との比較テストあり） |
| `add_task_dependency` / `add_child_task_dependency` / `remove_task_dependency` | `tasks` / Add parent Task、Add child Task、Remove Task dependency | `depends_on`（開いている Task、または選んだ Task） | 実機確認済み（旧実装との比較テストあり） |
| `create_task` / `backlog_task` / `task_create_flow`（QuickAdd の `add-task` / `add-backlog`） | `tasks` / Create Task、Create Backlog item（1 画面のフォーム） | `02-Task/YYYY/MM/` に新規 Task 1 件、Daily Note（なければ作る。通常 Task のみリンクを追加）、新しい Task の `depends_on` | 実装済み・旧 QuickAdd フローとの比較テストあり。**実機確認待ち** |
| `select_task_context` | `tasks` / Set Task Workspace / Project | `workspace`, `project`（開いている Task） | 実機確認済み（旧実装との比較テストあり） |
| `create_idea` | `entities` / Create Idea | `05-Idea/` に新規ノート 1 件（既存ノートは変更しない） | 実機確認済み（旧実装との比較テストあり） |
| `adopt_idea` / `cancel_idea_adoption` / `archive_idea` | `entities` / Adopt Idea into a Project、Cancel Idea adoption、Archive Idea | `status`, `adopted_project`, `adopted_at`（開いている Idea） | 実機確認済み（旧実装との比較テストあり。候補探索で frontmatter のないノートを無視する点だけ意図した違い） |
| `select_idea_context` | `entities` / Set Idea Workspace / Project | `workspace`, `project`（開いている Idea。採用履歴のある Idea は拒否） | 実機確認済み（旧実装との比較テストあり） |
| `create_workspace` / `create_workspace_project` / `create_workspace_note` / `create_project_note` | `entities` / Create Workspace、Create Project in this Workspace、Create Workspace Note、Create Project Note | 新規ノート 1 件と、その frontmatter の初期化（既存ノートは変更しない） | 実機確認済み（旧実装との比較テストあり） |
| `discard_proposal` / `keep_proposal_as_idea` / `promote_to_knowledge` | `review` / Discard proposal、Keep proposal as Idea、Promote note to Knowledge | 提案ノートの削除（ゴミ箱）、ノートの移動と内容の書き換え（失敗時は元に戻す）、昇格後の frontmatter の整理 | 実機確認済み（旧実装との比較テストあり。成功・失敗・ロールバックを含む） |
| `delete_task` | `tasks` / Delete Task (move to trash) | 開いている Task 1 件をローカルの `.trash` へ（#241 の仕様） | 実機確認済み（旧実装との比較テストあり） |
| `delete_entity` | `entities` / Delete Project / Workspace (move folder to trash) | Entry のフォルダ全体をローカルの `.trash` へ | 実機確認済み（旧実装との比較テストあり） |
| `add_expense` / `add_income`（QuickAdd の Macro + Capture） | `ledger` / Add Expense、Add Income（1 画面のフォーム） | Monthly Note の「# 今月の支出」「# 今月の収入」の末尾に 1 行（`vault.process`） | 実装済み・QuickAdd の format と旧スクリプトとの比較テストあり。実機確認済み |
| `add_work` / `manage_workplaces` | `ledger` / Add Work（1 画面のフォーム）、Manage Workplaces | Monthly Note の勤務の行（`vault.process` で追記）、勤務先の登録簿 | 実装済み・旧実装との比較テストあり。実機確認済み |
| `system_doctor_safe_fix` | `doctor-fix` / Run safe fixes now、Undo last Doctor fix、起動時の自動修正 | 一意に決められる `workspace` / `project` の 1 項目ずつ（記録と取り消し付き） | 実装済み・旧実装の計画との比較テストあり。実機確認済み |
| （新機能） | `review` / Keep proposal as Workspace Note、Keep proposal as Project Note | 提案ノートを Workspace / Project のフォルダへ移動して `workspace-note` / `project-note` に変換（失敗時は元に戻す） | 実装済み。実機確認済み（旧 Core にはない機能） |
| `rename_entity` | `entities` / Rename Project / Workspace | Entry のファイル名とフォルダ名、`title` / `aliases`、名前を参照している全ノートの `project` / `workspace`（途中で失敗したら全て元に戻す） | 実機確認済み（旧実装との比較テストあり。失敗とロールバックを含む） |

## 未移行
行数は `01-script` の該当ファイル。

### Task 系（`tasks` プラグインの候補）
| 旧コマンド | 行 | 書き込み | 書き込む項目 | 移行の見立て |
|---|---|---|---|---|
| `create_recurring_task` | 191 | `createFolder`, `vault.create` | 新規ノート | Recurring の自動生成と競合しないよう、単一 Writer の確認が必要 |
| `generate_recurring_tasks` | 92 | `createFolder`, `vault.create` | 新規ノート | **自動 Writer（Startup から呼ばれる）。移行は最後**。プラグイン化の対象外とする案もある |

### Idea / Entity 系（`entities` プラグインの候補）
| 旧コマンド | 行 | 書き込み | 書き込む項目 | 移行の見立て |
|---|---|---|---|---|

### Work / Finance 系（後回し）
| 旧コマンド | 行 | 書き込み | 移行の見立て |
|---|---|---|---|
| `create_subscription` | 171 | `createFolder`, `vault.create` | 登録簿の互換が必要 |
| `sync_subscriptions` | 293 | `vault.process` | **自動 Writer（Mobile の 1 台に限定）。移行は最後** |

### その他
| 旧コマンド | 備考 |
|---|---|
| `open_monthly_note` | ノートを開くだけ（書き込みなし）。Periodic Notes との関係を確認してから |
| Startup（`create_periodic_note` / `generate-recurring-tasks` / `startup-*`） | **Core 互換のまま**。Desktop と Mobile で内容が違う既知の食い違いを、先に User と整理する |

## 自動 Writer の方針（User 決定 2026-12-06。2026-12-01 の方針を変更）
- **Recurring の生成**（`create_recurring_task` / `generate_recurring_tasks`）と **Subscription の自動処理**（`sync_subscriptions`）は、クライアントのプラグインではなく、**ObsidianAutomation（サーバー側）へ移す**。
  - 理由: 自動 Writer は 1 台だけで動かすべき処理で、複数端末のクライアントでは、重複して実行される問題が構造的に残る。
- Core 側（Startup、`generate_recurring_tasks`、`sync_subscriptions`、`create_recurring_task`、`create_subscription` の入力側）は、Automation 側が動いて確認が取れるまで**そのまま残す**。退役はその後で、端末ごとの Startup の登録の外し方と戻し方を、文書にしてから行う。
- ObsidianAutomation に設計 Issue を起票した: https://github.com/upiscium/ObsidianAutomation/issues/654
- ユーザーが手で行う「定義の作成」（`create_recurring_task`、`create_subscription`）は、Automation の対象外。プラグイン側に移すかは、Automation の設計が固まってから決める。

## 次の候補
0. **一覧（Dataview の表）のプラグイン化**（`views`）: Idea、Knowledge（一覧・最近）、AI 提案は実装済み（旧 Dataview 版と全てのセルが一致。実機確認待ち）。Project / Workspace / Note / 優先 Project / 更新された Workspace の表も実装済み（旧 Dataview 版と全てのセルが一致。実機確認待ち）。Task の表（`task_table` の全モード、`task_attention`）も参照専用で実装済み（旧 Dataview 版と全てのセルが一致。実機確認済み）。操作列（完了・削除・Inboxへ・整理）も実装済み（旧版のボタンと、要素・書き込み・通知・行の消え方を比較テスト済み。実機確認待ち）。GitHub 状況（`core-github-status`）とサブスクの表（`core-subscriptions`）も実装済み（旧版と要素・セルが一致。実機確認待ち）。Task ノートの依存関係の表（`task_dependencies` → `core-task-dependencies`）も実装済み（旧版と見出し・行・順序が一致。実機確認待ち）。依存の追加・削除のボタンは、移行済みのコマンドが対応する。既存の Task ノートの本文の `dvjs` ブロックは、`tasks` の「Migrate Task dependency blocks」（プレビュー・確認・取り消しつき）で `core-task-dependencies` に移す（Core のテンプレートは ObsidianCore #259）。残り: `recurring_tasks`（編集 UI。Automation の方針が固まるまで Core に残す）
1. **Work / Finance 系の続き**: 入力（`ledger`: Add Work / Add Expense / Add Income）、設定の Vault への移動（`96-Global/02-ledger/settings.json`）、月次サマリー（`ledger-summary`）は実装済み（実機確認済み）。日別の出費（`ledger-daily`、`ledger-per-day`）と Dashboard のカード（`ledger-dashboard`）も実装済み（旧 Dataview 版と要素の木が完全に一致。実機確認済み）。Doctor への家計簿・勤務の行の検査も実装済み（読み取り専用。実機確認済み）。カテゴリ別の詳細（`ledger-categories`、`ledger-income-categories`）と、Doctor Fix の家計簿の行の自動修正も実装済み（実機確認済み）。Work の表示（`ledger-work-daily`、`ledger-work-monthly`、`ledger-work-summary`）も実装済み（旧 Dataview 版と要素の木が完全に一致。実機確認待ち）。残り: Core の埋め込みの置き換え（実機で見比べて問題がないことは確認済み。Core のノートの書き換えを伴うので、別の承認が必要）。
