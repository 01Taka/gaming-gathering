import type { EngineMode, FestivalMessage, GameDefinition } from "./types";

/** エンジン全体で共有する状態 */
export const runtime = {
  mode: "studio" as EngineMode,
  player: 0,
  definition: null as GameDefinition | null,
  defineCount: 0,
  skipTitleOnce: false,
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
