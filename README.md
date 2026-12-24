# obsidian-core-plugins

ObsidianCore Plugin Series のソース置き場（設計: upiscium/ObsidianCore #242 / #243）。
独立したプラグインを `plugins/` に置き、共通コードは `packages/shared` からビルド時に取り込みます（実行時の依存はありません）。

| プラグイン | ID | 内容 |
|---|---|---|
| `plugins/hello` | `upiscium-core-hello` | 導入経路の確認用（コマンドを 1 つ登録するだけ） |
| `plugins/tasks` | `upiscium-core-tasks` | Task コマンド（作成、日程の変更、依存関係の追加・削除、Workspace / Project の設定、削除） |
| `plugins/entities` | `upiscium-core-entities` | Workspace / Project / Idea コマンド（Create Idea、Idea の採用・採用取消・Archive・文脈の設定、Workspace / Project / Note の作成） |
| `plugins/review` | `upiscium-core-review` | AI 提案のレビュー操作（破棄、Idea / Workspace Note / Project Note として保持、Knowledge への昇格） |
| `plugins/ledger` | `upiscium-core-ledger` | 勤務時間・支出・収入の入力（1 画面のフォーム）、勤務先と家計簿の設定、月次サマリー |
| `plugins/views` | `upiscium-core-views` | 一覧・表の表示（Idea、Knowledge、AI 提案。Dataview 不要） |
| `plugins/doctor-fix` | `upiscium-core-doctor-fix` | Doctor が検出した関連項目と家計簿の行の「安全な修正」（起動時に自動、元に戻せる） |
| `plugins/sync` | `vaultsync`（旧 ObsidianCore-Sync。ID は変更しない） | WebDAV / Nextcloud Bridge による Vault の同期（Markdown の 3-way マージ、競合の解決、復元履歴）。**ほかのプラグインとは独立**（自前の依存・テスト・ビルド）。ライセンスは AGPL-3.0-or-later（`plugins/sync/LICENSE`） |
| `plugins/doctor` | `upiscium-core-doctor` | Vault の読み取り専用の診断（Workspace / Project / Note / Task / Idea / Knowledge の構造と参照、Task の依存関係） |

## BRAT で開発ビルドを入れる・更新する
BRAT は、同じタグを作り直しても更新を検出しません（実機で確認済み）。そのため、**プラグインごと・コミットごとのタグ**で入れ直す運用にしています。

1. BRAT をインストールして有効化する。
2. BRAT の設定で **Add Beta plugin with frozen version** を選び、リポジトリに `upiscium/obsidian-core-plugins`、版に `<プラグイン名>-<版>-dev.<CI の実行番号>.g<コミットSHAの先頭7桁>`（例: `doctor-0.0.1-dev.52.g1a2b3c4`）を指定する。
3. コミュニティプラグインで有効化する。
4. 更新するときは、新しいタグを指定して、もう一度追加する。

最新のタグは、GitHub Actions の実行の Summary（`BRAT: ... tag ...`）か、Releases 一覧で確認できます。

タグに版を入れているのは、BRAT がタグ名から版を読み取って manifest の版を書き換えるため（`semver.coerce`）。2026-12-18 までのタグ（`<プラグイン名>-<SHA7桁>`）では、SHA の中の数字が版として表示されていた（例: `sync-16765df` → `16765.0.0`）。表示だけの問題で、新しいタグで入れ直せば直る。版を指定した追加（frozen version）では、BRAT は版の大小を比べずに上書きするので、大きな版数から戻すときも問題ない。
安定版は `<プラグイン名>-v<版>`（例: `doctor-v0.1.0`）のタグを push すると作られます。

BRAT の制約: 記録はリポジトリ単位で 1 つの frozen 版だけです。同じリポジトリから 2 つ目のプラグインを追加すると、BRAT の一覧の記録が上書きされます。導入済みのファイルは残ります（導入先のフォルダは `manifest.json` の `id` で決まります）。

## Sync（ObsidianCore-Sync の統合）
旧リポジトリ `upiscium/ObsidianCore-Sync` を、コミット履歴ごと `plugins/sync` に取り込んだ（`git subtree`。旧リポジトリのタグは引き継がない）。

- **プラグイン ID `vaultsync`、`data.json`、`private/`、リモートの `.vaultsync/history/`、Nextcloud Bridge の ID は、変更しない。** 旧版から BRAT の版へ入れ替えても、設定・状態・履歴はそのまま使える。
- ほかのプラグインとは別扱い: `packages/shared` を使わず、自前の `package.json`・テスト（vitest）・ビルド（第三者ライセンス通知の同梱）を持つ。ルートの `npm run build` / `npm test` には含めず、CI の `sync` ジョブ（Node 22 / 24）で、型検査・テスト・ビルドを行う。手元では `npm ci --prefix plugins/sync` のあと、`node esbuild.config.mjs sync` で `dist/sync` に出力する。
- 配布: BRAT のタグは `sync-0.3.1-dev.<CI の実行番号>.g<コミットSHAの先頭7桁>`（他のプラグインと同じ形）。AGPL の対応ソースは、このリポジトリの同じコミット。旧リポジトリの正式リリース手順（`plugins/sync/scripts/prepare-release.mjs` など）は、まだ新しい場所に合わせていない。
- 統合後の改良: ① 所要時間の計測（コマンド「同期の所要時間を表示」。実装済み）、② 履歴整理の軽量化（履歴メタデータのキャッシュ、整理は 1 時間に 1 回、コマンド「復元履歴を今すぐ整理」）と WebDAV の一覧の並列化（実装済み）、③ スマホでの進捗表示（「同期の状況」画面と、手動同期中の進捗の通知。実装済み）。

