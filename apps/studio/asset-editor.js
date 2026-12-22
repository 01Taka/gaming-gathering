// 素材エディタのトップ画面: この作品の素材と、変更をためてまとめて確定するところ。
// 計算は asset-work.js、素材を選ぶモーダルは asset-picker.js
import {
  assetName,
  describeAsset,
  importedText,
  lib,
  libDataUrl,
  libraryReady,
  ownById,
  promptName,
  refreshOwnAssets,
  standInOf,
} from "./asset-store.js";
import { assetRow, standInChip } from "./asset-rows.js";
import { initPicker, openPicker, renderPicker } from "./asset-picker.js";
import {
  addImport,
  addSwap,
  changesOf,
  confirmedAssets,
  importsOf,
  isImported,
  mergeSwaps,
  removeImport,
  undoneSwaps,
  usedAssets,
  withSwaps,
} from "./asset-work.js";
import { GENRES, libraryIdsIn, OWN_ID_RE, ownIdsIn, unknownLibraryIdsIn } from "./library.js";
import { assetChangesText, buildAssetSyncPrompt, swapsText } from "./prompts.js";
import { hideAssets, LIMITS, readAssets, readMeta, setAssets } from "./rules.js";
import { deleteOwnAsset } from "./store.js";
import { $, ask, copyText, makeButton, makeText, toast } from "./ui.js";

/**
 * 制作ページ本体とのつなぎ
 *   work(): 今の作品（code, library, swaps, assetTold, knownAssets を読み書きする）
 *   works(): 全作品 / applyCode(code): コードを書きかえる / saved(): 保存する
 *   committed(): 確定したとき / rendered(): 描き直したとき
 */
let host = null;

/** まだ確定していない変更をした状態。なければ null。確定するまで、コードも作品のデータも変えない */
let pending = null;

const hasCode = () => Boolean(host.work().code.trim());
const confirmed = () => confirmedAssets(host.work(), lib);
const state = () => pending ?? confirmed();
/** ファイルを消したオリジナル素材は、コードで使っているときだけ数える */
const exists = (id, used) => !OWN_ID_RE.test(id) || Boolean(ownById(id)) || used.has(id);

// ---------------- 変更をためる ----------------

/** 変更を1つためる。元どおりになったら、変更はなかったことにする */
function stage(change) {
  if (!hasCode()) {
    toast("先に「新しく作る」でゲームを作ってください", 4000, { warn: true });
    return;
  }
  const next = change(state());
  pending = changesOf(confirmed(), next).count ? next : null;
  renderAssets();
}

function importAsset(id) {
  const own = Object.keys(withSwaps(state()).standIns).filter((o) => ownById(o));
  if (OWN_ID_RE.test(id) && own.length >= LIMITS.assetCount) {
    alert(`1つの作品に取り込めるオリジナル素材は ${LIMITS.assetCount} 個までです`);
    return false;
  }
  stage((s) => addImport(s, id));
  return true;
}

/** ためた変更の説明（1件につき1行） */
function changeLines() {
  if (!pending) return [];
  const { added, removed, standIns, swaps } = changesOf(confirmed(), pending);
  const now = withSwaps(pending);
  const swapped = new Set(swaps.map((s) => s.to));
  const standIn = (id) => `代わりは${standInOf(id, now.standIns[id]).text}`;
  return [
    ...added
      .filter((id) => !swapped.has(id))
      .map((id) => `${assetName(id)}を取り込む${now.standIns[id] ? `（${standIn(id)}）` : ""}`),
    ...removed.map((id) => `${assetName(id)}の取り込みをやめる`),
    ...standIns.map((id) => `${assetName(id)}の${standIn(id)}`),
    ...swaps.map((s) => `${assetName(s.from)}を${swapLabel(s)}`),
  ];
}

const swapLabel = ({ to, where }) =>
  `${assetName(to)}に入れ替える${where ? `（場面: ${where}）` : ""}`;

export const hasPendingAssets = () => pending !== null;

export function discardAssets() {
  pending = null;
  renderAssets();
}

