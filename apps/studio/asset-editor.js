// 素材エディタのトップ画面: この作品の素材と、「こうしたい」という変更（wishes）を扱うところ。
// 変更はコードに直接入れず、AI に頼む。貼り付けたコードが合うまで、違うところを目立たせる。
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
import { assetLine, copyButton, copyOnClick, iconButton } from "./asset-rows.js";
import { initPicker, openPicker, renderPicker } from "./asset-picker.js";
import {
  assetsInCode,
  countWishes,
  desiredAssets,
  dropWish,
  forgetAsset,
  importsOf,
  isImported,
  readWishes,
  takeCode,
  unmetWishes,
  usedAssets,
  wishImport,
  wishStandIn,
  wishSwap,
} from "./asset-work.js";
import { GENRES, libraryIdsIn, OWN_ID_RE, ownIdsIn, unknownLibraryIdsIn } from "./library.js";
import { buildAssetSyncPrompt, swapsText } from "./prompts.js";
import {
  defaultStandIn,
  hideAssets,
  hideImports,
  LIMITS,
  nullImagesIn,
  readAssets,
  readMeta,
  setAssets,
} from "./rules.js";
import { deleteOwnAsset } from "./store.js";
import { $, copyText, makeButton, makeText, toast } from "./ui.js";

/**
 * 制作ページ本体とのつなぎ
 *   work(): 今の作品（code を読み、wishes を読み書きする） / works(): 全作品
 *   saved(): 保存する / rendered(): 描き直したとき
 *   extra: 「ついでに頼みたいこと」 { get(), set(text), copied(text) }
 */
let host = null;

const hasCode = () => Boolean(host.work().code.trim());
/** ファイルを消したオリジナル素材は、コードで使っているときだけ数える */
const exists = (id, used) => !OWN_ID_RE.test(id) || Boolean(ownById(id)) || used.has(id);

/** コードに書いてある状態（使っていなくて、ファイルも消した素材は除く） */
function stateOf(code) {
  const base = assetsInCode(code, lib);
  const standIns = Object.entries(base.standIns).filter(([id]) => exists(id, base.used));
  return { ...base, standIns: Object.fromEntries(standIns) };
}

/** 今の状態: base = コード、wishes = まだコードに入っていない変更、now = 変更が全部入ったときの状態 */
function current() {
  const work = host.work();
  const base = stateOf(work.code);
  const wishes = unmetWishes(base, readWishes(work.wishes));
  return { base, wishes, now: desiredAssets(base, wishes) };
}

// ---------------- 変更を覚える ----------------

/** 変更を足したり、やめたりする。コードともう合っているものは覚えない */
function change(edit) {
  if (!hasCode()) {
    toast("先に「新しく作る」でゲームを作ってください", 4000, { warn: true });
    return;
  }
  const { base, wishes } = current();
  host.work().wishes = unmetWishes(base, edit(wishes));
  host.saved();
  renderAssets();
}

function importAsset(id) {
  const own = Object.keys(current().now.standIns).filter((o) => ownById(o));
  if (OWN_ID_RE.test(id) && own.length >= LIMITS.assetCount) {
    alert(`1つの作品に取り込めるオリジナル素材は ${LIMITS.assetCount} 個までです`);
    return false;
  }
  change((w) => wishImport(w, id, true));
  return true;
}

/** まだコードに入っていない変更の説明（1件につき1行） */
function changeLines({ wishes, now } = current()) {
  const incoming = Object.values(wishes.swaps);
  const standIn = (id) => `代わりは${standInOf(id, now.standIns[id]).text}`;
  return [
    ...Object.entries(wishes.imports).map(([id, wanted]) => {
      if (!wanted) return `${assetName(id)}の取り込みをやめる`;
      return `${assetName(id)}を取り込む${OWN_ID_RE.test(id) ? `（${standIn(id)}）` : ""}`;
    }),
    ...Object.keys(wishes.standIns)
      .filter((id) => !wishes.imports[id] && !incoming.includes(id))
      .map((id) => `${assetName(id)}の${standIn(id)}`),
    ...Object.entries(wishes.swaps).map(
      ([from, to]) => `${assetName(from)}を${assetName(to)}に入れ替える`,
    ),
  ];
}