## Doctor（読み取り専用）
- コマンド「Run Doctor (read-only)」で診断し、結果を一覧表示する（ノートへのリンク付き、先頭 300 件）。「Copy JSON」で全件を取得できる。
- Core の埋め込みが使うプラグイン（`upiscium-core-views`、`upiscium-core-ledger`）が、入っていない・無効のときは警告する（`core-*` / `ledger-*` のコードブロックが表にならず、コードのまま見えるため）。BRAT での入れ方と有効化の場所を、メッセージに示す。Obsidian がプラグインの一覧を渡さないときは、何も報告しない。
- ノートは一切書き換えない。書き込み・ネットワーク・Node 専用 API を使っていないことを、`test/read-only.test.mjs` が検査する。
- 既存の `validate_vault.js` と `validate_task_dependencies.js`（ObsidianCore `18ca849`）と同じメッセージ・同じ判定にしてある。`test/parity.test.mjs` が、同じ入力に対する両者の結果を、順序を問わない集合（重複も数える）として比較する。
- 家計簿・勤務の行の検査（Monthly Note の `01-MonthlyNote/**/YYYY-MM.md`）: 集計に正しく入らない行を、行番号つきで報告する。日付がない・実在しない・ノートの月と違う、金額が正の数でない（集計に入らない）、支出と収入が同じ行にある、カテゴリがない・設定に登録されていない（`96-Global/02-ledger/settings.json` がある場合のみ）、決済手段が設定にない、`subscription_key` の重複（二重計上）、勤務時間（`work_min`）が正の整数でない、勤務先がない。コードブロックの中は見ない。読み取り専用。
- 対象外: 自動修正（書き込みを伴うため、別の段階で、都度承認つきにする）。家計簿の行の自動修正は、まだ行わない。
- 依存関係のリンク解決は Obsidian の `getFirstLinkpathDest` を使う。テストでは、同じ規則の簡易な解決で旧検証と比較している。
- 日付の判定は moment を使わず自前で実装している。ISO の週番号表記や通算日表記（`2026-W48-1`、`2026-335`）は対象外で、旧検証との差になり得る。

## 仕組み
- push のたびに GitHub Actions がビルドとテストを行い、成功したらプラグインごとに `<プラグイン名>-<SHA7桁>` の pre-release を作る（プラグインごとに直近30件のみ保持）。
- 開発ビルドの `manifest.json` の版は `<基準の版>-dev.<実行番号>` に書き換える。
- Pull Request ではビルドとテストだけを行い、リリースは作らない。

## 開発
```
npm ci
npm run build   # dist/<plugin>/ に main.js と manifest.json を出力
npm test
```

## Tasks（Reschedule Task）
- コマンド「Reschedule Task (start / due)」。開いている Task の `start` / `due` を、1 つのフォームで変更する。選択中の値で何に変わるか（例: `2026-08-30 → 2026-08-12`）を、フォームにプレビューで表示し、不正な日付や Start が Due より後の場合は、理由を表示して「変更する」を押せなくする（Due: 変更しない・明日・3日後・1週間後・自由入力、Start: 変更しない・設定解除・今日・明日・1週間後・自由入力）。
- 書き込みは `processFrontMatter` を 1 回だけ使い、`start` と `due` の 2 項目だけを変える。キャンセル・変更なし・不正な日付では書き込まない。
- フォームを開いている間に、対象の Task が変わった（別のノートに移った、`start` / `due` / `type` が変わった）場合は、書かずに中止する。
- 日付計算は、ObsidianCore の旧 `task_reschedule_utils.js` と同じ。`test/reschedule-parity.test.mjs` が、1 万通り以上の入力で、結果と例外メッセージの一致を確認する。
- 旧コマンド（Task ノートのボタン `task-reschedule`）は残している。新コマンドはユーザーが明示的に実行したときだけ動き、自動実行はしない。戻すときは、このプラグインを無効にする。

## Tasks（依存関係）
- コマンド: 「Add parent Task (depends on)」「Add child Task (blocked by this)」「Remove Task dependency」。旧 `add_task_dependency` / `add_child_task_dependency` / `remove_task_dependency` と同じ候補（同じ並び・同じ表示）と、同じ結果。
- 書き込みは `processFrontMatter` で `depends_on` だけ。候補は、自分自身・完了済み・すでに依存している Task・循環になる Task を除く。
- 実行直前に、選んだ Task が今も候補として有効か（循環・状態・依存の重複）を再確認する。選んでいる間に `depends_on` が変わった場合や、別のノートに移った場合は、書かずに中止する。削除では、すでに消えている項目を「削除した」と報告しない。
- `test/dependency-parity.test.mjs` が、旧スクリプトと同じ Vault・同じ選択で、候補の表示・Notice・結果の一致を、全ノート × 全選択肢で確認する。
- 旧コマンドのボタンは残している。新コマンドは、ユーザーが明示的に実行したときだけ動く。

## Tasks（Workspace / Project の設定）
- コマンド: 「Set Task Workspace / Project」。旧 `select_task_context` と同じ選択肢（同じ並び・同じ表示）と、同じ結果・同じ Notice。
- 書き込みは `processFrontMatter` で `workspace` と `project` の 2 項目だけ。Workspace は active / inactive、Project は planning / running / stopped / stable を選べる（旧と同じ規則）。
- 実行直前に、選んだ Workspace / Project が今も有効かを再確認する。選んでいる間に Task の `workspace` / `project` が変わった場合や、別のノートに移った場合は、書かずに中止する。
- `test/context-parity.test.mjs` が、旧スクリプトと同じ Vault・同じ選択手順で、質問・Notice・結果の一致を、全ノート × 17 通りの選択手順で確認する。

## Entities（Create Idea）
- コマンド: 「Create Idea」。旧 `create_idea`（#235 の文脈付き作成を含む版）と同じ質問・同じ Notice・同じノートを作る。
  - Workspace Entry から実行: その Workspace を自動設定し、関連 Project だけ任意で選ぶ。
  - Project Entry から実行: Workspace と関連 Project（`project`）を自動設定する。`adopted_project` / `adopted_at` は空のまま。
  - Dashboard・Idea HUB・その他のノートから実行: Workspace を必ず選び、Project は任意。
  - archived / stopped の Entry、所属 Workspace を一意に決められない Project は、別の文脈にすり替えず拒否する。
