// 素材エディタのトップ画面: この作品の素材と、「こうしたい」という変更（wishes）を扱うところ。
// 変更はコードに直接入れず、AI に頼む。貼り付けたコードが合うまで、違うところを目立たせる。
// 計算は asset-work.js、素材を選ぶモーダルは asset-picker.js
import { describeAsset, refreshOwnAssets, standInOf } from "./asset-store.js";
import { assetLine, copyButton, copyOnClick, iconButton } from "./asset-rows.js";
import { initPicker, openPicker, renderPicker } from "./asset-picker.js";
import {
  changeLines,
  connect,
  current,
  exists,
  hasCode,
  host,
  ownIdsOf,
  wishedAssets,
} from "./asset-state.js";
import {
  dropWish,
  importsOf,
  isImported,
  readWishes,
  unmetWishes,
  wishImport,
  wishStandIn,
  wishSwap,
} from "./asset-work.js";
import {
  defaultStandIn,
  GENRES,
  LIMITS,
  OWN_ID_RE,
  readMeta,
} from "../../packages/shared/src/index.ts";
import { buildAssetSyncPrompt } from "./prompts.js";
import { deleteOwnAsset } from "./store.js";
import { $, copyText, makeButton, makeText, toast } from "./ui.js";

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
  if (hasRoom(id)) change((w) => wishImport(w, id, true));
}

/** もう1つ取り込めるか（入れ替えで使う素材も取り込むので、同じように数える）。だめなら知らせる */
function hasRoom(id) {
  const { now } = current();
  if (!OWN_ID_RE.test(id) || isImported(now, id)) return true;
  if (Object.keys(now.standIns).length < LIMITS.assetCount) return true;
  alert(`1つの作品に取り込めるオリジナル素材は ${LIMITS.assetCount} 個までです`);
  return false;
}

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
function renderWishes(state) {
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
  renderAssets();
}

// ---------------- 警告のボタン ----------------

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

/** @param {Parameters<typeof connect>[0]} app 制作ページ本体とのつなぎ（asset-state.js） */
export function initAssets(app) {
  connect(app);
  initPicker({
    isImported: (id) => isImported(current().now, id),
    onImport: importAsset,
    onSwap: (from, to) => hasRoom(to) && change((w) => wishSwap(w, from, to)),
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
