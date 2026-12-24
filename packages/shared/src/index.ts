// 制作ページ・サイト・エンジン・ビルド・提出チェックで共通に使う決まりごとと計算。
//
// 提出の受け取り（.github/workflows/submission.yml）は npm ci をせずに、Node.js でこのまま動かす。
// そのため、ここでは npm のライブラリを使わず、import には .ts まで書く。
export * from "./ai-answer.ts";
export * from "./control-icons.ts";
export * from "./controls.ts";
export * from "./cover.ts";
export * from "./favorite.ts";
export * from "./files.ts";
export * from "./game-code.ts";
export * from "./library.ts";
export * from "./loop-guard.ts";
export * from "./member-id.ts";
export * from "./member-words.ts";
export * from "./package-check.ts";
export * from "./sprite-sheet.ts";
export * from "./title-screen.ts";
export * from "./work-id.ts";
export * from "./zip.ts";