- 書き込みは `05-Idea/` への新規ノート 1 件だけ。既存のノートは変更しない。キャンセルでは何も作らない。
- 旧実装にはなかったガード: タイトルを入力している間に Workspace / Project が使えない状態になった場合は、作成しない。テンプレートがない場合・作成に失敗した場合は、詳細を出さずに Notice で知らせる。ノートを開けなくても、作成済みなら成功として扱う。
- `test/create-idea-parity.test.mjs` が、旧スクリプトと同じ Vault・同じ答え・同じ選択で、質問・Notice・作成されるノートの一致を、1,000 通り以上のシナリオで確認する。

## Entities（Idea の採用・採用取消・Archive）
- コマンド: 「Adopt Idea into a Project」「Cancel Idea adoption」「Archive Idea」。旧 `adopt_idea` / `cancel_idea_adoption` / `archive_idea`（#233、`transition_idea.js`）を 1 行ずつ移植したもの。判定・拒否メッセージ・書き込みの条件は同じ。
- 書き込みは `processFrontMatter` で、開いている Idea の `status` / `adopted_project` / `adopted_at` だけ。採用では 3 項目を一括で書き、取消では採用先と採用日を両方消す。`project`（関連先）・本文・ユーザーの項目・AI の出所は保持する。同じ Project への再採用は何も変えない（採用日も変えない）。旧 v1 の採用先なしの記録は、推測も補完もしない。
- 実行直前に、Idea と関連する Workspace / Project のディスク上の YAML を読み直し、選択中に変わっていたら書かずに中止する（旧実装と同じ楽観的な排他。複数端末にまたがる排他ではない）。
- `test/transition-parity.test.mjs` が、旧スクリプトと同じ Vault で、操作 × Idea の状態（18 種）× Project の構成（5 種）× Workspace の状態（4 種）× 選択中の変更（10 種）× 選択・確認・日付（6 種）の 2 万通り以上を実行し、結果・Notice・質問・書き込まれたバイト列・書き込み回数の一致を確認する。
- 旧実装との意図した違い: (1) Notice の文言から「Templater」を外した。(2) Templater / Obsidian の API が無い場合の拒否（プラグインでは常にある）は移していない。(3) **採用先の候補を探すとき、`10-Project/` 配下の frontmatter のないノート（または frontmatter が読めないノート）は、Project ではないので無視する**（旧実装は、そのようなノートが 1 つでもあると、採用全体を「参照ノートのfrontmatterを確認してください」で拒否していた）。Idea 本体・Workspace・関連する Project の frontmatter が読めない場合は、これまでどおり拒否する。

## Entities（Idea の Workspace / Project の設定）
- コマンド: 「Set Idea Workspace / Project」。旧 `select_idea_context`（#235）と同じ質問・同じ Notice・同じ結果。
- 書き込みは `processFrontMatter` で `workspace` と `project` の 2 項目だけ。採用中・採用履歴のある Idea（`status: adopted`、または `adopted_project` / `adopted_at` が入っているもの）は変更を拒否する（先に採用取消または履歴の修復が必要）。
- 実行直前に、選んだ Workspace / Project が今も有効かを再確認する。選んでいる間に Idea が採用された・`workspace` / `project` が変わった・別のノートに移った場合は、書かずに中止する。
- `test/idea-context-parity.test.mjs` が、旧スクリプトと同じ Vault・同じ選択手順で、質問・Notice・結果の一致を確認する。

## Entities（Workspace / Project / Note の作成）
- コマンド: 「Create Workspace」「Create Project in this Workspace」「Create Workspace Note」「Create Project Note」。旧 `create_workspace` / `create_workspace_project` / `create_workspace_note` / `create_project_note` と、同じ質問・同じ Notice・同じ結果（作られるノートと frontmatter）。
- 書き込みは、新規ノート 1 件と、そのノート自身の frontmatter の初期化（`type` / `uid` / `title` / 親へのリンクなど）だけ。既存のノートは変更しない。同名のノートがあれば拒否する。
- Templater の `find_tfile` / `create_new` の代わりに、テンプレート（`98-System/03-template/` 配下。4 つとも Templater の構文を含まない）を読み込んで作成する。テンプレートがなければ、旧実装と同じメッセージで拒否する。
- 旧実装にはなかった点: ノートは作ったが frontmatter の初期化に失敗した場合は、詳細を出さずにその旨を Notice で知らせる。
- `test/create-entity-parity.test.mjs` が、旧 4 スクリプトと同じ Vault・同じ名前の入力（14 種）・テンプレートの有無・フォルダの有無・作成失敗で、プロンプト・Notice・作成物・最終的な frontmatter の一致を確認する。

## Review（提案の破棄 / Idea として保持 / Knowledge への昇格）
- コマンド: 「Discard proposal」「Keep proposal as Idea」「Promote note to Knowledge」。旧 `discard_proposal` / `keep_proposal_as_idea` / `promote_to_knowledge` と、同じ質問・同じ Notice・同じ結果（成功、失敗、ロールバックを含む）。AI の実行や権限は持たない（Human 操作のみ）。
- 書き込み: 破棄はゴミ箱へ移動（ユーザーの削除設定に従う）。「Idea として保持」と「昇格」は、ノートを移動して内容を書き換える。途中で失敗した場合は、元のパスと内容に戻す（ロールバック。戻せなかった場合は、その旨を Notice で知らせる）。提案の出所（SHA）の検証は、旧実装と同じ部品（`packages/shared`）を使う。
- 旧実装にはなかったガード: 確認・選択している間に、ノートが編集された・別の名前に変えられた・消された、移動先が作られた、同じ提案の Idea が作られた、Workspace / Project が使えなくなった場合は、何も移動せず、何も上書きせずに中止する。「Idea として保持」で、タイトルがファイル名にできない（記号だけなど）場合は、例外で落ちずに Notice で知らせる。
- `test/utils-parity.test.mjs`（共有部品の一致）と `test/flows-parity.test.mjs`（3 コマンドの成功・失敗・ロールバックを含む 数千通りのシナリオの一致）、`test/flows-guards.test.mjs`（上のガード）がある。