/** ためた変更を作品に入れ、番号（assetVer）を1回だけ上げて、AI に送る文章をコピーする */
export function commitAssets() {
  if (!pending) return;
  const work = host.work();
  const before = confirmed();
  const used = usedAssets(work.code, lib).all;
  let now = withSwaps(pending);
  for (const id of Object.keys(now.standIns)) if (!exists(id, used)) now = removeImport(now, id);
  work.knownAssets ??= importsOf(before);
  work.library = now.library;
  work.swaps = mergeSwaps(work.swaps, now);
  pending = null;
  const ver = readAssets(work.code).ver + 1;
  host.applyCode(setAssets(work.code, { ver, standIns: now.standIns }));
  host.committed();
  renderAssets();
  const next = work.swaps.length
    ? "AI に送り、出てきたコードを貼り付けてください"
    : "AI に送ってください";
  copyText(assetSyncText(), "prompt").then(() =>
    toast(`確定して、文章をコピーしました。${next}`, 6000),
  );
}

/**
 * 確定していない変更があるまま、画面を離れてよいか聞く
 * @returns {Promise<"left" | "committed" | "stay">}
 */
export async function leaveAssets() {
  const lines = changeLines();
  if (!lines.length) return "left";
  const answer = await ask(
    `素材の変更が、まだ確定していません。\n${lines.map((c) => `・${c}`).join("\n")}`,
    [
      { value: "committed", label: "確定してAIへの文章をコピー", primary: true },
      { value: "left", label: "変更を捨てる" },
      { value: "stay", label: "戻る" },
    ],
  );
  if (answer === "committed") commitAssets();
  else if (answer === "left") discardAssets();
  return answer === "cancel" ? "stay" : answer;
}

// ---------------- トップ画面 ----------------

/** 素材エディタを描き直す */
export function renderAssets() {
  const work = host.work();
  const base = confirmed();
  const now = withSwaps(state());
  const used = usedAssets(work.code, lib);
  const ids = new Set([...importsOf(base), ...importsOf(now), ...used.builtin]);
  const list = $("work-assets");
  list.textContent = "";
  let count = 0;
  for (const [genre, { label }] of Object.entries(GENRES)) {
    const items = [...ids]
      .filter((id) => exists(id, used.all))
      .map(describeAsset)
      .filter((a) => a.genre === genre && (a.source !== "missing" || OWN_ID_RE.test(a.id)))
      .sort(
        (a, b) => used.all.has(b.id) - used.all.has(a.id) || a.name.localeCompare(b.name, "ja"),
      );
    if (!items.length) continue;
    count += items.length;
    const ul = document.createElement("ul");
    ul.className = "asset-list";
    ul.append(...items.map((item) => workRow(item, { base, now, used: used.all, work })));
    list.append(makeText("h3", `${label}（${items.length}）`), ul);
  }
  $("work-assets-empty").hidden = count > 0;
  $("work-assets-empty").textContent = hasCode()
    ? "この作品の素材は、まだありません。"
    : "作品ができると、使っている素材がここに並びます。";
  $("work-assets-total").textContent = count ? `（${count} 個）` : "";
  renderPending();
  renderPicker();
  host.rendered();
}

/** この作品の素材1つの行 */
function workRow(item, { base, now, used, work }) {
  const { id } = item;
  const inUse = used.has(id);
  const button = (text, onClick) => makeButton(text, onClick, { label: `${item.name}: ${text}` });
  const before = item.source === "builtin" || isImported(base, id);
  const after = item.source === "builtin" || isImported(now, id);
  const swaps = now.swaps.filter((s) => s.from === id);
  const buttons = [];
  if (!after) buttons.push(button("元に戻す", () => stage((s) => restoreImport(s, base, id))));
  else if (inUse) buttons.push(button("入れ替え", () => openPicker("swap", { id })));
  else if (!now.swaps.some((s) => s.to === id))
    buttons.push(button("取り込みをやめる", () => stage((s) => removeImport(s, id))));
  const li = assetRow(item, {
    meta: item.source === "builtin" ? "内蔵の音" : id,
    badge: !after ? "取り込みをやめる" : !before ? "取り込む" : inUse ? "使用中" : "未使用",
    buttons,
  });
  li.classList.toggle("staged", before !== after || swaps.length > 0);
  li.classList.toggle("removing", !after);
  if (after && OWN_ID_RE.test(id)) li.append(standInLine(id, base, now, button));
  for (const swap of swaps) {
    const line = document.createElement("div");
    line.className = "asset-line staged-line";
    line.append(
      makeText("span", `→ ${swapLabel(swap)}`),
      button("入れ替えをやめる", () =>
        stage((s) => ({ ...s, swaps: s.swaps.filter((o) => o !== swap) })),
      ),
    );
    li.append(line);
  }
  for (const swap of work.swaps.filter((s) => s.from === id))
    li.append(makeText("div", `AI の返事待ち: ${swapLabel(swap)}`, "asset-line meta"));
  return li;
}

