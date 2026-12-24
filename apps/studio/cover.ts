// サムネイルの絵（ギャラリーとタイトル画面に出る、遊んでいる場面の画像）。
// 自動更新がオンのあいだは、コードを貼るたびに見えない枠の中で適当に遊び、終わる0.5秒前を1枚撮る（engine の capture.ts）。
// 自分で最後まで遊んだら、その終わる0.5秒前に替える。
// オフにすると今の絵で固定され、遊びながら自分で撮れる。作品に保存するもの（cover・coverAuto など）は db.ts の Project
import { parse } from "acorn";

import {
  coverBytes,
  guardLoops,
  hideMeta,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { playAssets } from "./asset-state.ts";
import type { Project } from "./db.ts";
import { type Draft, editDraft, getStudio, setStudio } from "./state.ts";
import { codeHash } from "./submit.ts";
import { fresh, toast } from "./ui.ts";

/** 撮り終わらないときに、あきらめるまでの時間 */
const GIVE_UP_MS = 60 * 1000;
/** 残しておく前の絵の数。サムネイルのタブに横1列で並ぶ数 */
const PAST_MAX = 5;

const work = () => getStudio().draft;

/** ゲームの中身の印。作品ID・名前・説明などを直しただけなら変わらない */
const baseOf = (code: string) => codeHash(hideMeta(setMetaFields(code, { gameId: "" })));

// ---------------- 裏で撮る ----------------

/** 裏で撮っているところ */
type Shooting = {
  key: string;
  base: string;
  input: Project["coverInput"];
  code: string;
  assets: Record<string, string>;
  frame: HTMLIFrameElement | null;
  timer: number;
  /** 撮り終わったか、やめたとき */
  done: Promise<void>;
  finish: () => void;
};
let shooting: Shooting | null = null;

/** 撮るのをやめる（作品を切り替えたとき・新しいコードを貼ったとき・自動更新をオフにしたとき） */
export function stopShooting() {
  const job = shooting;
  if (!job) return;
  shooting = null;
  setStudio({ shootingKey: "" });
  clearTimeout(job.timer);
  job.frame?.remove();
  job.finish();
}

/** 自動更新がオンで、今の中身のサムネイルがまだなければ撮る。撮り終わる（かあきらめる）まで待てる */
export async function ensureCover() {
  const { key, code, coverAuto } = work();
  if (!key || !code.trim() || !coverAuto) return;
  const base = await baseOf(code);
  const now = work();
  if (now.key !== key || now.code !== code || !now.coverAuto || now.cover?.base === base) return;
  await shoot(base);
}

/** 今の作品を裏で遊んで、1枚撮る。撮れたかどうかは、終わってから cover を見る */
async function shoot(base: string) {
  const { key, code, coverInput: input } = work();
  if (shooting?.key === key && shooting.base === base && shooting.input === input)
    return shooting.done;

  stopShooting();
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  const job: Shooting = {
    key,
    base,
    input,
    code: "",
    assets: {},
    frame: null,
    timer: 0,
    done,
    finish,
  };
  shooting = job;
  setStudio({ shootingKey: key });
  try {
    job.code = guardLoops(code, parse);
    // オリジナル素材は渡さない（公開される画像なので、エンジンが代わりの絵で動かす）
    job.assets = await playAssets(code, { own: false });
  } catch (err) {
    console.error(err);
    if (shooting === job) stopShooting();
    return;
  }
  if (shooting !== job) return done;
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  // 透明にして、右端の 1px だけを画面に重ねる。display: none だと描かれず、
  // 画面の外に出しきると、Safari ではゲームが進まないので撮れない
  frame.className = "pointer-events-none fixed top-0 -left-[639px] h-90 w-160 opacity-0";
  frame.name = "cover";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.src = fresh("play.html");
  job.frame = frame;
  job.timer = setTimeout(stopShooting, GIVE_UP_MS);
  document.body.append(frame);
  return done;
}

window.addEventListener("message", (e) => {
  const job = shooting;
  const target = job?.frame?.contentWindow;
  if (!job || !target || e.source !== target) return;
  const msg = e.data || {};
  if (msg.source === "gg-play" && msg.type === "hello") {
    const { code, assets, input } = job;
    target.postMessage({ source: "gg-studio", type: "run", code, assets, capture: input }, "*");
  } else if (msg.source === "gg" && msg.type === "shot") {
    setCover(msg.image, job.base);
    stopShooting();
  } else if (msg.source === "gg" && msg.type === "error" && msg.code === 400) {
    stopShooting(); // 起動できなかった。途中で止まったときは、それまでの絵が届く
  }
});

// ---------------- 絵を替える ----------------

/** サムネイルを替える。画像は作品のコードが動く枠から届くので、決まった形のものだけを受け取る */
function setCover(image: string, base: string): boolean {
  if (!coverBytes(image)) return false;
  const { cover, coverPast } = work();
  const now = cover?.image;
  const fields: Partial<Draft> = { cover: { image, base } };
  if (now !== image) {
    // 替わる前の絵を、前の絵の列に残す。同じ絵は2つ並べない
    const past = coverPast.filter((p) => p !== image && p !== now);
    fields.coverPast = (now ? [now, ...past] : past).slice(0, PAST_MAX);
    fields.coverKept = false;
  }
  editDraft(fields);
  return true;
}

/** 遊んでいる画面から届いた1枚をサムネイルにする（「📷 サムネイルを撮る」） */
export async function setHandShot(image: string, code: string) {
  if (!image) return toast("ゲームが始まってから押してください");
  const { key } = work();
  const base = await baseOf(code);
  if (work().key !== key || work().coverAuto) return;
  if (setCover(image, base)) toast("サムネイルを替えました");
  else toast("うまく撮れませんでした。もう一度押してください", 4000, { warn: true });
}

/** 最後まで遊んだときに届く、終わる0.5秒前の場面。自動更新がオンなら、サムネイルにする */
export async function setPlayedShot(image: string, code: string) {
  const { key } = work();
  const base = await baseOf(code);
  const { code: codeNow, cover, lastSubmit } = work();
  // 前の版を遊んだときは替えない。提出したままの作品も、遊んだだけで「未提出の変更あり」にならないように替えない
  const same = (await baseOf(codeNow)) === base;
  const sent = lastSubmit?.codeHash === (await codeHash(codeNow + (cover?.image ?? "")));
  const now = work();
  if (now.key !== key || now.code !== codeNow) return;
  if (!same || sent || !now.coverAuto) return;
  if (setCover(image, base)) stopShooting(); // 裏で撮っている途中なら、もういらない
}

/** 前の絵に替える。自動で替わらないよう、自動更新はオフにする */
export function restoreCover(image: string) {
  const wasAuto = work().coverAuto;
  stopShooting();
  editDraft({ coverAuto: false });
  setCover(image, "");
  toast(wasAuto ? "サムネイルを替えて、自動更新をオフにしました" : "サムネイルを替えました");
}

/** 「撮り直す」: 自動更新がオフのときに、1回だけ裏で撮る */
export async function shootAgain() {
  const { key, code, cover } = work();
  const base = await baseOf(code);
  if (work().key !== key || work().coverAuto) return;
  await shoot(base);
  if (work().key !== key) return;
  if (work().cover !== cover) toast("サムネイルを替えました");
  else toast("うまく撮れませんでした", 4000, { warn: true });
}

// ---------------- 設定 ----------------

export async function setCoverAuto(coverAuto: boolean) {
  const { key, code } = work();
  if (!coverAuto) {
    stopShooting();
    editDraft({ coverAuto, coverKept: true });
    return;
  }
  const base = await baseOf(code);
  const { key: keyNow, cover, coverKept } = work();
  if (keyNow !== key) return;
  // オフのあいだに絵が変わっていなければ、そのまま残す。変わっていれば撮り直す
  editDraft({ coverAuto, cover: cover && { ...cover, base: coverKept ? base : "" } });
  if (cover && coverKept)
    toast("今のサムネイルはそのままです。次に新しいコードを貼ると、自動で替わります", 5000);
  ensureCover();
}

/** 裏で撮るときの動きを変える。自動更新がオンなら、その動きですぐ撮り直す */
export function setCoverInput(coverInput: Project["coverInput"]) {
  const { cover, coverAuto } = work();
  editDraft({ coverInput, cover: coverAuto && cover ? { ...cover, base: "" } : cover });
  ensureCover();
}

// ---------------- 保存してある・読み込んだ値を確かめる ----------------

type Cover = NonNullable<Project["cover"]>;

/** 使えなければ null */
export function readCover(cover?: Partial<Cover> | null): Cover | null {
  if (!cover?.image || !coverBytes(cover.image)) return null;
  return { image: cover.image, base: String(cover.base ?? "") };
}

/** 裏で撮るときの動き。知らない値は "random" */
export const readCoverInput = (input: unknown): Project["coverInput"] =>
  input === "none" ? "none" : "random";

/** 前の絵のうち、使えるもの */
export const readCoverPast = (past: unknown): string[] =>
  (Array.isArray(past) ? past : []).filter((image) => coverBytes(image)).slice(0, PAST_MAX);
