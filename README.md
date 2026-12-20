# Gaming Gathering

サークルのメンバーが「AIに書かせた game.js 1枚」でゲームを作り、文化祭でそれらをつなげて遊べるようにする仕組みです。
Phaser はエンジンの中に隠し、生徒は `GG.defineGame()` と、その中で受け取る `g` だけを使います。

生徒は GitHub Pages の **制作ページ** をブラウザで開くだけで、コードの貼り付け・実行・素材の追加・提出までを行います。インストールは要りません。

## フォルダ構成

```text
packages/engine/      共通エンジン（TypeScript）。ビルドすると gg-engine.js 1ファイルになる
apps/studio/          制作ページ（コード欄・ゲーム画面・素材・下書き保存・提出用ZIP）と AIへの説明書（guide.md）
apps/site/            サイトのトップページとギャラリー
apps/festival/        文化祭プレイヤー（待機画面・交代画面・最終結果）と、作品を1本ずつ動かす runner.html
games/samples/        お手本ゲーム3本（りんごキャッチ・いん石よけ・ふうせんわり）
games/<年>/<学籍番号>/<作品ID>/  提出された作品（game.js と assets/）。1人が何本でも出せる
festival/2027.js      文化祭で流すセットと順番
scripts/assemble-gg.mjs  公開サイトと文化祭用フォルダを組み立てるスクリプト
scripts/submission.mjs   提出（Issue フォーム）をチェックして PR を作るスクリプト（GitHub Actions 用）
.github/              提出フォーム（Issue テンプレート）と、提出・公開の GitHub Actions
docs/know-how/        Phaser とブラウザの音まわりのノウハウ（エンジン開発者向け）
```

## ビルドと確認

```bash
npm install
npm run dev      # ビルドして http://localhost:4173/studio/ （制作ページ）を開く
```

| コマンド                          | 内容                                                                   |
| --------------------------------- | ---------------------------------------------------------------------- |
| `npm run dev`                     | ビルドして制作ページを開く（`/gallery.html`、`/festival/` も見られる） |
| `npm run build`                   | 型チェックのあと `gg:build`                                            |
| `npm run gg:build`                | エンジンをビルドし、`dist/site` と `dist/festival` を作る              |
| `npm run lint` / `npm run format` | ESLint / Prettier                                                      |

| フォルダ         | 中身                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `dist/site/`     | GitHub Pages で公開するサイト（トップ・制作ページ・ギャラリー・文化祭プレイヤー）            |
| `dist/festival/` | 文化祭プレイヤーだけ。全作品入りで、文化祭PCにコピーすればネットなしで `index.html` から動く |

作品の `assets/` にある画像・音は、ビルド時に作品ごとの `assets.js` にまとめられます。

## 生徒の流れ（制作ページ）

1. 「① AIに頼む」で AIへの説明書をコピーし、無料版の ChatGPT に貼って、作りたいゲームを伝える。
2. 返ってきたコードをコピーして「📋 貼り付けて実行」。エラーが出たら「AIに貼る文章をコピー」で ChatGPT に伝える。
3. 「③ 素材」に画像・音をドラッグすると、コードから名前で使える。
4. 「④ 保存・提出」で学籍番号を入れて提出用ZIPをダウンロードし（タイトルと作品IDは AI が game.js の `title` と `id` に書く）、GitHub の提出フォーム（Issue）にZIPを貼って送る。
   GitHub Actions がチェックして PR を作り、管理者がマージするとギャラリーに載る。

AIに作れないことを頼むと、AIは game.js のかわりに `#GG-REQUEST` で始まる答え（生徒向けの説明と代わりの案、開発者向けの詳細）を返します。これを制作ページに貼ると説明が表示され、「部員に修正を依頼する」で相談用の Issue（`[相談]`）を開けます。