/** 取り込みをやめる前の状態に戻す（代わりも元のまま） */
function restoreImport(s, base, id) {
  if (!OWN_ID_RE.test(id)) return addImport(s, id);
  return { ...s, standIns: { ...s.standIns, [id]: base.standIns[id] ?? null } };
}

/** オリジナル素材の行の下: 提出した作品での代わり */
function standInLine(id, base, now, button) {
  const value = now.standIns[id] ?? null;
  const result = standInOf(id, value);
  const line = document.createElement("div");
  line.className = "asset-line";
  const text = `提出すると: ${result.text}${result.kind ? "" : "（代わりを決めていません）"}`;
  line.append(
    standInChip(result),
    makeText("span", text),
    button("代わりを選ぶ", () => openPicker("standin", { id, value })),
  );
  const changed = Object.hasOwn(base.standIns, id) && base.standIns[id] !== value;
  line.classList.toggle("staged-line", changed);
  return line;
}

/** 「まだ確定していない変更 3 件」の欄 */
function renderPending() {
  const lines = changeLines();
  $("asset-pending").hidden = !lines.length;
  $("asset-pending-count").textContent = `まだ確定していない変更 ${lines.length} 件`;
  $("asset-pending-list").replaceChildren(...lines.map((text) => makeText("li", text)));
}

// ---------------- オリジナル素材の削除 ----------------

/** オリジナル素材を消す。使っている作品があれば、名前を出して確かめる */
async function deleteOwn(a) {
  const work = host.work();
  const users = host
    .works()
    .filter((p) => ownIdsOf(p.key === work.key ? work : p).includes(a.id))
    .map((p) => `・${readMeta(p.code).title || "（タイトルなし）"}`);
  const message = users.length
    ? `「${a.label}」は次の作品に取り込んであります。\n${users.join("\n")}\n\n削除すると、これらの作品では代わりの素材になります。元に戻せません。削除しますか？`
    : `「${a.label}」を削除しますか？ 元に戻せません。`;
  if (!confirm(message)) return;
  try {
    await deleteOwnAsset(a.id);
    await refreshOwnAssets();
  } catch (err) {
    console.error(err);
    alert("削除できませんでした。ページを再読み込みして、もう一度試してください");
    return;
  }
  if (pending) {
    const used = usedAssets(work.code, lib).all.has(a.id);
    const without = removeImport(pending, a.id);
    stage((s) => (used ? { ...s, swaps: without.swaps } : without));
  }
  renderAssets();
}

/** 作品のオリジナル素材の ID: コードで使っているものと、取り込んだもの（ファイルを消したものは、使っているときだけ） */
export function ownIdsOf(work) {
  const used = new Set(ownIdsIn(hideAssets(work.code)));
  const imported = Object.keys(readAssets(work.code).standIns);
  return [...new Set([...used, ...imported])].filter((id) => exists(id, used)).sort();
}

// ---------------- コードと素材 ----------------

/**
 * コードに出てきたライブラリの素材を、この作品に取り込む（AI が書いたので、番号は上げない）。
 * ライブラリにない素材ID（AI が作ってしまったもの）があれば知らせる
 */
export async function syncAssetsFromCode(code) {
  await libraryReady();
  if (lib.failed) return;
  const work = host.work();
  const have = new Set(work.library);
  const { library, own } = usedAssets(code, lib);
  const added = library.filter((id) => !have.has(id));
  if (added.length) {
    work.library = [...have, ...added];
    host.saved();
    const names = added.slice(0, 3).map(assetName).join("");
    const rest = added.length > 3 ? `ほか ${added.length - 3} 個` : "";
    toast(`コードで使われている素材を取り込みました: ${names}${rest}`);
  }
  renderAssets();
  const unknown = [...unknownLibraryIdsIn(code, lib), ...own.filter((id) => !ownById(id))];
  if (unknown.length) {
    toast(
      `素材一覧にない素材ID があります: ${unknown.join(", ")}。この音や画像は出ません。AI に「素材一覧にある素材IDだけを使って」と伝えてください`,
      8000,
      { warn: true },
    );
  }
}