/** まだコードに入っていない変更があるか */
export const hasWishes = () => hasCode() && countWishes(current().wishes) > 0;

// ---------------- トップ画面 ----------------

/** 素材エディタを描き直す */
export function renderAssets() {
  const state = current();
  const { base, wishes, now } = state;
  const { used } = base;
  const ids = new Set([...importsOf(base), ...importsOf(now), ...used]);
  // 入れ替えで使う素材は、入れ替える素材のカードの中に出す
  for (const to of Object.values(wishes.swaps)) if (!used.has(to)) ids.delete(to);
  for (const from of Object.keys(wishes.swaps)) ids.add(from);
  const list = $("work-assets");
  const count = listByGenre(list, ids, used, (item) => workCard(item, state));
  $("work-assets-empty").hidden = count > 0;
  $("work-assets-empty").textContent = hasCode()
    ? "この作品の素材は、まだありません。"
    : "作品ができると、使っている素材がここに並びます。";
  $("work-assets-total").textContent = count ? `（${count} 個）` : "";
  renderWishes(state);
  renderPicker();
  host.rendered();
}

/** 素材をジャンルごとに並べる（使っている素材が先）。並べた数を返す */
function listByGenre(box, ids, used, makeCard) {
  box.textContent = "";
  let count = 0;
  for (const [genre, { label }] of Object.entries(GENRES)) {
    const items = [...ids]
      .filter((id) => exists(id, used))
      .map(describeAsset)
      .filter((a) => a.genre === genre && (a.source !== "missing" || OWN_ID_RE.test(a.id)))
      .sort((a, b) => used.has(b.id) - used.has(a.id) || a.name.localeCompare(b.name, "ja"));
    if (!items.length) continue;
    count += items.length;
    const ul = document.createElement("ul");
    ul.className = "asset-list";
    ul.append(...items.map(makeCard));
    box.append(makeText("h3", `${label}（${items.length}）`), ul);
  }
  return count;
}

/**
 * 今のコードに取り込んである素材と代わりを、見るだけの形で並べる（「素材に関する依頼」で名前を確かめるため）。
 * 編集はできず、ID も出さない。並べた数を返す
 */
export function renderImported(box) {
  const { base } = current();
  return listByGenre(box, importsOf(base), base.used, (item) => {
    const card = document.createElement("li");
    card.className = "asset";
    card.dataset.id = item.id;
    const buttons = [copyButton(item)];
    card.append(assetLine(item, { meta: withoutId(item), buttons }));
    if (!OWN_ID_RE.test(item.id)) return card;
    // 代わりは、押したときだけ出す
    const { item: standIn } = standInOf(item.id, base.standIns[item.id]);
    const line = standInLine(standIn, {
      meta: withoutId(standIn),
      buttons: [copyButton(standIn)],
    });
    line.hidden = true;
    const toggle = makeButton("代わり ▾", () => {
      line.hidden = !line.hidden;
      toggle.textContent = line.hidden ? "代わり ▾" : "代わり ▴";
      toggle.setAttribute("aria-expanded", String(!line.hidden));
    });
    toggle.className = "toggle";
    toggle.setAttribute("aria-expanded", "false");
    card.firstChild.lastChild.before(toggle);
    card.append(line);
    return card;
  });
}

const withoutId = ({ id, meta }) => (meta === id ? "" : meta);

/** 今のコードに合わせるボタン（変更をやめる） */
function undoButton(name, kind, id, title = "やめて、今のコードに合わせる") {
  return iconButton("undo", title, `${name}: 元に戻す`, () => change((w) => dropWish(w, kind, id)));
}