## Tasks（Task の削除）
- コマンド: 「Delete Task (move to trash)」。旧 `delete_task`（#241）と同じ確認（`DELETE` の入力）・同じ中止の条件・同じ Notice。開いている Task 1 件だけを、ローカルの `.trash`（システムのゴミ箱でも完全削除でもない）へ移す。他のノート・参照・Recurring の定義には触れない。
- コマンド: 「Migrate Task dependency blocks (preview and confirm)」「Undo last Task dependency block migration」。既存の Task ノートの「Dependency」の節の、`dvjs` ブロック（`await dv.view("98-System/04-view/task_dependencies");`）だけを、`core-task-dependencies` ブロックに書き換える（`views` プラグインが必要）。対象は、`02-Task` の `type: task` のノートで、そのブロックがちょうど 1 つあるものだけ。先に件数と一覧を見せて確認を取り、書き込む直前にもう一度確かめる（確認のあとに編集されたノートはそのまま）。元のブロックの文字列を記録するので、取り消しコマンドで元どおりに戻せる（直近 5 回分）。書き込みは、ノート本文の `vault.process` と、取り消し用の記録（このプラグインの `data.json`）だけ。
- 確認している間に、Task が編集された・別のノートに移った・消された・種類が変わった場合は、中止する（旧実装と同じ）。
- `test/delete-task-parity.test.mjs` が、旧スクリプトと同じ Vault・同じ答え・同じ途中の変更で、結果・Notice・ゴミ箱に移されたノートの一致を 2 千通り以上で確認する。

## Entities（Project / Workspace の削除）
- コマンド: 「Delete Project / Workspace (move folder to trash)」。旧 `delete_entity` と同じ検査・同じ確認（`DELETE <名前>`）・同じ Notice。正規の Entry フォルダと、その中の全てのファイルをまとめて、ローカルの `.trash` へ移す。フォルダの外のノート・リンクは削除も書き換えもしない。確認の画面には、移されるファイルとサブフォルダの数を表示する。
- 確認している間に、フォルダの中身が増えた・減った・変わった場合や、別のノートに移った場合は、中止する（旧実装と同じ。再帰的に比較）。
- `test/delete-entity-parity.test.mjs` が、旧スクリプトと同じフォルダ構造・同じ答え・同じ途中の変更で、結果・Notice・ゴミ箱に移されたフォルダの一致を確認する。

## Entities（Project / Workspace の名前の変更）
- コマンド: 「Rename Project / Workspace」。旧 `rename_entity`（#170）と同じ計画（正規のパスか、`uid` があるか、名前が衝突しないか、大文字小文字だけの変更でないか）・同じ Notice・同じ結果。
- やること: Entry のファイル名とフォルダ名を変え、`title` を新しい名前にし、古い名前を `aliases` に加え、**名前を参照している全ノートの `project` / `workspace`（frontmatter の関連項目）を新しいリンクに書き換える**。`uid`・ステータスなどの他の項目と、フォルダ内のノートの名前は変えない。
- **途中で失敗した場合は、全て元に戻す**（ファイル名、フォルダ名、`title` / `aliases`、書き換えた各ノートの関連項目）。戻せなかった項目は、Notice に出す（旧実装と同じ）。
- 制限（旧実装と同じ）: ノートの**本文中**のリンク（`[[Entry]]` など）は書き換えない。frontmatter の関連項目だけが対象。
- 旧実装にはなかったガード: 確認の画面で、書き換える参照元のパス（先頭 10 件）を表示する。確認している間に、参照元が増えた・減った・値が変わった、フォルダの中身が変わった、別のノートに移った、移動先が作られた場合は、何も変更せずに中止する。
- `test/rename-entity-parity.test.mjs` が、旧スクリプトと同じ偽の Vault で、名前（12 種）・答え・失敗の注入（各ステップとロールバック自体の失敗まで）の組み合わせについて、結果・Notice・質問・最終的なノートとフォルダの一致を確認する。中止のガードのテストも含む。

## Review（提案を Workspace Note / Project Note にする）
- コマンド: 「Keep proposal as Workspace Note」「Keep proposal as Project Note」。**新機能**（旧 Core にはない）。`04-AI/Proposals/` の提案ノートを、選んだ Workspace（Project Note では、続けて Project）のフォルダへ移動し、`workspace-note` / `project-note` に変換する。
- 作られるノート: `type`、関連先のリンク（Project Note は `project` と `workspace`）、`lifecycle: active`、`aliases` / `tags`、出所（`origin: ai-proposal`、`ai_proposal_source_sha256`、`ai_proposal_generation_sha256`）、管理用の埋め込み（`[[workspace-note-meta]]` / `[[project-note-meta]]`）、提案の本文。提案用の埋め込みと出所のコメントは取り除く。ノートの `category` は空（提案の `category` は Knowledge 用なので引き継がない）。
- 安全性は「Idea として保持」と同じ: 実行前に全体を検証する。同じ提案から作られたノート（Idea を含む）が既にあれば拒否する。確認・選択している間に、提案が編集された・移動された、同じ提案のノートが作られた、Workspace / Project が使えなくなった場合は、何も移動せずに中止する。途中で失敗した場合は、元のパスと内容に戻す。同名のファイルは上書きせず、番号を付ける。
- 保存先は、Workspace / Project の Entry が正規の場所（`03-Workspace/<名前>/<名前>.md`、`10-Project/<名前>/<名前>.md`）にあるときだけ。
- `test/note-flow.test.mjs` が、作られるノートの中身、Doctor がそのノートを問題なしと判定すること、拒否・キャンセル・途中の変更・失敗とロールバックを確認する。