ゲーム画面の上の「当たり判定」で、すべての物の判定の枠（ぶつかった瞬間は赤）と重なり順（layer）を見た目に重ねて、または見た目を隠して判定だけを表示できます。当たり判定の形と大きさは `g.add.*` の `hitbox`（`"box"` `"circle"` `"capsule"` `"none"`、`size` で見た目に対する割合、`w` `h` `r` でピクセル指定、`x` `y` でずらす）で決めます。「画面の状態をAIに伝える」は、画面にある物の一覧と自動で見つけた注意（背景の下に隠れている、画面の外にいる など）をAIに貼れる文章にしてコピーします。

コードには `ver`（バージョン）があり、AI が出力のたびに1ずつ増やします。実行したコードはバージョンごとにブラウザに残り、「② コード」の「これまでのバージョン」から戻したり、説明書とそのコードをまとめた「ここから再開する文章」をコピーして新しいチャットで続きから作ったりできます。

作品はブラウザ（IndexedDB）に作品ごとに自動保存され、「📁 作品一覧」タブで切り替えます（コード・素材・バージョン履歴は作品ごと、学籍番号は共通）。貼り付けたコードの作品IDが今の作品と違うときは、「その作品を開く／新しい作品にする」「今の作品の続きにする（IDを書き換える）」「やめる」を選ぶ画面が出ます。別のPCで続けるときは「ZIPで保存」「ZIPから読み込む」（新しい作品として入る）を使います。
生徒のコードは `sandbox` 付きの iframe（`studio/play.html`）の中で動くので、制作ページの下書きには触れられません。

## 最初に一度だけ必要な GitHub の設定

1. Settings → Pages → Source を「GitHub Actions」にする（`main` に入るたびにサイトが公開される）。
2. Settings → Actions → General → Workflow permissions で「Allow GitHub Actions to create and approve pull requests」をオンにする（提出から PR を作るため）。

## 文化祭プレイヤー

- 待機画面: ↑↓ でセット、←→ で人数（1〜4人）を選び、スペースで開始。
- 作品ごとに交代画面を出し、各作品の星（0〜3）をチームで合計する。
- 作品は1本ずつ新しい iframe で動かし、終わったら捨てる。エラーが出た作品は星0でスキップ。
- 管理者用キー: `Ctrl+Shift+S` で今の作品をスキップ、`Ctrl+Shift+L` で待機画面に戻る。
- セットと順番は `festival/<年度>.js` に書く。`games/` からの場所を並べる。

## GG API の範囲（api: 1）

`apps/studio/guide.md`（AIへの説明書）が正式な一覧です。主なもの:

- 作る: `g.add.box` `g.add.circle` `g.add.text` `g.add.emoji` `g.add.image`
- 入力: `g.input.isDown(名前)` `g.input.pressed(名前)` `g.input.pointer`（名前は up/down/left/right/a/b）
- 判定: `g.hit`（`hitbox` の形どうし） `g.offscreen` `g.distance` `g.moveToward`
- 時間: `g.time` `g.timeLeft` `g.wait` `g.every`
- 音・演出: `g.sound.play` `g.music.play/stop` `g.shake` `g.flash` `g.setBackground`
- 終了: `g.end({ cleared, stars })`

画面は 1280×720 固定、制限時間は最大90秒（推奨30秒）。タイトル・カウントダウン・残り時間バー・結果画面はエンジンが出します。

## まだ入っていないもの（次の段階）

- Google フォームでの提出（GitHub アカウントがない生徒向け）と、ボタン1つで PR まで作る中継（Cloudflare Workers など）
- 提出時のブラウザでの起動テスト（今は文法チェックとファイルの形のチェックだけ）
- サークル素材ライブラリ（`library/` と `club/` で始まる素材名）
- 「できない」相談（`[相談]` Issue）への返事を制作ページで受け取る仕組み

## 分かっている制限

- 素材の大きさの上限（画像 2MB・音 5MB・合計 15MB）は仮の値です。文化祭PCでの読み込み時間を見て調整します。
- 提出フォームの ZIP は GitHub のファイル添付を使います。添付をダウンロードできない設定だと、自動チェックが「ダウンロードできませんでした」とコメントします。
