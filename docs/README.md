# 開発ドキュメント（引き継ぎ用）

このフォルダは、Gaming Gathering の開発を別の人や別の AI が引き継ぐための資料です。
2026-12-20（PR #19 まで）の状態で書いています。コードと食い違うときは、コードが正しいとして、このフォルダを直してください。

## 読む順番

| 順  | ファイル                           | 内容                                                                                                                                               |
| --- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | [design.md](./design.md)           | 今の設計。目的、全体の流れ、エンジン、制作ページ、提出、文化祭、ビルド                                                                             |
| 2   | [decisions.md](./decisions.md)     | 設計の意図。なぜそうしたか、採らなかった案と理由                                                                                                   |
| 3   | [pr-history.md](./pr-history.md)   | PR #1〜#19 の一覧。どんな問題があり、どう解決し、どの改善案を取り入れたか                                                                          |
| 4   | [open-issues.md](./open-issues.md) | 残っている課題、未実装の機能、運用の注意                                                                                                           |
| -   | [plans/](./plans/)                 | これから作るものの設計（未実装）。素材ライブラリ（asset-library.md）、物理付きの物（physics.md）、作品IDとバージョンの管理（studio-managed-id.md） |
| -   | [know-how/](./know-how/README.md)  | Phaser とブラウザの音まわりの技術メモ（エンジン開発者向け）                                                                                        |

ルートの [README.md](../README.md) は部員向けの使い方と、フォルダ構成・コマンドの一覧です。

## 引き継ぐ AI へのお願い

- 利用者（サークルの新入生）はプログラミングが初めてで、無料版の ChatGPT にコピペするだけで作ります。画面の文言は短く、怖くなく、専門用語なしにしてください。
- 生徒が触るのは `GG.defineGame()` と `g` だけです。Phaser を生徒や AI に見せないでください。
- AI に渡す文章（`apps/studio/guide.md` と `apps/studio/prompts.js`）を変えたら、ChatGPT がそれを読んで正しく動くかを考えてください。説明書の文はそのまま AI への指示になります。
- エンジンの API を変えたら `packages/engine/src/index.ts` の `ENGINE_VERSION` を上げてください（理由は decisions.md の「エンジンのバージョン」）。
- `apps/studio/member-id.js` の単語リストと計算式は変えないでください。全員のメンバーIDが変わります（`npm test` が失敗して知らせます）。
- 変更のあとは `npm test`、`npx tsc -b`、`npx eslint .`、`npx prettier --check .`、`npm run build` を通してください。画面の動きは Playwright（ヘッドレス Chromium）で確かめてきました。
