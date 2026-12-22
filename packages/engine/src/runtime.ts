import type { EngineMode, FestivalMessage, GameDefinition, GameMeta } from "./types";

/** エンジン全体で共有する状態 */
export const runtime = {
  mode: "studio" as EngineMode,
  player: 0,
  definition: null as GameDefinition | null,
  /** 作品の情報。ゲームのコードが this.meta を書きかえても変わらないよう、読み込んだときに写しておく */
  meta: { title: "(不明)", author: "(不明)" } as GameMeta,
  defineCount: 0,
  skipTitleOnce: false,
  /** 当たり判定と重なり順を表示する（制作ページのスイッチ）。"only" は当たり判定だけを表示 */
  debug: false as boolean | "only",
  /** ゲームの時間の進む速さ（提出のときの起動テストで倍速にする。ふつうは 1） */
  speed: 1,
  /** 状態の書き出し用。今動いているシーンが入れる */
  snapshot: null as (() => unknown) | null,
  images: new Map<string, HTMLImageElement>(),
  pendingAssets: [] as Promise<void>[],
  /** game.js を読み込む前に起きたエラー（文法エラーなど） */
  loadErrors: [] as { message: string; line?: number; filename?: string }[],

  post(message: FestivalMessage) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(message, "*");
    }
  },
};
