// サムネイルの絵（ギャラリーとタイトル画面に出る、遊んでいる場面の画像）。
// 「自動で撮る」がオンのあいだは、遊び終わる0.5秒前か、途中で閉じたときの場面が、ゲームから届く（engine の capture.ts）。
// 最初の1枚はそのままサムネイルになり、2枚目からは候補に足すだけ。候補は新しい6枚まで残り、ピン留めした絵は消えない。
// オフのあいだは、遊びながら自分で撮るか、見えない枠の中で適当に遊ばせて撮り直す。作品に保存するものは db.ts の Project
import { parse } from "acorn";

import {
  coverBytes,
  guardLoops,
  hideMeta,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { playAssets } from "./asset-state.ts";
import type { Project } from "./db.ts";
import { editDraft, getStudio, setStudio } from "./state.ts";
import { fresh, toast } from "./ui.ts";

/** 撮り終わらないときに、あきらめるまでの時間 */
const GIVE_UP_MS = 60 * 1000;
/** 残しておく候補の数 */
export const PAST_MAX = 6;
/** ピン留めできる数。候補の数には入れない */
export const PINS_MAX = 3;

const work = () => getStudio().draft;

/** ゲームの中身。作品ID・名前・説明などを直しただけなら変わらない */
const bodyOf = (code: string) => hideMeta(setMetaFields(code, { gameId: "" }));

// ---------------- 撮り直す（裏で撮る） ----------------

/** 裏で撮っているところ */
type Shooting = {
  code: string;
  assets: Record<string, string>;
  frame: HTMLIFrameElement | null;
  timer: number;
  /** 撮り終わったか、やめたとき */
  done: Promise<void>;
  finish: () => void;
};
let shooting: Shooting | null = null;

/** 撮るのをやめる（作品を切り替えたとき・新しいコードを貼ったとき） */
export function stopShooting() {
  const job = shooting;
  if (!job) return;
  shooting = null;
  setStudio({ shootingKey: "" });
  clearTimeout(job.timer);
  job.frame?.remove();
  job.finish();
}

/** 今の作品を裏で遊んで、1枚撮る。撮れたかどうかは、終わってから cover を見る */
async function shoot() {
  const { key, code } = work();
  stopShooting();
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  const job: Shooting = {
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
    const { code, assets } = job;
    const capture = work().coverInput;
    target.postMessage({ source: "gg-studio", type: "run", code, assets, capture }, "*");
  } else if (msg.source === "gg" && msg.type === "shot") {
    setCover(msg.image);
    stopShooting();
  } else if (msg.source === "gg" && msg.type === "error" && msg.code === 400) {
    stopShooting(); // 起動できなかった。途中で止まったときは、それまでの絵が届く
  }
});

// ---------------- 絵を替える ----------------

/** 候補に1枚足す。今のサムネイルが候補の中にあれば先頭のままにし、その次に入れる。あふれたら古いものから消える */
function withShot(image: string, coverPast: string[], now?: string): string[] {
  const rest = coverPast.filter((p) => p !== image);
  const kept = now && now !== image && rest[0] === now ? rest.splice(0, 1) : [];
  return [...kept, image, ...rest].slice(0, PAST_MAX);
}

/** サムネイルを替える。候補の絵は先頭に移し、ピン留めの絵は場所を変えない */
function setCover(image: string) {
  // 画像は作品のコードが動く枠から届くので、決まった形のものだけを受け取る
  if (!coverBytes(image)) return false;
  const { coverPast, coverPins } = work();
  editDraft({
    cover: { image },
    ...(!coverPins.includes(image) && { coverPast: withShot(image, coverPast) }),
  });
  return true;
}

/** 遊んだ場面が届いた。まだサムネイルがなければそれにし、あれば候補に足す。どちらも「サムネイル」のタブに印を付ける */
export function addPlayedShot(image: string, code: string) {
  const { code: codeNow, cover, coverAuto, coverPast, coverPins } = work();
  // 前の版を遊んだときは、今の作品の場面ではないので足さない
  if (!coverAuto || !coverBytes(image) || bodyOf(code) !== bodyOf(codeNow)) return;
  if ([...coverPast, ...coverPins].includes(image)) return;
  if (cover) editDraft({ coverPast: withShot(image, coverPast, cover.image) });
  else setCover(image);
  if (getStudio().view !== "thumb") editDraft({ coverNew: true });
}

/** 遊んでいる画面から届いた1枚をサムネイルにする（「📷 サムネイルを撮る」） */
export function setHandShot(image: string) {
  if (!image) return toast("ゲームが始まってから押してください");
  if (work().coverAuto) return;
  if (setCover(image)) toast("サムネイルを替えました");
  else toast("うまく撮れませんでした。もう一度押してください", 4000, { warn: true });
}

/** 候補やピン留めの絵を、サムネイルにする */
export function chooseCover(image: string) {
  stopShooting();
  setCover(image);
}

/** ピン留めする・外す。外した絵は、新しい候補として戻る */
export function togglePin(image: string) {
  const { cover, coverPast, coverPins } = work();
  if (coverPins.includes(image))
    editDraft({
      coverPins: coverPins.filter((p) => p !== image),
      coverPast: withShot(image, coverPast, cover?.image),
    });
  else if (coverPins.length < PINS_MAX)
    editDraft({
      coverPins: [...coverPins, image],
      coverPast: coverPast.filter((p) => p !== image),
    });
}

/** 「撮り直す」: 「自動で撮る」がオフのときに、1回だけ裏で撮る */
export async function shootAgain() {
  const { key, cover } = work();
  await shoot();
  if (work().key !== key) return;
  if (work().cover !== cover) toast("サムネイルを替えました");
  else toast("うまく撮れませんでした", 4000, { warn: true });
}

// ---------------- 保存してある・読み込んだ値を確かめる ----------------

/** 裏で撮るときの動き。知らない値は "random" */
export const readCoverInput = (input: unknown): Project["coverInput"] =>
  input === "none" ? "none" : "random";

const usable = (images: unknown): string[] =>
  (Array.isArray(images) ? images : []).filter((image) => coverBytes(image));

/** 今のサムネイル・候補・ピン留め。今のサムネイルは、必ずどちらかの列に入れる */
export function readCovers(p: Partial<Project>) {
  const cover = coverBytes(p.cover?.image) ? { image: p.cover!.image } : null;
  const coverPins = usable(p.coverPins).slice(0, PINS_MAX);
  const past = usable(p.coverPast);
  const coverPast =
    cover && !coverPins.includes(cover.image)
      ? withShot(cover.image, past)
      : past.slice(0, PAST_MAX);
  return { cover, coverPast, coverPins };
}
