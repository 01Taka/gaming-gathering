// 制作ページの状態。開いている作品・作品の一覧・版・入力中の文章を1か所に置く。
// 画面（React）は useStudio で読む。変えるときは、中身を直接書きかえず、下の関数か useStudio.setState で新しい値に替える。
import { create } from "zustand";

import type { parseRequest } from "../../packages/shared/src/index.ts";
import { readWishes } from "./asset-work.ts";
import {
  type FormValues,
  type HistoryItem,
  listProjects,
  type Project,
  saveProject,
  setSetting,
} from "./db.ts";

/** 今開いている作品。ブラウザに自動保存される（学籍番号とメンバーID だけは、全作品共通の設定） */
export type Draft = Omit<Project, "updatedAt"> & {
  /** 学籍番号（このブラウザの中だけ。公開される場所には出さない） */
  studentId: string;
  /** メンバーID（作者として公開される名前。学籍番号から自動で決まる） */
  memberId: string;
};

/** ゲームが止まったわけ。line は作品のコードの行 */
export type GameError = {
  code?: number;
  /** 一言の説明（なければ code から決まる） */
  lead?: string;
  title: string;
  message: string;
  /** AI に送る文章では、違う書き方にするとき */
  messageForAi?: string;
  line?: number;
};

/** 最後に「AIに送る文章をコピー」したフォーム */
export type CopiedForm = {
  /** 状況 */
  id: string;
  /** 作品 */
  key: string;
  /** そのときの中身 */
  values: FormValues;
};

export type TabName = "projects" | "prompt" | "library" | "submit";
export type ViewName = "game" | "code" | "message" | "thumb";

/** AI の「できない」答え（#GG-REQUEST）を読み取ったもの */
export type AiRequest = NonNullable<ReturnType<typeof parseRequest>>;

export type StudioState = {
  /** key が "" なら、まだ作品ではない（はじめてコードを貼ったときに作品になる） */
  draft: Draft;
  /** このブラウザに保存されている作品 */
  projects: Project[];
  /** 今開いている作品の、これまでの版（新しい順） */
  versions: HistoryItem[];
  /** 古い版を試しに遊んでいるときは、その版の番号（最新なら null） */
  playSeq: number | null;
  /** 動かしたゲームが止まったわけ */
  error: GameError | null;
  /** 左側に出しているもの（まだ決めていなければ ""） */
  tab: TabName | "";
  /** 素材の警告の「くわしく」を開いている */
  warningOpen: boolean;
  /** 右側に出しているもの */
  view: ViewName;
  /** まだ見ていないメッセージがある */
  unread: boolean;
  /** 今出している、AI の「できない」答え */
  request: AiRequest | null;
  /** 学籍番号を聞いている */
  askingId: boolean;
  /** 「新しく作る」の入力。作品はコードを貼ったときにできるので、作品には入れない */
  newForm: FormValues;
  /** AI の答えを待つあいだに再読み込みしても消せるように、ブラウザにも保存する */
  copiedForm: CopiedForm | null;
  /** 貼り付けて実行したら、送った文章を自動で消す */
  autoClear: boolean;
  /** 「新しく作る」の依頼文に入れる作品ID。その依頼文から作品ができるまで同じ値を使う */
  pendingId: string;
  /** AI への説明書（guide.md）。読み終わるまでは "" */
  guide: string;
  /** 素材ライブラリやオリジナル素材を読み直した回数（中身は asset-store.ts にある） */
  assetsRead: number;
};

export const emptyDraft: Draft = {
  key: "",
  code: "",
  gameId: "",
  wishes: readWishes(),
  cover: null,
  coverAuto: true,
  coverInput: "random",
  coverKept: false,
  coverPast: [],
  requests: [],
  purpose: "",
  prompts: {},
  submitKey: "",
  submittedAs: null,
  lastSubmit: null,
  toldBoth: false,
  studentId: "",
  memberId: "",
};

export const useStudio = create<StudioState>()(() => ({
  draft: emptyDraft,
  projects: [],
  versions: [],
  playSeq: null,
  error: null,
  tab: "",
  warningOpen: false,
  view: "game",
  unread: false,
  request: null,
  askingId: false,
  newForm: {},
  copiedForm: null,
  autoClear: true,
  pendingId: "",
  guide: "",
  assetsRead: 0,
}));

export const getStudio = useStudio.getState;
export const setStudio = useStudio.setState;

/** 開いている作品の値を変える（保存はしない。保存もするなら editDraft） */
export function setDraft(fields: Partial<Draft>) {
  setStudio(({ draft }) => ({ draft: { ...draft, ...fields } }));
}

/** 開いている作品の値を変えて、少しあとで保存する */
export function editDraft(fields: Partial<Draft>) {
  setDraft(fields);
  scheduleSave();
}

/** ブラウザに覚えておく設定。覚えられなくても、作業は続けられる */
export function remember(name: string, value: unknown) {
  setSetting(name, value).catch(() => {});
}

// ---------------- 保存 ----------------

let saveTimer = 0;
let savePending = false;

const showSaveStatus = (text: string) => {
  document.getElementById("save-status")!.textContent = text;
};

export async function saveNow() {
  clearTimeout(saveTimer);
  savePending = false;
  const { studentId: _studentId, memberId: _memberId, ...project } = getStudio().draft;
  if (!project.key) return;
  try {
    await saveProject(project);
    showSaveStatus("このブラウザに保存しました");
    await reloadProjects();
  } catch (err) {
    console.error(err);
    showSaveStatus("保存できませんでした（「保存・提出」からバックアップしてください）");
  }
}

/** まだ保存していない変更があれば、すぐに保存する */
export async function savePendingEdits() {
  if (savePending) await saveNow();
}

export function scheduleSave() {
  showSaveStatus("保存中…");
  savePending = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}

/** 作品の一覧を読み直す */
export async function reloadProjects() {
  setStudio({ projects: await listProjects() });
}

// ページを閉じる直前の変更も保存する
window.addEventListener("pagehide", savePendingEdits);
