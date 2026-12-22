// 表紙（ギャラリーとタイトル画面に出る、遊んでいる場面の画像）。
// コードを貼ると、見えない枠の中で自動で遊んで3枚撮る（engine の capture.ts）。生徒は、その3枚か自分で撮ったものから選ぶ。
// 候補はこのページを開いているあいだだけ覚え、選んだ1枚だけを作品に保存する（draft.cover = { image, base }）。
import { parse } from "./acorn.js";
import { playAssets } from "./asset-state.js";
import { guardLoops } from "./loop-guard.js";
import { coverBytes, hideMeta, setMetaFields } from "./rules.js";
import { codeHash } from "./submit.js";
import { $, toast } from "./ui.js";

/** 自分で撮った候補を残す数 */
const HAND_MAX = 3;
/** 撮り終わらないときに、あきらめるまでの時間 */
const GIVE_UP_MS = 60 * 1000;

/** 作品の鍵 → 候補 { image, base, hand } の並び */
const candidates = new Map();
let shooting = null; // 今撮っている { key, base, frame, timer, shots }
let hooks = { work: () => ({}), changed: () => {} };

/** ゲームの中身の印。作品ID・名前・説明などを直しただけなら変わらない */
export function coverBase(code) {
  return codeHash(hideMeta(setMetaFields(code, { gameId: "" })));
}

/** 選んだ表紙が、今とは違う中身のときに撮ったものか */
export async function coverIsOld(work) {
  return Boolean(work.cover) && work.cover.base !== (await coverBase(work.code));
}

const listOf = (key) => candidates.get(key) ?? [];

/** 撮るのをやめる（作品を切り替えたとき・新しいコードを貼ったとき） */
export function stopShooting() {
  if (!shooting) return;
  clearTimeout(shooting.timer);
  shooting.frame?.remove();
  shooting = null;
}

/** 候補を裏で3枚撮る。撮っている途中にもう一度呼ぶと、新しいほうだけを撮る。失敗しても知らせない */
export async function shootCovers() {
  stopShooting();
  const { key, code } = hooks.work();
  if (!key || !code.trim()) return;
  const job = { key, base: "", frame: null, timer: 0, shots: 0 };
  shooting = job;
  renderCovers();
  job.base = await coverBase(code);
  // オリジナル素材は渡さない（公開される画像なので、エンジンが代わりの絵で動かす）
  job.assets = await playAssets(code, { own: false });
  if (shooting !== job) return;
  job.code = guardLoops(code, parse);
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.className = "cover-frame";
  frame.name = "cover";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.src = "play.html" + new URL(import.meta.url).search;
  job.frame = frame;
  job.timer = setTimeout(done, GIVE_UP_MS);
  document.body.append(frame);
}

function done() {
  stopShooting();
  renderCovers();
}

/** 候補を足す。画像は作品のコードが動く枠から届くので、決まった形のものだけを受け取る */
function add(key, shot) {
  if (!coverBytes(shot.image)) return false;
  // 動きのない作品では、まったく同じ絵になることがある
  if (listOf(key).some((s) => s.image === shot.image)) return true;
  let list = [...listOf(key), shot];
  if (shot.hand) {
    const hands = list.filter((s) => s.hand).slice(-HAND_MAX);
    list = list.filter((s) => !s.hand || hands.includes(s));
  }
  candidates.set(key, list);
  renderCovers();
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
  } else if (msg.source === "gg-play" && msg.type === "loop") {
    done();
  } else if (msg.source === "gg" && msg.type === "shot" && job.shots < 3) {
    // 前に自動で撮ったものは、新しい1枚目が届いたときに外す
    if (!job.shots++)
      candidates.set(
        job.key,
        listOf(job.key).filter((s) => s.hand),
      );
    add(job.key, { image: String(msg.image), base: job.base, hand: false });
  } else if (msg.source === "gg" && msg.type === "error") {
    done();
  } else if (msg.source === "gg" && msg.type === "shots-done") {
    done();
  }
});

