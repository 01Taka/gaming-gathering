// サムネイルの絵（ギャラリーとタイトル画面に出る、遊んでいる場面の画像）。
// 自動更新がオンのあいだは、コードを貼るたびに見えない枠の中で適当に遊び、終わる0.5秒前を1枚撮る（engine の capture.ts）。
// オフにすると今の絵で固定され、遊びながら自分で撮れる。
// 作品に保存するもの:
//   cover = { image, base }  今の絵と、撮ったときのゲームの中身の印
//   coverAuto                自動更新がオンか
//   coverInput               裏で撮るときの動き。"random"（適当に押す）か "none"（何も押さない）
//   coverKept                自動更新をオフにしてから、絵が一度も変わっていないか。そのままオンに戻したら、撮り直さない
//   coverPast = [image, …]   前の絵。新しい順に PAST_MAX 枚まで
import { parse } from "acorn";
import { playAssets } from "./asset-state.js";
import {
  coverBytes,
  guardLoops,
  hideMeta,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { codeHash } from "./submit.js";
import { $, fresh, toast } from "./ui.js";

/** 撮り終わらないときに、あきらめるまでの時間 */
const GIVE_UP_MS = 60 * 1000;
/** 残しておく前の絵の数。サムネイルのタブに横1列で並ぶ数 */
const PAST_MAX = 5;

let shooting = null; // 今撮っている { key, base, input, code, assets, frame, timer, done, finish }
let hooks = { work: () => ({}), change: () => {} };

/** ゲームの中身の印。作品ID・名前・説明などを直しただけなら変わらない */
const baseOf = (code) => codeHash(hideMeta(setMetaFields(code, { gameId: "" })));

/** 撮るのをやめる（作品を切り替えたとき・新しいコードを貼ったとき・自動更新をオフにしたとき） */
export function stopShooting() {
  const job = shooting;
  if (!job) return;
  shooting = null;
  clearTimeout(job.timer);
  job.frame?.remove();
  job.finish();
}

/** 自動更新がオンで、今の中身のサムネイルがまだなければ撮る。撮り終わる（かあきらめる）まで待てる */
export async function ensureCover() {
  const { key, code, coverAuto } = hooks.work();
  if (!key || !code.trim() || !coverAuto) return;
  const base = await baseOf(code);
  const now = hooks.work();
  if (now.key !== key || now.code !== code || !now.coverAuto || now.cover?.base === base) return;
  return shoot(base);
}

/** 今の作品を裏で遊んで、1枚撮る。撮れたかどうかは、終わってから cover を見る */
async function shoot(base) {
  const { key, code, coverInput: input } = hooks.work();
  if (shooting?.key === key && shooting.base === base && shooting.input === input)
    return shooting.done;

  stopShooting();
  const job = { key, base, input, code: "", assets: {}, frame: null, timer: 0 };
  job.done = new Promise((resolve) => (job.finish = resolve));
  shooting = job;
  renderCover();
  try {
    job.code = guardLoops(code, parse);
    // オリジナル素材は渡さない（公開される画像なので、エンジンが代わりの絵で動かす）
    job.assets = await playAssets(code, { own: false });
  } catch (err) {
    console.error(err);
    if (shooting === job) end();
    return;
  }
  if (shooting !== job) return job.done;
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.className = "cover-frame";
  frame.name = "cover";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.src = fresh("play.html");
  job.frame = frame;
  job.timer = setTimeout(end, GIVE_UP_MS);
  document.body.append(frame);
  return job.done;
}

function end() {
  stopShooting();
  renderCover();
}

/** サムネイルを替える。画像は作品のコードが動く枠から届くので、決まった形のものだけを受け取る */
function setCover(image, base) {
  if (!coverBytes(image)) return false;
  const { cover, coverPast } = hooks.work();
  const now = cover?.image;
  const fields = { cover: { image, base } };
  if (now !== image) {
    // 替わる前の絵を、前の絵の列に残す。同じ絵は2つ並べない
    const past = coverPast.filter((p) => p !== image && p !== now);
    fields.coverPast = (now ? [now, ...past] : past).slice(0, PAST_MAX);
    fields.coverKept = false;
  }
  hooks.change(fields);
  return true;
}

window.addEventListener("message", (e) => {
  const job = shooting;
  if (!job?.frame || e.source !== job.frame.contentWindow) return;
  const msg = e.data || {};
  if (msg.source === "gg-play" && msg.type === "hello") {
    const { code, assets, input } = job;
    job.frame.contentWindow.postMessage(
      { source: "gg-studio", type: "run", code, assets, capture: input },
      "*",
    );
  } else if (msg.source === "gg" && msg.type === "shot") {
    setCover(msg.image, job.base);
    end();
  } else if (msg.source === "gg" && msg.type === "error" && msg.code === 400) {
    end(); // 起動できなかった。途中で止まったときは、それまでの絵が届く
  }
});

/** 遊んでいる画面から届いた1枚をサムネイルにする（「📷 サムネイルを撮る」） */
export async function setHandShot(image, code) {
  if (!image) return toast("ゲームが始まってから押してください");
  const { key } = hooks.work();
  const base = await baseOf(code);
  if (hooks.work().key !== key || hooks.work().coverAuto) return;
  if (setCover(image, base)) toast("サムネイルを替えました");
  else toast("うまく撮れませんでした。もう一度押してください", 4000, { warn: true });
  renderCover();
}

/** サムネイルのタブと、ゲームの画面のボタンを今の作品に合わせる */
export function renderCover() {
  const { key, code, cover, coverAuto, coverInput, coverPast } = hooks.work();
  const busy = shooting?.key === key;
  $("covers").hidden = !code?.trim();
  $("cover-auto").checked = coverAuto;
  $("cover-input").value = coverInput;
  // 自動更新がオンのあいだは、自分では撮れない
  for (const id of ["cover-play", "cover-again", "cover-shot"]) {
    $(id).disabled = coverAuto || (id === "cover-again" && busy);
    $(id).title = coverAuto ? "「サムネイルを自動で更新する」をオフにすると使えます" : "";
  }
  $("cover-image").hidden = !cover;
  if (cover) $("cover-image").src = cover.image;
  $("cover-note").textContent = busy ? "撮影中…" : "";
  $("thumb-preview").style.setProperty("--cover", cover ? `url("${cover.image}")` : "none");
  $("thumb-preview").classList.toggle("has-cover", Boolean(cover));
  renderPast(coverPast ?? []);
}

function renderPast(images) {
  $("cover-past").hidden = !images.length;
  $("cover-past-list").replaceChildren(
    ...images.map((image, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.title = "このサムネイルに替える";
      const img = document.createElement("img");
      img.src = image;
      img.alt = `前のサムネイル ${i + 1}`;
      button.append(img);
      button.addEventListener("click", () => usePast(image));
      return button;
    }),
  );
}

/** 前の絵に替える。自動で替わらないよう、自動更新はオフにする */
function usePast(image) {
  const wasAuto = hooks.work().coverAuto;
  stopShooting();
  hooks.change({ coverAuto: false });
  setCover(image, "");
  toast(wasAuto ? "サムネイルを替えて、自動更新をオフにしました" : "サムネイルを替えました");
  renderCover();
}

async function switchAuto(coverAuto) {
  const { key, code } = hooks.work();
  const base = await baseOf(code);
  const { key: keyNow, cover, coverKept } = hooks.work();
  if (keyNow !== key) return;
  if (!coverAuto) {
    stopShooting();
    hooks.change({ coverAuto, coverKept: true });
  } else if (cover) {
    // オフのあいだに絵が変わっていなければ、そのまま残す。変わっていれば撮り直す
    hooks.change({ coverAuto, cover: { ...cover, base: coverKept ? base : "" } });
    if (coverKept)
      toast("今のサムネイルはそのままです。次に新しいコードを貼ると、自動で替わります", 5000);
  } else hooks.change({ coverAuto });
  ensureCover();
  renderCover();
}

/** 裏で撮るときの動きを変える。自動更新がオンなら、その動きですぐ撮り直す */
function switchInput(input) {
  const { cover, coverAuto } = hooks.work();
  hooks.change({
    coverInput: readCoverInput(input),
    cover: coverAuto && cover ? { ...cover, base: "" } : cover,
  });
  ensureCover();
  renderCover();
}

/** 「撮り直す」: 自動更新がオフのときに、1回だけ裏で撮る */
async function shootAgain() {
  const { key, code, cover } = hooks.work();
  const base = await baseOf(code);
  if (hooks.work().key !== key || hooks.work().coverAuto) return;
  await shoot(base);
  if (hooks.work().key !== key) return;
  if (hooks.work().cover !== cover) toast("サムネイルを替えました");
  else toast("うまく撮れませんでした", 4000, { warn: true });
}

/**
 * change(値) は、今の作品の値を変えて保存する
 * @param {{ work: () => { key: string, code: string, cover: { image: string, base: string } | null, coverAuto: boolean, coverInput: string, coverKept: boolean, coverPast: string[] },
 *   change: (fields: object) => void, play: () => void, shot: () => void }} o
 */
export function initCover(o) {
  hooks = o;
  $("cover-auto").addEventListener("change", (e) => switchAuto(e.target.checked));
  $("cover-input").addEventListener("change", (e) => switchInput(e.target.value));
  $("cover-again").addEventListener("click", shootAgain);
  $("cover-play").addEventListener("click", o.play);
  $("cover-shot").addEventListener("click", o.shot);
}

/** 保存してある・読み込んだサムネイルを確かめる。使えなければ null */
export function readCover(cover) {
  if (!cover || !coverBytes(cover.image)) return null;
  return { image: cover.image, base: String(cover.base ?? "") };
}

/** 裏で撮るときの動き。知らない値は "random" */
export const readCoverInput = (input) => (input === "none" ? "none" : "random");

/** 保存してある・読み込んだ前の絵のうち、使えるもの */
export const readCoverPast = (past) =>
  (Array.isArray(past) ? past : []).filter((image) => coverBytes(image)).slice(0, PAST_MAX);