## Doctor Fix（安全な自動修正）
- 別のプラグイン（Doctor 本体は読み取り専用のまま）。旧 `system_doctor_safe_fix` と同じ「安全な修正」を、起動時に自動で（または手動で）適用する。
- 直す対象は、Doctor が指摘した関連項目（`workspace` / `project`）のうち、**参照先を一意に決められるものだけ**: (1) 一意に解決できる参照を、正規のリンクに直す、(2) 親フォルダに Workspace / Project の Entry が 1 件だけなら、空の関連項目を補う、(3) 参照している Project の所属 Workspace が一意なら、空の `workspace` を補う。曖昧なもの・解決できないものは、直さない。
- 書き込みは `processFrontMatter` で、修正の対象の 1 項目だけ。適用の直前に、現在の値が計画時の値と同じかを確認し、変わっていれば何も書かない（競合は skip）。
- 起動時の自動修正: 設定「起動時に安全な修正を自動で適用する」（**初期値はオン**）。Vault の索引が終わるのを待ってから、1 回だけ実行する。候補が 200 件を超える場合は、自動では適用せず、手動の確認を促す。何かを直したときだけ Notice で知らせる。
- 元に戻す: 直した内容（直す前の値、項目が無かったかどうか）を、プラグインの設定領域に記録する（Vault には書かない。直近 20 回分）。コマンド「Undo last Doctor fix」で、直近の 1 回分を元に戻す。その後で値が変わっていた項目は、触らない。
- 手動: コマンド「Run safe fixes now (preview and confirm)」。before / after を一覧し、確認してから適用する（旧実装と同じ流れ）。
- 複数端末: 同じ修正を複数の端末が同時に実行しても、結果は同じになる（2 台目は「すでに変わっている」として skip される）。
- テスト: `test/safe-fix-parity.test.mjs`（旧実装の計画との一致。ほか、曖昧なものを直さないこと）、`test/fix-flow.test.mjs`（自動・手動・元に戻す・競合・失敗・上限・記録の上限）、`test/write-scope.test.mjs`（書き込みが `processFrontMatter` だけであること）。

## Ledger（勤務時間の記録）
- コマンド: 「Add Work」「Add Expense」「Add Income」「Manage Workplaces」。旧 `add_work` / `manage_workplaces`（QuickAdd / Templater。5 回の質問）を、**1 つのフォーム**にした。
- フォーム: 勤務日（日付ピッカー。開いているノートが `YYYY-MM-DD` ならその日、なければ今日）、勤務時間（`H:MM`。+15分 / +30分 / +1時間 / +4時間のボタン付き）、勤務先（登録済みの一覧。★ がデフォルトで、最初から選ばれている。「＋ 新しい勤務先を登録」で、その場で登録）。入力に問題があれば理由を表示し、「記録する」を押せなくする。記録する行と記録先のノートを、押す前に表示する。
- 書き込みは旧実装と**同じ行**（`- [date:: YYYY-MM-DD] [workplace:: 名前] [work_min:: 分]`）を、Monthly Note（`01-MonthlyNote/<年>/<年-月>.md`）の「# 今月の勤務」の末尾（見出しがなければ末尾に見出しごと）へ `vault.process` で追記する。Monthly Note がなければ記録しない。新しい勤務先を登録したときだけ、`96-Global/01-workplace/workplaces.json` に書く。それ以外には書かない（`test/write-scope.test.mjs`）。
- 勤務先の登録簿は、旧 `workplace_registry.js` の移植。壊れた登録簿は上書きしない。
- 旧実装との違い: 書き込みに失敗したときは、例外で終わらず、Notice で知らせる。
- テスト: `test/work-parity.test.mjs` が、(1) 勤務時間・行の組み立て・追記位置、(2) 登録簿の読み書き（壊れた登録簿、フォルダの競合、同時に作られた場合を含む 800 通り以上）、(3) 全体の流れ（Monthly Note の形、登録簿の状態、日付、時間、勤務先の選び方の 1,500 通り以上）を、旧実装と同じ入力で比べる。

## Ledger（支出・収入の入力）
- コマンド: 「Add Expense」「Add Income」。旧 QuickAdd の `add-expense` / `add-income`（`add_expense.js` / `add_income.js` で 5 回の質問をしてから、QuickAdd の Capture が書き込む）を、**1 つのフォーム**にした。日付（日付ピッカー）、金額（数字のキーボード）、カテゴリ、決済手段（支出のみ）、メモ。カテゴリと決済手段は、**前回使ったものが最初から選ばれる**。記録する行と記録先を、押す前に表示する。
- 書き込む行は、QuickAdd の Capture の設定（`test/legacy/quickadd-capture-formats.json`）と**同じ**:
  - 支出: `- [date:: 日付] [cat:: カテゴリ] [pay:: 決済手段] [expense:: 金額] [memo:: メモ]`（「# 今月の支出」の見出しの下の末尾）
  - 収入: `- [date:: 日付] [cat:: カテゴリ] [income:: 金額] [memo:: メモ]`（「# 今月の収入」の見出しの下の末尾）
  - 記録先は `01-MonthlyNote/<年>/<年-月>.md`。Monthly Note がなければ、記録しない（QuickAdd の設定と同じ）。