/** 遊んでいる画面から届いた1枚を、候補に足す（「📷 表紙を撮る」） */
export async function addHandShot(image, code) {
  const { key } = hooks.work();
  if (!image) return toast("ゲームが始まってから押してください");
  const base = await coverBase(code);
  if (add(key, { image: String(image), base, hand: true }))
    toast("表紙の候補に入れました。「サムネイル」のタブで選べます");
  else toast("うまく撮れませんでした。もう一度押してください", 4000, { warn: true });
}

/** 今の中身で撮った候補がなければ、撮り始める */
export async function ensureCovers() {
  const { key, code } = hooks.work();
  if (!key || !code.trim()) return;
  const base = await coverBase(code);
  if (shooting?.key === key || listOf(key).some((s) => s.base === base)) return;
  shootCovers();
}

/** 候補を選ぶ */
function choose(shot) {
  const work = hooks.work();
  work.cover = { image: shot.image, base: shot.base };
  hooks.changed();
  renderCovers();
}

/** 候補の並びを出す場所（サムネイルのタブと、提出の確認画面） */
const places = new Set();

/** 候補の並び。押すと表紙になる。撮れたものから順に増える */
function fillList(box) {
  const { key, cover } = hooks.work();
  // 自動で撮ったもの（いちばん新しい中身のもの）を先に並べる
  // 撮り直しているあいだは、前に自動で撮ったものを外して「撮影中」を出す
  const job = shooting?.key === key ? shooting : null;
  const shots = listOf(key)
    .filter((s) => !job || s.hand || job.shots || s.image === cover?.image)
    .sort((a, b) => a.hand - b.hand);
  // 前に選んだ表紙は、候補が入れ替わっても先頭に残す
  if (cover && !shots.some((s) => s.image === cover.image)) shots.unshift(cover);
  const buttons = shots.map((shot, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cover-pick";
    button.setAttribute("aria-pressed", String(shot.image === cover?.image));
    const img = document.createElement("img");
    img.src = shot.image;
    img.alt = `候補 ${i + 1}`;
    button.append(img);
    button.addEventListener("click", () => {
      choose(shot);
      box.children[i]?.focus();
    });
    return button;
  });
  if (job) {
    for (let i = job.shots; i < 3; i++) {
      const wait = document.createElement("span");
      wait.className = "cover-wait";
      wait.textContent = "撮影中…";
      buttons.push(wait);
    }
  }
  box.replaceChildren(...buttons);
}

/** 提出の確認画面などに置く、候補の並びを作る */
export function coverPicker() {
  const box = document.createElement("div");
  box.className = "cover-list";
  places.add(box);
  fillList(box);
  return box;
}

/** サムネイルのタブと、開いている確認画面の表紙を出し直す */
export async function renderCovers() {
  for (const box of places) {
    if (box.isConnected) fillList(box);
    else places.delete(box);
  }
  const work = hooks.work();
  $("covers").hidden = !work.code?.trim();
  if ($("covers").hidden) return;
  fillList($("cover-list"));
  $("cover-again").disabled = shooting?.key === work.key;
  $("thumb-preview").style.setProperty(
    "--cover",
    work.cover ? `url("${work.cover.image}")` : "none",
  );
  $("thumb-preview").classList.toggle("has-cover", Boolean(work.cover));
  const old = await coverIsOld(work);
  if (work !== hooks.work()) return;
  $("cover-note").textContent = !work.cover
    ? "まだ選んでいません。気に入った場面を押してください。選ばなければ、提出したときに自動で決まります。"
    : old
      ? "今の表紙は、前のバージョンで撮ったものです。"
      : "";
}

/**
 * @param {{ work: () => { key: string, code: string, cover: { image: string, base: string } | null },
 *   changed: () => void, play: () => void, shot: () => void }} o
 */
export function initCovers(o) {
  hooks = o;
  $("cover-again").addEventListener("click", shootCovers);
  $("cover-play").addEventListener("click", o.play);
  $("cover-shot").addEventListener("click", o.shot);
}

/** 保存してある・読み込んだ表紙を確かめる。使えなければ null */
export function readCover(cover) {
  if (!cover || !coverBytes(cover.image)) return null;
  return { image: cover.image, base: String(cover.base ?? "") };
}
