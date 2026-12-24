import type { titleLayout } from "../../shared/src/title-screen.ts";
import type { PadOptions, TouchState } from "./touch-pad";
import type { ButtonName, EngineMode, FestivalMessage, GameDefinition, GameMeta } from "./types";

export interface Pilot {
  down: Set<ButtonName>;
  x: number;
  y: number;
  mouse: boolean;
}

/** エンジン全体で共有する状態 */
export const runtime = {
  mode: "studio" as EngineMode,
  /** 文化祭: 親ページから「始めて」が届いた */
  startRequested: false,
  definition: null as GameDefinition | null,
  /** 作品の情報。ゲームのコードが this.meta を書きかえても変わらないよう、読み込んだときに写しておく */
  meta: { title: "(不明)", author: "(不明)" } as GameMeta,
  defineCount: 0,
  skipTitleOnce: false,
  /** 当たり判定と重なり順を表示する（制作ページのスイッチ）。"only" は当たり判定だけを表示 */
  debug: false as boolean | "only",
  /** ゲームの時間の進む速さ（提出のときの起動テストで倍速にする。ふつうは 1） */
  speed: 1,
  /** サムネイル（遊んでいる場面の画像）。タイトル画面の背景にする。data URL。なければ決まった色 */
  coverUrl: "",
  cover: null as HTMLImageElement | null,
  /** タイトル画面の配置と、操作のアイコンと説明の絵 */
  title: null as {
    layout: ReturnType<typeof titleLayout>;
    controls: HTMLImageElement | null;
  } | null,
  /** 見出しの書体（data URL）。なければ、ふつうの太字 */
  fontUrl: "",
  /** サムネイルを撮るために、見えないところで自動で遊ぶ（capture.ts）。適当に押すか、何も押さないか。音は出さない。ふつうは空 */
  capture: "" as "" | "random" | "none",
  /** 人が遊び終わったか途中で閉じたら、その場面を親ページに送る（制作ページ） */
  record: false,
  /** 自動で遊ぶときに押すボタンとマウス。ふつうに遊ぶときは null */
  pilot: null as Pilot | null,
  /** スマホの画面のボタン。出していないときは null */
  touch: null as TouchState | null,
  pad: { place: "auto", lock: true } as PadOptions,
  /** 今の場面を撮る。今動いているシーンが入れる。遊んでいる途中でなければ null を返す */
  takeShot: null as ((into?: HTMLCanvasElement) => HTMLCanvasElement | null) | null,
  /** サムネイルが替わったので、タイトル画面に出し直す。今動いているシーンが入れる */
  redrawTitle: null as (() => void) | null,
  /** 状態の書き出し用。今動いているシーンが入れる */
  snapshot: null as (() => unknown) | null,
  pause: null as ((on: boolean) => void) | null,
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
