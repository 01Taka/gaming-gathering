// 素材を選ぶ画面（Picker.tsx）の状態。表示（ジャンルや開いた欄）は、閉じても覚えておく
import { create } from "zustand";

import type { Genre } from "../../packages/shared/src/index.ts";
import { describeAsset, lib, refreshOwnAssets } from "./asset-store.ts";
import { stopSound } from "./play-item.ts";

/** import: この作品に取り込む / swap: 使っている素材と入れ替える / standin: オリジナル素材の代わりを選ぶ */
export type PickMode = "import" | "swap" | "standin";

export type PickTarget = {
  mode: PickMode;
  /** 入れ替える素材・代わりを選ぶ素材 */
  id: string;
  /** いまの代わり・いま選んである入れ替え先 */
  value: string | null;
};

type PickerState = {
  /** null なら閉じている */
  target: PickTarget | null;
  source: "library" | "own";
  genre: Genre;
  search: string;
  /** 小ジャンルやフォルダを開いているか（書いていなければ、はじめの形のまま） */
  open: Record<string, boolean>;
  /** 「✎」で開いているオリジナル素材の行 */
  editing: string;
  /** ランダムで選んだ素材。「ピックしなおす」まで同じものを見せる */
  picks: Partial<Record<Genre, string[]>>;
};

export const usePicker = create<PickerState>()(() => ({
  target: null,
  source: "library",
  genre: "se",
  search: "",
  open: {},
  editing: "",
  picks: {},
}));

const { setState } = usePicker;

export function openPicker(mode: PickMode, { id = "", value = null as string | null } = {}) {
  setState((old) => ({
    target: { mode, id, value },
    genre: id ? describeAsset(id).genre : old.genre,
    source: mode === "standin" ? "library" : old.source,
    search: "",
    editing: "",
  }));
  // ほかのタブで足した素材も出す
  refreshOwnAssets().catch(() => {});
}

export function closePicker() {
  setState({ target: null });
}

export function showSource(source: PickerState["source"]) {
  setState({ source });
}

export function showGenre(genre: Genre) {
  setState({ genre });
}

export function setOpen(key: string, isOpen: boolean) {
  setState(({ open }) => ({ open: { ...open, [key]: isOpen } }));
}

/** さがした結果は、言葉を変えるたびに開く */
export function setSearch(search: string) {
  setState(({ genre, open }) => ({ search, open: { ...open, [`${genre}:search`]: true } }));
}

// ---------------- ランダム ----------------

/** ランダムで見せる数（効果音・アイコンは10選、BGM・背景は5選） */
export const RANDOM_COUNT: Record<Genre, number> = { se: 10, icon: 10, bgm: 5, bg: 5 };

function pickRandom(genre: Genre): string[] {
  const pool = lib.assets.filter((a) => a.genre === genre).map((a) => a.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, RANDOM_COUNT[genre]);
}

export function repick(genre: Genre) {
  stopSound();
  setState(({ picks }) => ({ picks: { ...picks, [genre]: pickRandom(genre) } }));
}
