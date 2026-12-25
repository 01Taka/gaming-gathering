// 生徒の game.js が GG.defineGame() に渡すオブジェクトの型
import type { ControlInput, Controls } from "../../shared/src/controls.ts";

/** 作品の情報。制作ページが管理し、AI には見せない（ver と slug はエンジンでは使わない） */
export interface GameMeta {
  title: string;
  author: string;
  /** ゲームの内容（めざすこと・気をつけること）。操作は controls に書く */
  description?: string;
}

export interface GameDefinition {
  api: number;
  meta: GameMeta;
  timeLimit?: number;
  /** 使う操作と、その説明 */
  controls: Controls;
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
  /** 「クリア！」「ざんねん…」の代わりの文字 */
  heading?: string;
  /** 星の下に大きく出す点数（"8001点" など） */
  score?: string | number;
  /** 点数の下に出す称号や一言 */
  message?: string;
}

export type EngineMode = "studio" | "festival";

export type ButtonName = "up" | "down" | "left" | "right" | "space" | "shift";

export const BUTTON_NAMES: ButtonName[] = ["up", "down", "left", "right", "space", "shift"];

/** 文化祭プレイヤー（親ページ）から届く「始めて」 */
export type StartMessage = { source: "gg-festival"; type: "start" };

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
      /** 制限時間で終わった */
      timeUp: boolean;
    }
  /** 「スタート！」が出て、遊び始めた（文化祭では送らない）。ギャラリーが、遊ばれた記録を取るのに使う */
  | { source: "gg"; type: "start" }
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
  /** 人が遊び終わる0.5秒前か、途中で閉じたときの場面（制作ページだけ。640×360 の JPEG の data URL） */
  | { source: "gg"; type: "played"; image: string }
  /** ゲームから離れたか遊び終わった瞬間の、直前10秒の記録（制作ページだけ） */
  | { source: "gg"; type: "play-record"; data: unknown }
  /** 効かない操作を何度も押した（制作ページだけ。操作ごとに1回）。used は作品のコードがその操作を見ているか */
  | {
      source: "gg";
      type: "blocked-input";
      input: ControlInput;
      used: boolean;
    }
  | { source: "gg"; type: "admin"; action: "skip" | "lobby" };
