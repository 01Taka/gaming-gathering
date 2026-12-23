// サムネイルの絵（ギャラリーとタイトル画面に出る、遊んでいる場面の画像）。
// 自動更新がオンのあいだは、コードを貼るたびに見えない枠の中で適当に遊び、終わる0.5秒前を1枚撮る（engine の capture.ts）。
// オフにすると今の絵で固定され、遊びながら自分で撮れる。
// 作品に保存するもの:
//   cover = { image, base }  今の絵と、撮ったときのゲームの中身の印
//   coverAuto                自動更新がオンか
//   coverInput               裏で撮るときの動き。"random"（適当に押す）か "none"（何も押さない）
//   coverKept                自動更新をオフにしたときのゲームの中身の印。オンに戻しても、同じ中身なら今の絵を残す
import { parse } from "./acorn.js";
import { playAssets } from "./asset-state.js";
import { guardLoops } from "./loop-guard.js";
import { coverBytes, hideMeta, setMetaFields } from "./rules.js";
import { codeHash } from "./submit.js";
import { $, ask, toast } from "./ui.js";

/** 撮り終わらないときに、あきらめるまでの時間 */
const GIVE_UP_MS = 60 * 1000;

let shooting = null; // 今撮っている { key, base, input, code, assets, frame, timer, done, finish }
let hooks = { work: () => ({}), changed: () => {} };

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
  const work = hooks.work();
  const { key, code } = work;
  if (!key || !code.trim() || !work.coverAuto) return;
  const base = await baseOf(code);
  if (work.cover?.base === base || hooks.work() !== work) return;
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
  frame.src = "play.html" + new URL(import.meta.url).search;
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
  hooks.work().cover = { image, base };
  hooks.changed();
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
    if (setCover(msg.image, job.base)) hooks.work().coverKept = "";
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
  const { key, code, cover, coverAuto, coverInput } = hooks.work();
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
}

/** 自分で残した絵が、自動で撮ったものに替わることを、先に確かめる */
async function askDiscard(what, yes) {
  const c = await ask(
    `${what}と、今のサムネイル画像は破棄されます。\n新しく自動で撮ったものに替わり、元に戻せません。`,
    [
      { label: yes, value: "on", primary: true },
      { label: "やめる", value: "cancel" },
    ],
  );
  return c === "on";
}

async function switchAuto(auto) {
  const work = hooks.work();
  const base = await baseOf(work.code);
  if (hooks.work() !== work) return;
  if (!auto) {
    // 撮り終わる前にオフにしたときは、今の絵は前の中身のものなので、残す印を付けない
    work.coverKept = work.cover?.base === base ? base : "";
    stopShooting();
  } else if (work.cover && work.coverKept === base) {
    work.cover = { ...work.cover, base };
    toast("今のサムネイルはそのままです。次に新しいコードを貼ると、自動で替わります", 5000);
  } else if (work.cover) {
    const ok = await askDiscard("自動更新をオンにする", "オンにする");
    if (!ok || hooks.work() !== work) return renderCover(); // チェックを外した状態に戻す
    work.cover = { ...work.cover, base: "" }; // 今の中身を撮った絵でも、撮り直す
  }
  work.coverAuto = auto;
  hooks.changed();
  ensureCover();
  renderCover();
}

/** 裏で撮るときの動きを変える。自動更新がオンなら、その動きですぐ撮り直す */
async function switchInput(input) {
  const work = hooks.work();
  if (work.coverAuto && work.cover && work.coverKept) {
    const ok = await askDiscard("動きを変える", "変える");
    if (!ok || hooks.work() !== work) return renderCover();
  }
  work.coverInput = readCoverInput(input);
  if (work.coverAuto && work.cover) work.cover = { ...work.cover, base: "" };
  hooks.changed();
  ensureCover();
  renderCover();
}

/** 「撮り直す」: 自動更新がオフのときに、1回だけ裏で撮る */
async function shootAgain() {
  const work = hooks.work();
  const before = work.cover;
  const base = await baseOf(work.code);
  if (hooks.work() !== work || work.coverAuto) return;
  await shoot(base);
  if (hooks.work() !== work) return;
  if (work.cover !== before) toast("サムネイルを替えました");
  else toast("うまく撮れませんでした", 4000, { warn: true });
}

/**
 * @param {{ work: () => { key: string, code: string, cover: { image: string, base: string } | null, coverAuto: boolean, coverInput: string, coverKept: string },
 *   changed: () => void, play: () => void, shot: () => void }} o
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
