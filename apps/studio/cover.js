// サムネイルの絵（ギャラリーとタイトル画面に出る、遊んでいる場面の画像）。
// 自動更新がオンのあいだは、コードを貼るたびに見えない枠の中で適当に遊び、終わる0.5秒前を1枚撮る（engine の capture.ts）。
// オフにすると今の絵で固定され、遊びながら自分で撮れる。
// 作品には draft.cover = { image, base } と draft.coverAuto を保存する。
import { parse } from "./acorn.js";
import { playAssets } from "./asset-state.js";
import { guardLoops } from "./loop-guard.js";
import { coverBytes, hideMeta, setMetaFields } from "./rules.js";
import { codeHash } from "./submit.js";
import { $, ask, toast } from "./ui.js";

/** 撮り終わらないときに、あきらめるまでの時間 */
const GIVE_UP_MS = 60 * 1000;

let shooting = null; // 今撮っている { key, base, code, assets, frame, timer, done, finish }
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
  const { key, code, cover, coverAuto } = hooks.work();
  if (!key || !code.trim() || !coverAuto) return;
  const base = await baseOf(code);
  if (cover?.base === base || hooks.work().key !== key) return;
  if (shooting?.key === key && shooting.base === base) return shooting.done;

  stopShooting();
  const job = { key, base, code: "", assets: {}, frame: null, timer: 0 };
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
    const { code, assets } = job;
    job.frame.contentWindow.postMessage(
      { source: "gg-studio", type: "run", code, assets, capture: true },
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
  const { key, code, cover, coverAuto } = hooks.work();
  $("covers").hidden = !code?.trim();
  $("cover-auto").checked = coverAuto;
  $("cover-play").hidden = coverAuto;
  $("cover-shot").hidden = coverAuto;
  $("cover-image").hidden = !cover;
  if (cover) $("cover-image").src = cover.image;
  $("cover-note").textContent = shooting?.key === key ? "撮影中…" : "";
  $("thumb-preview").style.setProperty("--cover", cover ? `url("${cover.image}")` : "none");
  $("thumb-preview").classList.toggle("has-cover", Boolean(cover));
}

/** 自動更新をオンにすると今の絵がなくなることを、先に確かめる */
async function askDiscard() {
  const c = await ask(
    "自動更新をオンにすると、今のサムネイル画像は破棄されます。\n新しく自動で撮ったものに替わり、元に戻せません。",
    [
      { label: "オンにする", value: "on", primary: true },
      { label: "やめる", value: "cancel" },
    ],
  );
  return c === "on";
}

/**
 * @param {{ work: () => { key: string, code: string, cover: { image: string, base: string } | null, coverAuto: boolean },
 *   changed: () => void, play: () => void, shot: () => void }} o
 */
export function initCover(o) {
  hooks = o;
  $("cover-auto").addEventListener("change", async (e) => {
    const work = hooks.work();
    const auto = e.target.checked;
    if (auto && work.cover && !(await askDiscard())) {
      renderCover(); // チェックを外した状態に戻す
      return;
    }
    if (hooks.work() !== work) return;
    work.coverAuto = auto;
    // 自分で撮った絵が今の中身のものでも、撮り直す
    if (auto && work.cover) work.cover = { ...work.cover, base: "" };
    hooks.changed();
    if (auto) ensureCover();
    else stopShooting();
    renderCover();
  });
  $("cover-play").addEventListener("click", o.play);
  $("cover-shot").addEventListener("click", o.shot);
}

/** 保存してある・読み込んだサムネイルを確かめる。使えなければ null */
export function readCover(cover) {
  if (!cover || !coverBytes(cover.image)) return null;
  return { image: cover.image, base: String(cover.base ?? "") };
}