- 検証は旧 `add_expense.js` / `add_income.js` と同じ（日付の形式と実在、金額は `,`・空白・`円`・`¥` を無視した正の数）。`test/entry-parity.test.mjs` が、旧スクリプトを同じ入力で動かして得た値を、QuickAdd の format に当てはめた行と、このプラグインの行を比べる（日付・金額・メモの組み合わせ 800 通り以上）。
- 違い: (1) メモの中の `[` `]` と改行は、行を壊す（Dataview の項目が崩れる）ので、全角の `［］` と空白に置き換える。(2) 見出しがノートにない場合は、旧 QuickAdd 設定（見つからなければ作らない）と違い、末尾に見出しごと足す（Add Work と同じ）。(3) カテゴリと決済手段の一覧は、設定画面で編集できる（初期値は旧スクリプトと同じ。ノートに書く行の形式は変わらない）。保存先は、このプラグイン自身のデータで、Vault には書かない。
- 挿入位置は、勤務時間の記録と同じ規則（見出しの下の、次の見出しまでの末尾。末尾の空行の前）。QuickAdd 自体は動かせないため、実際の挿入位置は、テスト用のノートで確認する。
- 勤務先の初期選択: デフォルト → 前回使った勤務先 → 一覧の先頭の順。どれを選んだかをフォームに表示する。

## モーダルとスマホのキーボード
- 全てのプラグインのモーダルは、画面のキーボードが開いても使えるようにしてある（`packages/shared/src/ui.ts` の `keyboardSafe`）: モーダルは、見えている領域（`visualViewport`）の 92% までに収め、その中でスクロールできる。入力中の欄は、キーボードが開いたあとで、画面の中央にスクロールされる。
- **スマホ（Android の公式アプリ）**: キーボードが画面に重なって表示され、表示領域の高さが変わらないことがあるため、Ledger の入力フォーム（支出・収入・勤務）は、**画面の上端に固定**し、入力欄にフォーカスがある間は、**画面の上 45% に収める**（キーボードは下の約 40〜45% を覆う）。収まらない分は、フォームの中でスクロールできる。キーボードで打つ欄（金額・メモ・勤務時間）を**上に**、選ぶ欄（カテゴリ・決済手段・勤務先）と日付を**下に**並べてある。
- Ledger の入力フォームでは、**記録される行のプレビューを、フォームの先頭に固定**している。メモ欄で「完了」（Enter）を押すと、そのまま記録する。

## Ledger（設定を Vault へ、月次サマリー）
- **設定は Vault の `96-Global/02-ledger/settings.json` に置く**（勤務先の登録簿と同じ流儀。同期される全ての端末で共通）。以前の版は、カテゴリと決済手段を、端末ごとのプラグインのデータに保存していたため、Desktop と Mobile で一覧が別になっていた。中身: 支出のカテゴリ、決済手段、収入のカテゴリ、月の予算、警告の余裕、初期残高。ファイルがなければ初期値（旧 Dataview のスクリプトに直接書かれていた値: 予算 82,800 円 = `30000 + 1600 * (5.5 * 2 * 3)`、余裕 5,000 円、初期残高 0 円、カテゴリと決済手段は旧スクリプトの一覧）。壊れたファイルや、知らない項目を含むファイルは、読まず、上書きもしない。プラグインの設定画面から編集して「保存」したときだけ、ファイルを作る・更新する。端末ごとのプラグインのデータに前の版の一覧が残っている場合は、ファイルがない間だけ、それが初期値になる。
- **月次サマリー**: コードブロック ```ledger-summary```（`month: 2026-12` で月を指定。なければ、そのノートの名前の月、それもなければ今月）と、コマンド「Open monthly summary」。今月の収入・出費・収支、前月繰越、月末残高、全期間残高、収入と出費のカテゴリ別内訳を、旧 Dataview の `budget_visualiser` と同じ CSS クラス（`household-*`）で表示する（Vault の既存のスタイルが、そのまま効く）。前後の月に移動でき、「Monthly Note を開く」ボタンもある。Dataview を使わず、Monthly Note の本文を直接読む（コードブロックの中の行は、旧版と同じく数えない）。読み込んだノートは、更新時刻でキャッシュする。
- 旧 Dataview 版との比較: `test/summary-parity.test.mjs` が、旧 `budget_visualiser.js`（偽の Dataview 上で実行）と、このプラグインの描画を、8 か月分・記録のある月とない月・数字の書き方の違い（`3,400円`、`¥ 1 500`、小数）で比べ、カード（収入・出費・収支・前月繰越・月末残高・全期間残高）とカテゴリ別内訳が一致することを確認する。
- **旧版からの意図した違い（1 点）**: 予算の警告。旧版は「予算 − 余裕」を超えたら「🚨 予算超過」とし、「予算」を超えたら「⚠️ 予算上限警告」とするつもりの順序が逆で、**「⚠️ 予算上限警告」が一度も表示されなかった**。このプラグインは、予算を超えたら「🚨 予算超過」、予算までの余裕以内に近づいたら「⚠️ 予算上限警告」と表示する。
- 旧 Core の埋め込み（`budget-visualiser` など）は、そのまま残してある。置き換えるかどうかは、実機で見比べてから、別に決める。

## Ledger（日別の出費・Dashboard）
- コードブロック: ````ledger-daily````（その日の出費の内訳。`date: YYYY-MM-DD`、なければノートの `target_date`、ノート名の日付、今日の順）、````ledger-per-day````（月の日別の出費の棒グラフ。`month: YYYY-MM`、なければ `target_month`、ノート名の月、今月）、````ledger-dashboard````（今月の収入・支出・収支・月末残高の 4 枚のカード。Dashboard 用）。月次サマリー（`ledger-summary`）も、同じ順序で月を決める。
- 旧 Dataview 版（`daily_budget.js`、`per_day_budget.js`、`dashboard_finance_summary.js`）と、**要素の木（クラス・文字・スタイル・title）が完全に一致**するように作ってある。`test/views-parity.test.mjs` が、旧スクリプトを偽の Dataview 上で動かして、日付・月ごとに木を丸ごと比べる（記録のある日・ない日、Monthly Note のない月、不正な金額、コードブロック内の行を含む）。
- Dashboard の初期残高は、旧版の `0` の直接書きではなく、設定（`96-Global/02-ledger/settings.json`）の値を使う。
- 旧 Core の埋め込み（`daily-budget`、`per-day-budget`、`finance-summary` など）は、そのまま残してある。