/** この作品の素材1つのカード。入れ替えるときは、もとの素材の下に新しい素材を並べる */
function workCard(item, state) {
  const { base, wishes } = state;
  const { id, name } = item;
  const inUse = base.used.has(id);
  const removed = wishes.imports[id] === false;
  const to = wishes.swaps[id];

  let button;
  if (to) button = undoButton(name, "swaps", id);
  else if (removed) button = undoButton(name, "imports", id);
  else button = removeButton(item, inUse);
  const pick =
    inUse && !removed && !to
      ? { title: "入れ替える", onClick: () => openPicker("swap", { id }) }
      : undefined;

  const card = document.createElement("li");
  card.className = "asset";
  card.dataset.id = id;
  card.classList.toggle("staged", Boolean(to) || Object.hasOwn(wishes.imports, id));
  const part = assetPart(item, { pick, buttons: [button] });
  part.classList.toggle("off", removed || Boolean(to));
  if (!removed && !to) addStandIn(part, id, state);
  card.append(part);
  if (to) {
    const next = assetPart(describeAsset(to), {
      pick: { title: "選び直す", onClick: () => openPicker("swap", { id, value: to }) },
    });
    next.classList.add("swapped");
    next.prepend(makeText("div", "↓ 入れ替え", "swap-note"));
    addStandIn(next, to, state);
    card.append(next);
  }
  return card;
}

/** カードの中の、素材1つ分。ここを押すと、その素材の名前をコピーする */
function assetPart(item, options) {
  const part = document.createElement("div");
  part.className = "asset-part";
  part.dataset.part = item.id;
  part.append(assetLine(item, options));
  return copyOnClick(part, item);
}

/** 取り込みをやめるボタン。ゲームで使っている素材では押せない */
function removeButton(item, inUse) {
  const title = inUse ? "ゲームで使っているので、取り込みをやめられません" : "取り込みをやめる";
  const btn = iconButton("remove", title, `${item.name}: 取り込みをやめる`, () =>
    change((w) => wishImport(w, item.id, false)),
  );
  btn.disabled = inUse;
  return btn;
}

/** オリジナル素材の下に、提出した作品での代わりを出す */
function addStandIn(part, id, { base, wishes, now }) {
  if (!OWN_ID_RE.test(id)) return;
  const value = now.standIns[id] ?? defaultStandIn(id);
  const { item } = standInOf(id, value);
  const inCode = Object.hasOwn(base.standIns, id);
  const changed = inCode && Object.hasOwn(wishes.standIns, id);
  const title = changed
    ? `やめて、今のコードの代わり（${standInOf(id, base.standIns[id]).text}）に合わせる`
    : "";
  const line = standInLine(item, {
    pick: { title: "代わりを選ぶ", onClick: () => openPicker("standin", { id, value }) },
    buttons: changed
      ? [undoButton(`${describeAsset(id).name}の代わり`, "standIns", id, title)]
      : [],
  });
  line.classList.toggle("changed", changed);
  part.append(line);
}

function standInLine(item, options) {
  const line = assetLine(item, options);
  line.classList.add("stand-in");
  line.prepend(makeText("span", "代わり:", "stand-in-label"));
  return line;
}

/** 警告を開く・閉じるの文字。閉じていても、書いたお願いが文章に入ることが分かるようにする */
function renderToggle() {
  const asked = host.extra.get().trim() ? "（お願いあり）" : "";
  $("asset-pending-toggle").textContent = $("asset-pending-more").open
    ? "とじる ▴"
    : `くわしく${asked} ▾`;
}

/** 変更が残っているあいだの警告 */
export function renderWishes(state = current()) {
  const lines = changeLines(state);
  $("asset-pending").hidden = !hasCode() || !lines.length;
  $("asset-pending-count").textContent = `まだ入っていない変更（${lines.length} 件）`;
  $("asset-pending-list").replaceChildren(...lines.map((text) => makeText("li", text)));
  if ($("asset-extra") !== document.activeElement) $("asset-extra").value = host.extra.get();
  renderToggle();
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
  work.wishes = forgetAsset(readWishes(work.wishes), a.id);
  host.saved();
  renderAssets();
}

