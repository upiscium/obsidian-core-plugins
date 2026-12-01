# obsidian-core-plugins

ObsidianCore Plugin Series のソース置き場（設計: upiscium/ObsidianCore #242 / #243）。
いまは、導入経路（CI → pre-release → BRAT → Desktop / Mobile）を検証するための最小プラグイン `upiscium-core-hello` だけが入っています。

## BRAT で開発ビルドを入れる・更新する
BRAT は、同じタグを作り直しても更新を検出しません（実機で確認済み）。そのため、**コミットごとのタグ**で入れ直す運用にしています。

1. BRAT をインストールして有効化する。
2. BRAT の設定で **Add Beta plugin with frozen version** を選び、リポジトリに `upiscium/obsidian-core-plugins`、版に `dev-<コミットSHAの先頭7桁>` を指定する。
3. コミュニティプラグインで `Upiscium Core Hello` を有効化し、コマンド「Hello (install check)」を実行する。
4. 更新するときは、新しいタグ（最新コミットの SHA 7桁）を指定して、もう一度追加する。

最新のタグは、GitHub Actions の実行の Summary（`BRAT tag: dev-xxxxxxx`）か、Releases 一覧で確認できます。
安定版は `v0.0.1` のような `v*` タグです。

## 仕組み
- push のたびに GitHub Actions がビルドし、`main.js` と `manifest.json` を、`dev-<SHA7桁>` の pre-release に添付する（直近30件のみ保持）。
- 開発ビルドの `manifest.json` の版は `<基準の版>-dev.<実行番号>` に書き換える。
- Pull Request ではビルドと artifact の保存だけを行い、リリースは作らない。
- `v*` タグを push すると、通常のリリースを作る。

## 開発
```
npm ci
npm run build   # main.js を生成
```