## Ledger（カテゴリ別の詳細）
- コードブロック: ````ledger-categories````（支出。カテゴリで絞り込める表と、明細）、````ledger-income-categories````（収入。カテゴリ別の件数・合計・割合と、明細）。`month: YYYY-MM` でその月の Monthly Note を読む。指定がなければ、ブロックのあるノート自体を読む（旧 Dataview 版と同じ）。
- 旧 Dataview 版との一致: 支出は、**要素の木が完全に一致**し、絞り込みの選択肢を全て切り替えたあとの木も一致する（`test/categories-parity.test.mjs`）。収入は、旧版が出力する段落・表・見出しの内容（数値・並び順）が一致する。Dataview が `0` を偽として扱うこと（金額 0 の行は表に出ない）と、日付から時刻を落とすことも、同じにしてある。

## Doctor Fix（家計簿の行の自動修正）
- Monthly Note の家計簿・勤務の行のうち、**意味が一意に決まる値だけ**を、集計が読める形に直す。削除や推測は、しない。
  - 金額: `3,400円` → `3400`、`¥ 1 500` → `1500`、`１２００` → `1200`（`1,2,3` や `12,34` のように、桁区切りとして不自然なものは直さない）。
  - 日付: `2026/12/1`、`2026.1.5`、`2026-1-5` → `YYYY-MM-DD`（実在する日付のときだけ）。
  - `[expense::]` `[income::]` `[work_min::]` のある行だけが対象。コードブロックの中、他の項目、行の他の部分（空白を含む）は、そのまま。
- 起動時の自動修正に含まれる（設定「家計簿の行も直す」。初期値はオン）。手動のコマンド「Run safe fixes now」では、行ごとに before / after を見てから適用する。
- 1 つのノートの修正は、1 回の書き込み（`vault.process`）で行い、**行の内容が計画のときと同じときだけ**書き換える（編集されていれば skip）。2 回目は何も見つからない（べき等）。直す前の行の全文が記録され、「Undo last Doctor fix」で元に戻せる（その後で変えた行には、触らない）。改行コード（CRLF）は保つ。
- 直せないもの（重複した `subscription_key`、カテゴリのない行、金額が数字でない行など）は、Doctor が指摘するだけで、自動では直さない。
- テスト: `test/ledger-fix.test.mjs`（直す条件、行の完全一致、直したあとの集計と Doctor の指摘）、`test/ledger-flow.test.mjs`（起動時・手動・競合・失敗・元に戻す・設定）、`test/write-scope.test.mjs`（書き込みが `processFrontMatter` と、計画した行の書き換え 1 か所だけであること）。

## Ledger（勤務の表示）
- コードブロック: ````ledger-work-daily````（その日の勤務時間。複数の記録は合算）、````ledger-work-monthly````（月の、日付 × 勤務先ごとの表）、````ledger-work-summary````（勤務日数と合計の勤務時間。Monthly Note の中、または `month:` を指定したときは、勤務先別の表も出す。Dashboard では「今月の」の 2 行だけ）。日付・月は、家計簿の表示と同じ順序（ブロックの引数 → `target_date` / `target_month` → ノート名 → 今日・今月）で決める。
- 旧 Dataview 版（`daily_work.js`、`monthly_work.js`、`work_summary.js`）と、**要素の木が完全に一致**する（`test/work-views-parity.test.mjs`: 1 日に複数の勤務先、勤務先なし（「未指定」）、時刻つきの日付、小数・0・負・文字の勤務時間、コードブロック内の行、他の月の行、Monthly Note のない月、Dashboard での「今月の」表示）。集計は、旧 `work_time_utils.js` の移植。

## Tasks（Task の作成）
- コマンド: 「Create Task」「Create Backlog item」。旧 QuickAdd の `add-task` / `add-backlog`（`create_task.js` / `backlog_task.js` / `task_create_flow.js`。タイトル → 優先度 → 開始日 → 期限 → Workspace → Project → 依存 Task の順に、7 回前後の質問）を、**1 つのフォーム**にした。画面の先頭に「作られる内容」（タイトル・期限・Workspace・依存の数）を固定し、問題があれば理由を表示して、「作成する」を押せなくする。
- フォーム: 通常 Task / Backlog の切り替え、タイトル、優先度（ボタン）、取り掛かる予定日と期限（今日・明日・明後日・3 日後・1 週間後・1 ヶ月後のボタン、または日付ピッカー）、Workspace と Project（Workspace を選ぶと、その Workspace の Project だけが出る）、依存 Task（「＋ 追加」で、未完了の Task から選ぶ）。スマホでは、フォームを画面の上に固定し、キーボードで打つ欄（タイトル）を上に置いてある。
- 作られるものは、旧実装と**同じ**: `02-Task/YYYY/MM/YYYYMMDD-HHmmss-SSS-<タイトル>.md`、frontmatter（`source`、`created`、`start` / `due`、`workspace` / `project`、`priority`、`triaged: true`、`backlog`、`depends_on`）、テンプレートの本文。通常 Task は、その日の Daily Note（なければテンプレートから作る）の「# Tasks」にリンクを足す。Backlog は、Daily Note に触れない。書き込みの順序と Notice も同じ。
- 旧実装との違い: (1) 作る直前に、選んだ Workspace / Project がまだ使えるか、依存 Task がまだ未完了かを確認する。(2) Daily Note への追記は、読んで書く 2 段階ではなく、1 回の書き込み（`vault.process`）にした。(3) 失敗の Notice に、例外の内容を出さない。
- テスト: `test/create-task-parity.test.mjs` が、旧 `task_create_flow.js` を QuickAdd の質問に答える形で動かし、フォームの入力と同じ内容の Task を作らせて、**作られたノート・Daily Note・依存・書き込みの順序・Notice の一致**を、200 通り以上（通常 / Backlog、タイトルの種類、優先度、Workspace / Project、依存、Daily Note の有無・形、開いているノートの有無）で確認する。

