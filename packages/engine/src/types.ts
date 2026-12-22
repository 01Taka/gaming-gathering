// 生徒の game.js が GG.defineGame() に渡すオブジェクトの型
export interface GameDefinition {
  api: number;
  title: string;
  author: string;
  howToPlay?: string;
  timeLimit?: number;
  /** 使う操作のテンプレート（controls.ts） */
  controls?: string;
  background?: string;
  setup?: (this: GameDefinition, g: unknown) => void;
  update?: (this: GameDefinition, g: unknown, dt: number) => void;
  onTimeUp?: (this: GameDefinition, g: unknown) => void;
  [key: string]: unknown;
}

export interface GameResult {
  cleared: boolean;
  stars: number;
}

export type EngineMode = "studio" | "festival";

export type ButtonName = "up" | "down" | "left" | "right" | "space" | "shift";

export const BUTTON_NAMES: ButtonName[] = ["up", "down", "left", "right", "space", "shift"];

// 文化祭プレイヤー（親ページ）へ送るメッセージ
export type FestivalMessage =
  | { source: "gg"; type: "ready"; title: string; author: string; timeLimit: number }
  | {
      source: "gg";
      type: "result";
      title: string;
      author: string;
      cleared: boolean;
      stars: number;
    }
  | {
      source: "gg";
      type: "error";
      title: string;
      author: string;
      message: string;
      line?: number;
      /** 400 = 読み込めない、500 = 動いている途中で止まった */
      code?: 400 | 500;
    }
  /** 動いている合図（文化祭だけ。1秒ごと）。途切れたら、文化祭プレイヤーが固まったとみなして飛ばす */
  | { source: "gg"; type: "alive" }
  /** 効かない操作を何度も押した（制作ページだけ。種類ごとに1回）。used は作品のコードがその操作を見ているか */
  | {
      source: "gg";
      type: "blocked-input";
      kind: "move" | "space" | "shift" | "mouse";
      used: boolean;
    }
  /** 最後まで遊んだ（制作ページだけ）。unused は、使える操作なのに使われなかったもの。inCode は作品のコードが見ているか */
  | {
      source: "gg";
      type: "played";
      unused: { kind: "move" | "space" | "shift" | "mouse"; inCode: boolean }[];
    }
  | { source: "gg"; type: "admin"; action: "skip" | "lobby" };