/** ゲーム画面に渡す素材: 取り込んだライブラリの素材と、コードに出てくるライブラリ・オリジナルの素材 */
export async function playAssets(code) {
  await libraryReady();
  const assets = {};
  for (const id of new Set([...host.work().library, ...libraryIdsIn(code, lib)])) {
    const url = await libDataUrl(id);
    if (url) assets[id] = url;
  }
  for (const id of ownIdsIn(code)) {
    const a = ownById(id);
    if (a) assets[id] = a.dataUrl;
  }
  return assets;
}

/** 頼んだのに、貼り付けたコードに入っていない入れ替え */
export function undoneSwapNames(code) {
  return undoneSwaps(host.work().swaps, code, lib).map(
    (s) => `${assetName(s.from)}→${assetName(s.to)}`,
  );
}

/** 提出の前の確認に出す、オリジナル素材の項目 */
export function assetChecks() {
  const { code } = host.work();
  const { standIns } = readAssets(code);
  const items = [];
  let covered = 0;
  for (const id of usedAssets(code, lib).own) {
    const value = standIns[id] ?? null;
    const { kind, text } = standInOf(id, value);
    if (kind) {
      covered++;
      continue;
    }
    const why = value ? `代わりの「${value}」が使えない` : "代わりを決めていない";
    const after = text === "鳴らない" ? "鳴りません" : `${text}になります`;
    items.push({
      state: "warn",
      text: `オリジナル素材${assetName(id)}は、${why}ので、提出した作品では${after}（素材エディタで選べます）`,
    });
  }
  if (covered) {
    items.unshift({
      state: "ok",
      text: `オリジナル素材 ${covered} 個は、提出した作品では代わりの素材になります`,
    });
  }
  return items;
}

// ---------------- AI に送る文章 ----------------

/** 取り込んだ素材の一覧（なければ ""） */
export const importedAssetsText = () => importedText(importsOf(confirmed()));

const named = (id) => ({ id, name: promptName(id) });

/** 確定したのに、まだコードに入っていない入れ替え（なければ ""） */
export function pendingSwapsText() {
  return swapsText(
    host.work().swaps.map((s) => ({ from: named(s.from), to: named(s.to), where: s.where })),
  );
}

/** AI がまだ知らない、取り込みの変更 */
function untoldText() {
  const known = host.work().knownAssets;
  if (!known) return "";
  const now = importsOf(confirmed());
  return assetChangesText({
    added: now.filter((id) => !known.includes(id)).map(named),
    removed: known.filter((id) => !now.includes(id)).map(named),
  });
}

function assetSyncText({ blocked = false } = {}) {
  return buildAssetSyncPrompt(readAssets(host.work().code), {
    assetsText: importedAssetsText(),
    changesText: untoldText(),
    swapsText: pendingSwapsText(),
    blocked,
  });
}

export function copyAssetSync({ blocked = false } = {}) {
  copyText(assetSyncText({ blocked }), "prompt");
  assetsTold();
}

export function assetsUntold() {
  const work = host.work();
  return hasCode() && work.assetTold !== readAssets(work.code).ver;
}

/** 今の割り当てを AI に送った（送る文章に入れた） */
export function assetsTold() {
  const work = host.work();
  work.assetTold = readAssets(work.code).ver;
  work.knownAssets = null;
  host.saved();
  host.rendered();
}

// ---------------- 起動 ----------------

/** 作品を開いたとき。ためていた変更は捨てる */
export function resetAssets() {
  pending = null;
  renderAssets();
}

export function openImport() {
  openPicker("import");
}

/** @param {NonNullable<typeof host>} app */
export function initAssets(app) {
  host = app;
  initPicker({
    isImported: (id) => isImported(withSwaps(state()), id),
    onImport: importAsset,
    onSwap: (from, to, where) => {
      stage((s) => addSwap(s, { from, to, where }));
    },
    onStandIn: (id, value) => {
      stage((s) => ({ ...s, standIns: { ...s.standIns, [id]: value } }));
    },
    onDelete: deleteOwn,
    onEdit: renderAssets,
  });
  $("open-picker").addEventListener("click", openImport);
  $("asset-commit").addEventListener("click", commitAssets);
  $("asset-discard").addEventListener("click", discardAssets);
  $("asset-notice-sent").addEventListener("click", assetsTold);
  $("asset-notice-copy").addEventListener("click", () => copyAssetSync());
  window.addEventListener("beforeunload", (e) => {
    if (pending) e.preventDefault();
  });
}