### モーダルの動き（スマホ）の補足
- 「キーボードが開いている」と見なすのは、**そのモーダル自身の文字入力欄**にフォーカスがあるときだけ。日付ピッカー、ドロップダウン、ボタン、チェックボックス、そのモーダルから開いた別のモーダル（依存 Task の選択など）では、モーダルを縮めない。
- ボタンを押したときに、画面を動かさない（スクロールするのは、文字入力欄にフォーカスが移ったときだけ）。優先度・期限・開始日のボタンは、画面を作り直さずに、選択の表示だけを更新する。Workspace・依存 Task・モードの変更で、画面を作り直すときも、スクロール位置を保つ。

## Views（一覧の表示）
- コードブロックで、Dataview なしに、一覧を表示する。読み取り専用で、ノートは一切書き換えない。表は Dataview と同じクラス（`table-view-table` など）で描くので、テーマやスニペットがそのまま効く。リンクは、クリックでそのノートを開く。ノートが変わると、少し待って自動で描き直す。
- ブロックの引数は `キー: 値` の行。`workspace: current` は、そのブロックのあるノート自身（旧 Dataview の埋め込みが `dv.current().file.path` を渡していたもの）。
- `core-ideas`（旧 `idea_table`）: `mode: active | adopted | archived | all`、`workspace` / `project` / `adoptedProject`（パス、または `current`）、`limit`、`emptyMessage`。Workspace・関連 Project・採用先 Project を、**ちょうど 1 件に解決できるときだけ**リンクにし、それ以外は「（未解決）」。旧形式の採用（採用先なし）は「未設定（旧形式）」と表示する。
- `core-knowledge`（旧 `knowledge_table`）: `source`（フォルダ。初期値 `11-Knowledge`）、`emptyMessage`。アーカイブ・削除済みと `hub` は出さない。
- `core-recent-knowledge`（旧 `recent_knowledge_table`）: `source`、`days`（初期値 7）、`limit`（初期値 5）。
- `core-proposals`（旧 `proposal_table`）: `mode: table | summary`、`emptyMessage`。`summary` は、承認待ちの提案の件数のカード。
- `core-projects`（旧 `project_table`）: 開いている Workspace Entry の Project の表。`mode: active | archived`、`emptyMessage`。
- `core-workspaces`（旧 `workspace_table`）: Workspace の表（Project の状態別の件数つき）。`emptyMessage`。
- `core-project-hub`（旧 `project_hub_table`）: 全 Project の表。`mode`、`emptyMessage`。
- `core-high-priority-projects`（旧 `high_priority_project_table`）: 優先度の高い Project。`emptyMessage`。
- `core-notes`（旧 `note_table`）: Project / Workspace のノートの表。`type`、`mode`、`source`、`excludeCurrentFile`、`emptyMessage`。
- `core-updated-workspaces`（旧 DQL の `updated-workspace-table`）: 直近 1 か月に更新のあった Workspace。最終更新は `YYYY-MM-DD HH:mm`（旧表示との一致は未検証）。
- `core-tasks`（旧 `task_table`）: Task の表。`mode: primary | overdue | today | next7 | next30 | later | inbox | backlog | completed`（初期値 `primary`）、`source`、`emptyMessage`、`project` / `workspace`（`current` でこのノート）、`actions: false`（操作列を出さない）。旧版と同じ操作列がある: **完了**（チェックで `status: done`、`completed` は既存の日付を残して無ければ今日）、**Inboxへ**（Backlog の Task を `backlog: false`・`triaged: false` に）、**整理**（Inbox の Task の priority / start / due / Workspace / Project と `triaged: true`）、**削除**（確認のあと、その 1 件をローカルのゴミ箱へ）。書き込みは、クリックしたときの 1 Task だけ（`processFrontMatter` と `vault.trash`）。
- `core-task-attention`（旧 `task_attention`）: Blocked の Task、長く更新されていない `doing`、実行できる Task のない running の Project。`doingStaleDays`（初期値 7）。
- `core-task-dependencies`（旧 `task_dependencies`）: Task のノートに置く。「このTaskが依存するTask」と「このTaskに依存するTask」の 2 つの表（見出しつき）。参照先が見つからない依存は、書かれたままの文字と「⚠️ 参照不明」で出す。
- `core-github-status`（旧 `project_github_status`）: Project のノートに置く。`github_watch: true` と `github_repo` がある Project の、`Status` ノートの Open Issue / Open PR。
- `core-subscriptions`（旧 `subscription_table`）: `96-Global/00-subscription` のサブスクの表（状態・金額（USD は円換算つき）・周期・開始・カテゴリ）。
- **Meta Bind の回避処理（Android のみ）**: Obsidian 1.16 から、編集画面で Meta Bind の `inlineSelect` をタップしても選択肢が開かないため、このプラグインが有効な間は、以前と同じ Android 標準の選択画面で開くようにする。Meta Bind 側（[#680](https://github.com/mProjectsCode/obsidian-meta-bind-plugin/issues/680)）が直ったら、`src/meta-bind-select.ts` ごと消す。
- 旧 Dataview 版と、**表の見出し・全てのセル（リンクを含む）・並び順が一致**する（`test/views-parity.test.mjs`: 全モード × 絞り込み × 件数の上限、旧形式の採用、解決できない・曖昧な参照、アーカイブ・削除済み、期間の端、不正な設定値）。更新日が同じ場合の順序は、旧版はファイルの並び順、このプラグインはパス順（Vault の並びに依存しないため）。
