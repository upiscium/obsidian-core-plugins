# obsidian-core-plugins

ObsidianCore Plugin Series のソース置き場（設計: upiscium/ObsidianCore #242 / #243）。
いまは、導入経路（CI → pre-release → BRAT → Desktop / Mobile）を検証するための最小プラグイン `upiscium-core-hello` だけが入っています。

## BRAT で開発ビルドを入れる
1. BRAT をインストールして有効化する。
2. BRAT の設定で **Add Beta plugin with frozen version** を選び、リポジトリに `upiscium/obsidian-core-plugins`、版に下のタグを指定する。
3. コミュニティプラグインで `Upiscium Core Hello` を有効化し、コマンド「Hello (install check)」を実行する。

| 入れたいもの | 指定するタグ |
|---|---|
| ブランチの最新（push のたびに作り直す） | `dev-<ブランチ名>`（`/` は `-` に置き換え。例: `dev-main`） |
| 特定のコミット | `dev-<コミットSHAの先頭7桁>`（直近30件のみ保持） |
| 安定版 | `v0.0.1` のようなタグ |

「Add Beta plugin with latest version」を使う場合は、最新の（pre-release ではない）リリースが対象になります。ブランチやコミットを指定したいときは、frozen version でタグを指定してください。

## 仕組み
- push のたびに GitHub Actions がビルドし、`main.js` と `manifest.json` を pre-release に添付する。
- 開発ビルドの `manifest.json` の版は `<基準の版>-dev.<実行番号>` に書き換える。更新の検出に使う。
- Pull Request ではビルドと artifact の保存だけを行い、リリースは作らない。
- `v*` タグを push すると、通常のリリースを作る。

## 開発
```
npm ci
npm run build   # main.js を生成
```
