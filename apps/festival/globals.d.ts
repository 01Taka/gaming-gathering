import type { ControlItem } from "../../packages/shared/src/controls.ts";

declare global {
  /** 遊ぶセット（festival/<年度>.js） */
  interface FestivalConfig {
    title?: string;
    sets: { name: string; games: string[] }[];
  }

  /** 作品の情報（ビルドが作る works.js） */
  interface FestivalWork {
    title: string;
    author: string;
    /** ゲームの内容（めざすこと・気をつけること） */
    description?: string;
    /** 使う操作と、その説明 */
    controls: ControlItem[];
    timeLimit?: number;
    /** サムネイル（games/<場所>.jpg）があるか */
    cover?: boolean;
  }

  /** 作品1つ分の中身（ビルドが作る games/<場所>.js） */
  interface FestivalBundle {
    code: string;
    assets: Record<string, string>;
  }

  /** index.html が、このプレイヤーより先に読むスクリプトが入れるもの */
  interface Window {
    __festivalConfig?: FestivalConfig;
    __ggWorks?: Record<string, FestivalWork>;
    /** engine.js: エンジンのコード（文字のまま） */
    __ggEngine?: string;
    /** font.js: 見出しの書体（data URL） */
    __ggFont?: string;
    GG_GAME: (ref: string, bundle: FestivalBundle) => void;
  }
}