/** 作品のオリジナル素材の ID: 使っているもの・取り込んだもの・これから取り込むもの（ファイルを消したものは、使っているときだけ） */
export function ownIdsOf(work) {
  const used = new Set(ownIdsIn(hideAssets(work.code)));
  const imported = Object.keys(readAssets(work.code).standIns);
  const { imports, swaps } = readWishes(work.wishes);
  const coming = [...Object.keys(imports).filter((id) => imports[id]), ...Object.values(swaps)];
  return [...new Set([...used, ...imported, ...coming.filter((id) => OWN_ID_RE.test(id))])]
    .filter((id) => exists(id, used))
    .sort();
}

// ---------------- コードと素材 ----------------

const names = (ids) => ids.map(assetName).join("");

/**
 * 貼り付けたコードの素材を、今の作品に合わせて整える。合った変更は忘れる
 * @param {string} code 貼り付けたコード
 * @param {string | null} before 前のコード（「前のバージョンに戻して作る」なら戻る版。新しい作品なら null）
 * @param {string[]} notices 知らせることがあれば足す
 * @returns {Promise<{ code: string, wishes: ReturnType<typeof readWishes> }>}
 */
export async function takePastedAssets(code, before, notices) {
  await libraryReady();
  const written = assetsInCode(code, lib);
  if (before === null) {
    const assets = { imports: written.library, standIns: written.standIns };
    return { code: setAssets(code, assets), wishes: readWishes() };
  }
  const { assets, wishes, restored, kept, changed, added } = takeCode(
    written,
    stateOf(before),
    readWishes(host.work().wishes),
    nullImagesIn(code),
  );
  if (restored.length)
    notices.push(`コードから抜けていた取り込みを補いました（${names(restored)}）`);
  if (kept.length)
    notices.push(`画像の代わりに null は使えないので、前の代わりにしました（${names(kept)}）`);
  for (const { id, from, to } of changed)
    notices.push(
      `${assetName(id)}の代わりが、${standInOf(id, from).text}から${standInOf(id, to).text}に変わりました`,
    );
  const left = countWishes(wishes);
  if (left) notices.push(`頼んだ素材の変更が、まだ ${left} 件コードに入っていません`);
  if (added.length) {
    const rest = added.length > 3 ? `ほか ${added.length - 3} 個` : "";
    toast(`コードで使われている素材を取り込みました: ${names(added.slice(0, 3))}${rest}`);
  }
  return { code: setAssets(code, assets), wishes };
}

/** ライブラリにない素材ID（AI が作ってしまったもの）があれば知らせる */
export async function warnUnknownAssets(code) {
  await libraryReady();
  if (lib.failed) return;
  const { own } = usedAssets(code, lib);
  const unknown = [...unknownLibraryIdsIn(code, lib), ...own.filter((id) => !ownById(id))];
  if (unknown.length) {
    toast(
      `素材一覧にない素材ID があります: ${unknown.join(", ")}。この音や画像は出ません。AI に「素材一覧にある素材IDだけを使って」と伝えてください`,
      8000,
      { warn: true },
    );
  }
}

/** ゲーム画面に渡す素材: コードに出てくるライブラリ・オリジナルの素材（代わりも入れる） */
export async function playAssets(code) {
  await libraryReady();
  const assets = {};
  for (const id of libraryIdsIn(hideImports(code), lib)) {
    const url = await libDataUrl(id);
    if (url) assets[id] = url;
  }
  for (const id of ownIdsIn(code)) {
    const a = ownById(id);
    if (a) assets[id] = a.dataUrl;
  }
  return assets;
}

