# Gaming Gathering

サークルのメンバーが「AIに書かせた game.js 1枚」でゲームを作り、文化祭でそれらをつなげて遊べるようにする仕組みです。
Phaser はエンジンの中に隠し、生徒は `GG.defineGame()` と、その中で受け取る `g` だけを使います。

## フォルダ構成

```text
packages/engine/      共通エンジン（TypeScript）。ビルドすると gg-engine.js 1ファイルになる
apps/kit/             生徒用キットの元ファイル（index.html・AIへの説明書.md・素材をまとめる.html など）
apps/festival/        文化祭プレイヤー（待機画面・交代画面・最終結果）と、作品を1本ずつ動かす runner.html
games/samples/        お手本ゲーム3本（りんごキャッチ・いん石よけ・ふうせんわり）
festival/2027.js      文化祭で流すセットと順番
scripts/assemble-gg.mjs  配布用フォルダを組み立てるスクリプト
docs/know-how/        Phaser とブラウザの音まわりのノウハウ（エンジン開発者向け）
```

## ビルド

```bash
npm install
npm run gg:build
```

次の2つのフォルダができます。どちらもサーバーなしで、`index.html` をダブルクリックすれば動きます。

| フォルダ         | 中身                                                                       |
| ---------------- | -------------------------------------------------------------------------- |
| `dist/kit/`      | 生徒に配る制作キット。このフォルダをZIPにして配る                          |
| `dist/festival/` | 文化祭プレイヤー。`games/` の全作品と `festival/` の最新のセット設定が入る |

エンジンだけを作り直すときは `npm run gg:engine` です。

| コマンド                          | 内容                                                                                           |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run dev`                     | ビルドして、ブラウザで制作キットを開く（`http://localhost:4173/festival/` で文化祭プレイヤー） |
| `npm run build`                   | 型チェックのあと `gg:build`                                                                    |
| `npm run lint` / `npm run format` | ESLint / Prettier                                                                              |

## 生徒の作り方（キット）

1. `AIへの説明書.md` の中身を無料版の ChatGPT に貼り、作りたいゲームを伝える。
2. 返ってきたコードで `game.js` を上書きし、`index.html` を開く。
3. エラーが出たら、画面の「AIに貼る文章をコピー」で ChatGPT に伝える。

自作の画像・音は `assets/` に入れて `素材をまとめる.html` で `assets.js` にまとめます（詳しくはキットの `はじめに.txt`）。

## 文化祭プレイヤー

- 待機画面: ↑↓ でセット、←→ で人数（1〜4人）を選び、スペースで開始。
- 作品ごとに交代画面を出し、各作品の星（0〜3）をチームで合計する。
- 作品は1本ずつ新しい iframe で動かし、終わったら捨てる。エラーが出た作品は星0でスキップ。
- 管理者用キー: `Ctrl+Shift+S` で今の作品をスキップ、`Ctrl+Shift+L` で待機画面に戻る。
- セットと順番は `festival/<年度>.js` に書く。`games/` からの場所を並べる。

## GG API の範囲（api: 1）

`apps/kit/AIへの説明書.md` が正式な一覧です。主なもの:

- 作る: `g.add.box` `g.add.circle` `g.add.text` `g.add.emoji` `g.add.image`
- 入力: `g.input.isDown(名前)` `g.input.pressed(名前)` `g.input.pointer`（名前は up/down/left/right/a/b）
- 判定: `g.hit` `g.offscreen` `g.distance` `g.moveToward`
- 時間: `g.time` `g.timeLeft` `g.wait` `g.every`
- 音・演出: `g.sound.play` `g.music.play/stop` `g.shake` `g.flash` `g.setBackground`
- 終了: `g.end({ cleared, stars })`

画面は 1280×720 固定、制限時間は最大90秒（推奨30秒）。タイトル・カウントダウン・残り時間バー・結果画面はエンジンが出します。

## 第1試作で入っていないもの（次の段階）

- 提出フォームと自動チェック（禁止APIの検出、ブラウザでの起動テスト）
- ギャラリー（過去作品の一覧ページ）
- サークル素材ライブラリ（`library/` と `club/` で始まる素材名）
- キットのZIPを GitHub Actions で自動作成して配布する仕組み

## 分かっている制限

- ファイルを直接開いた状態（file://）では、game.js の**文法エラー**の行番号をブラウザが教えてくれません。画面には原因の候補を出し、詳しい場所は F12 の Console で見るよう案内しています。実行中のエラーは行番号つきで表示されます。
- `assets.js` がないときもブラウザの Console に「読み込めなかった」というログが1行出ますが、動作に影響はありません。
