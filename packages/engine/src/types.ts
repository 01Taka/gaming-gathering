// 生徒の game.js が GG.defineGame() に渡すオブジェクトの型
/** 作品の情報。制作ページが管理し、AI には見せない（ver と slug はエンジンでは使わない） */
export interface GameMeta {
  title: string;
  author: string;
  howToPlay?: string;
}

export interface GameDefinition {
  api: number;
  meta: GameMeta;
  timeLimit?: number;
  /** 使う操作のテンプレート（controls.ts） */
  controls?: string;
  background?: string;
  /** オリジナル素材のファイルがないとき（提出した作品など）に、代わりに使う素材 { オリジナル素材の ID: 素材ID か、背景なら色、アイコンなら色か絵文字。音は、鳴らさないなら null } */
  standIns?: Record<string, string | null>;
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
  /** 表紙の候補（見えないところで自動で撮ったもの。640×360 の JPEG の data URL）と、撮り終わった合図 */
  | { source: "gg"; type: "shot"; image: string }
  | { source: "gg"; type: "shots-done" }
  /** 効かない操作を何度も押した（制作ページだけ。種類ごとに1回）。used は作品のコードがその操作を見ているか */
  | {
      source: "gg";
      type: "blocked-input";
      kind: "move" | "space" | "shift" | "mouse";
      used: boolean;
    }
  | { source: "gg"; type: "admin"; action: "skip" | "lobby" };