/** 提出の前の確認に出す、オリジナル素材の項目。代わりが使えないものと、初期値のままのものを知らせる */
export function assetChecks() {
  const { code } = host.work();
  if (!hasCode()) return [];
  const { standIns } = readAssets(code);
  const items = [];
  let covered = 0;
  for (const id of usedAssets(code, lib).own) {
    const value = standIns[id] ?? defaultStandIn(id);
    const { ok, kind, text } = standInOf(id, value);
    if (ok && value !== defaultStandIn(id)) {
      covered++;
      continue;
    }
    const why = ok ? "代わりが初期値のままな" : `代わりの「${value}」が使えない`;
    const after = kind === "silent" ? "鳴りません" : `色（${text}）だけになります`;
    items.push({
      state: "warn",
      text: `オリジナル素材${assetName(id)}は、${why}ので、提出した作品では${after}（素材エディタで選べます）`,
    });
  }
  const lines = changeLines();
  if (lines.length)
    items.push({
      state: "warn",
      text: `まだコードに入っていない素材の変更があります（${lines.join("、")}）。このまま提出すると、今のコードのとおりになります`,
    });
  if (covered) {
    items.unshift({
      state: "ok",
      text: `オリジナル素材 ${covered} 個は、提出した作品では代わりの素材になります`,
    });
  }
  return items;
}

// ---------------- AI に送る文章 ----------------

/** 今のコードに取り込んである素材の一覧（なければ ""） */
export const importedAssetsText = () => importedText(importsOf(current().base));

/** 今のコードの素材（AI に送る形） */
export function codeAssets() {
  const { library, standIns } = current().base;
  return { imports: library, standIns, fixed: [] };
}

/** 素材の理想の状態を伝える材料（一覧・imports と standIns・入れ替え） */
function wishedAssets() {
  const { wishes, now } = current();
  const named = (id) => ({ id, name: promptName(id) });
  return {
    assetsText: importedText(importsOf(now)),
    assets: {
      imports: now.library,
      standIns: now.standIns,
      fixed: Object.keys(wishes.standIns).filter((id) => now.standIns[id] === defaultStandIn(id)),
    },
    swapsText: swapsText(
      Object.entries(wishes.swaps).map(([from, to]) => ({ from: named(from), to: named(to) })),
    ),
  };
}

/** 変更を全部やめる。元に戻せないので、中身を見せて確かめる */
function discardAll() {
  const lines = changeLines();
  const message = `まだゲームに入っていない変更（${lines.length} 件）を、すべてやめますか？ 元に戻せません。\n\n${lines
    .slice(0, 10)
    .map((text) => `・${text}`)
    .join("\n")}${lines.length > 10 ? `\nほか ${lines.length - 10} 件` : ""}`;
  if (confirm(message)) change(() => readWishes());
}

function copySync() {
  const { assets, ...texts } = wishedAssets();
  const wish = host.extra.get();
  copyText(buildAssetSyncPrompt(assets, { ...texts, wish }), "prompt").then(() =>
    toast("コピーしました。AI に送り、出てきたコードを貼り付けてください", 6000),
  );
  host.extra.copied(wish);
}

// ---------------- 起動 ----------------

export function openImport() {
  openPicker("import");
}

/** @param {NonNullable<typeof host>} app */
export function initAssets(app) {
  host = app;
  initPicker({
    isImported: (id) => isImported(current().now, id),
    onImport: importAsset,
    onSwap: (from, to) => change((w) => wishSwap(w, from, to)),
    onStandIn: (id, value) => change((w) => wishStandIn(w, id, value)),
    onDelete: deleteOwn,
    onEdit: renderAssets,
  });
  $("open-picker").addEventListener("click", openImport);
  $("asset-copy").addEventListener("click", copySync);
  $("asset-extra").addEventListener("input", (e) => host.extra.set(e.target.value));
  $("asset-pending-more").addEventListener("toggle", renderToggle);
  $("asset-discard").addEventListener("click", discardAll);
}
