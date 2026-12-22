// 素材を選ぶモーダル。ライブラリとオリジナル素材を、3つの使い方で共通に使う
//   import: この作品に取り込む / swap: 使っている素材と入れ替える / standin: オリジナル素材の代わりを選ぶ
import {
  assetName,
  describeAsset,
  groupOf,
  groupsOf,
  lib,
  libUrl,
  ownAssets,
  refreshOwnAssets,
  SILENT_ID,
  standInOf,
} from "./asset-store.js";
import { assetRow } from "./asset-rows.js";
import { BUILTIN_SE, GENRES, sortLibrary, standInKind } from "./library.js";
import { initOwnAdd, openAddOwn } from "./own-add.js";
import { foldersOf, LABEL_MAX, uniqueLabel } from "./own-assets.js";
import { formatSize } from "./rules.js";
import { saveOwnAsset } from "./store.js";
import { $, makeButton, makeText, toast } from "./ui.js";

/** 選んだあとの動きと、いまの状態を聞く相手（asset-editor.js） */
let host = {
  isImported: () => false,
  onImport: () => {},
  onSwap: () => {},
  onStandIn: () => {},
  onDelete: async () => {},
  onEdit: () => {},
};

/** いま開いている使い方 { mode, id: 入れ替える素材・代わりを選ぶ素材, value: いまの代わり, swap: 選び直す入れ替え } */
let current = { mode: "import", id: "", value: null, swap: null };

/** 表示（閉じても覚えておく） */
const ui = {
  source: "library", // library / own
  genre: "se",
  search: "",
  // 開いている小ジャンルとフォルダ（ジャンル:名前）
  open: new Set(Object.keys(GENRES).flatMap((g) => [`${g}:random`, `own:${g}:all`])),
  editing: "", // 「✎」で開いているオリジナル素材の行
  picks: {}, // ランダムで選んだ素材 { [ジャンル]: ID[] }
};

/**
 * モーダルを開く
 * @param {"import" | "swap" | "standin"} mode
 * @param {{ id?: string, value?: string | null, swap?: { to: string, where: string } | null }} target
 */
export function openPicker(mode, { id = "", value = null, swap = null } = {}) {
  current = { mode, id, value, swap };
  if (id) ui.genre = describeAsset(id).genre;
  if (mode === "standin") ui.source = "library";
  ui.search = "";
  ui.editing = "";
  $("lib-search").value = "";
  $("swap-where").value = swap?.where ?? "";
  $("picker-title").textContent = {
    import: "素材を取り込む",
    swap: `${assetName(id)}を入れ替える`,
    standin: `${assetName(id)}の代わりを選ぶ`,
  }[mode];
  $("swap-where-row").hidden = mode !== "swap";
  $("lib-mode").hidden = mode === "standin";
  $("lib-genre").hidden = mode !== "import";
  prepareCustom();
  renderPicker();
  $("picker-dialog").showModal();
  $("picker-body").scrollTop = 0;
  // ほかのタブで足した素材も出す
  refreshOwnAssets()
    .then(renderPicker)
    .catch(() => {});
}

export function renderPicker() {
  for (const btn of document.querySelectorAll("[data-libmode]"))
    btn.setAttribute("aria-checked", String(btn.dataset.libmode === ui.source));
  $("lib-view").hidden = ui.source !== "library";
  $("own-view").hidden = ui.source !== "own";
  const tabs = $("lib-genre");
  tabs.textContent = "";
  for (const [id, g] of Object.entries(GENRES)) {
    const all = ui.source === "library" ? lib.assets : ownAssets;
    const btn = makeButton(`${g.label}（${all.filter((a) => a.genre === id).length}）`, () => {
      stopAutoplay();
      ui.genre = id;
      renderPicker();
    });
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(id === ui.genre));
    btn.dataset.genre = id;
    tabs.append(btn);
  }
  renderLibraryList();
  renderOwnList();
}

/** 行の右のボタン */
function actionButton(id) {
  const { mode } = current;
  const off = (text) => {
    const btn = makeButton(text, () => {});
    btn.disabled = true;
    return btn;
  };
  if (mode === "import") {
    if (host.isImported(id)) return off("取り込み済み");
    return makeButton("この作品に取り込む", () => host.onImport(id), { className: "primary" });
  }
  if (mode === "swap") {
    if (id === current.id) return off("いまの素材");
    const swap = () => {
      $("picker-dialog").close();
      host.onSwap(current.id, id, $("swap-where").value.trim(), current.swap);
    };
    return makeButton("これと入れ替える", swap, { className: "primary" });
  }
  const value = id === SILENT_ID ? null : id;
  if (value === current.value) return off("いまの代わり");
  return makeButton("これにする", () => chooseStandIn(value), { className: "primary" });
}

function chooseStandIn(value) {
  $("picker-dialog").close();
  host.onStandIn(current.id, value);
}

// ---------------- 代わりの色と絵文字 ----------------

function prepareCustom() {
  const { mode, value } = current;
  const custom = mode === "standin" && GENRES[ui.genre].kind === "image";
  $("stand-in-view").hidden = !custom;
  if (!custom) return;
  const now = standInOf(current.id, value);
  $("stand-in-emoji-row").hidden = ui.genre !== "icon";
  const color = /^#[0-9a-f]{6}$/i.test(now.text) ? now.text : "#7b3fe4";
  $("stand-in-color").value = color;
  $("stand-in-code").value = color;
  $("stand-in-emoji").value = now.kind === "emoji" ? value : "";
}

/** 入力した色か絵文字を使う。使えない値なら知らせる */
function useCustom(kind, value) {
  if (standInKind(ui.genre, value, () => undefined) === kind) chooseStandIn(value);
  else
    toast(
      kind === "color" ? "色は #7b3fe4 のような形で書いてください" : "絵文字を1つ入れてください",
      4000,
      { warn: true },
    );
}

// ---------------- ライブラリ ----------------

/** ランダムで見せる数（効果音・アイコンは10選、BGM・背景は5選） */
const RANDOM_COUNT = { se: 10, icon: 10, bgm: 5, bg: 5 };

/** ランダムに選び直す（ジャンルごとに覚えておき、「ピックしなおす」まで同じものを見せる） */
function repick(genre) {
  const pool = lib.assets.filter((a) => a.genre === genre).map((a) => a.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  ui.picks[genre] = pool.slice(0, RANDOM_COUNT[genre]);
}

/** 開いたり閉じたりできる欄。開いているかどうかを ui.open に key で覚えておく */
function groupDetails(key, title) {
  const details = document.createElement("details");
  details.className = "lib-group";
  details.open = ui.open.has(key);
  details.addEventListener("toggle", () => {
    if (details.open) ui.open.add(key);
    else ui.open.delete(key);
  });
  const summary = document.createElement("summary");
  summary.textContent = title;
  const ul = document.createElement("ul");
  ul.className = "asset-list";
  details.append(summary, ul);
  return { details, ul };
}

/** 素材の名前・ID・タグに、さがす言葉が全部入っているか */
function matchesWords(a, words) {
  const text = [a.name, a.id, a.group ?? "", ...(a.tags ?? [])].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

/**
 * 開いたり閉じたりできる小ジャンルの欄。
 * 効果音なら「▶ 順番に再生」、ランダムの欄なら「ピックしなおす」を一番下に付ける
 */
function librarySection(key, title, assets, { random = false } = {}) {
  const { details, ul } = groupDetails(`${ui.genre}:${key}`, `${title}（${assets.length}）`);
  details.dataset.group = key;
  const fill = () => {
    if (!details.open || ul.childElementCount) return; // 数が多いので、行は開いたときに作る
    for (const a of assets) {
      ul.append(
        assetRow(describeAsset(a.id), {
          ...(a.tags?.length ? { meta: [a.id, ...a.tags].join("・") } : {}),
          buttons: [actionButton(a.id)],
        }),
      );
    }
    markPlaying();
  };
  details.addEventListener("toggle", fill);
  fill();
  const row = document.createElement("div");
  row.className = "row";
  if (ui.genre === "se" && assets.length && key !== "builtin")
    row.append(autoplayButton(key, assets));
  if (random) {
    row.append(
      makeButton("🎲 ピックしなおす", () => {
        stopAutoplay();
        repick(ui.genre);
        renderLibraryList();
      }),
    );
  }
  if (row.childElementCount) details.append(row);
  return details;
}

function renderLibraryList() {
  const list = $("lib-list");
  list.textContent = "";
  const words = ui.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const inGenre = sortLibrary(lib.assets.filter((a) => a.genre === ui.genre));
  // 内蔵の音はいつでも使えるので、取り込むときには出さない。「無音」は代わりだけに使える
  const builtins = [];
  if (current.mode === "standin" && GENRES[ui.genre].kind === "sound")
    builtins.push({ id: SILENT_ID, name: "無音" });
  if (current.mode !== "import" && ui.genre === "se")
    builtins.push(...Object.entries(BUILTIN_SE).map(([id, name]) => ({ id, name })));
  let found = inGenre.length;
  if (words.length) {
    // さがしているときは、小ジャンルに分けずに全部から出す
    const hits = [...builtins, ...inGenre].filter((a) => matchesWords(a, words));
    found = hits.length;
    if (hits.length) {
      ui.open.add(`${ui.genre}:search`);
      list.append(librarySection("search", "さがした結果", hits));
    }
  } else {
    if (builtins.length) {
      ui.open.add(`${ui.genre}:builtin`);
      list.append(librarySection("builtin", "内蔵の音", builtins));
    }
    if (inGenre.length) {
      if (!ui.picks[ui.genre]) repick(ui.genre);
      const picks = ui.picks[ui.genre].map((id) => lib.byId.get(id)).filter(Boolean);
      const title = `🎲 ランダム${RANDOM_COUNT[ui.genre]}選`;
      list.append(librarySection("random", title, picks, { random: true }));
    }
    for (const g of groupsOf(ui.genre, inGenre)) {
      list.append(
        librarySection(
          g,
          g,
          inGenre.filter((a) => groupOf(a) === g),
        ),
      );
    }
  }
  markPlaying();
  $("lib-search").hidden = !inGenre.length;
  $("lib-empty").hidden = found > 0;
  $("lib-empty").textContent = lib.failed
    ? "素材ライブラリを読み込めませんでした。ページを再読み込みしてください。"
    : !lib.loaded
      ? "読み込んでいます…"
      : inGenre.length
        ? "さがしている素材は見つかりませんでした。"
        : `${GENRES[ui.genre].label}の素材は、まだライブラリにありません。`;
}

// ---------------- 効果音の自動再生 ----------------

/** 今の自動再生（止めるときは token を変える） */
const autoplay = { token: 0, key: "", id: "", audio: null };

function stopAutoplay() {
  autoplay.token++;
  autoplay.audio?.pause();
  autoplay.audio = null;
  autoplay.key = "";
  autoplay.id = "";
  markPlaying();
}

/** 再生中の行と、ボタンの表示をそろえる */
function markPlaying() {
  for (const li of document.querySelectorAll("#lib-list li.playing"))
    li.classList.remove("playing");
  for (const sec of document.querySelectorAll("#lib-list .lib-group")) {
    const btn = sec.querySelector(".autoplay");
    const on = autoplay.key === sec.dataset.group;
    if (btn) btn.textContent = on ? "■ 止める" : "▶ 順番に再生";
    if (on && autoplay.id) {
      const li = sec.querySelector(`li[data-id="${autoplay.id}"]`);
      li?.classList.add("playing");
      li?.scrollIntoView({ block: "nearest" });
    }
  }
}

function autoplayButton(key, assets) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "autoplay";
  btn.addEventListener("click", () => {
    if (autoplay.key === key) stopAutoplay();
    else playInOrder(key, assets);
  });
  return btn;
}

/** 効果音を1つずつ、間を少しあけて順番に鳴らす */
async function playInOrder(key, assets) {
  stopAutoplay();
  const token = autoplay.token;
  autoplay.key = key;
  for (const a of assets) {
    if (autoplay.token !== token) return;
    autoplay.id = a.id;
    markPlaying();
    const audio = new Audio(libUrl(a));
    autoplay.audio = audio;
    await new Promise((resolve) => {
      const done = () => resolve();
      audio.addEventListener("ended", done);
      audio.addEventListener("error", done);
      setTimeout(done, 5000); // 長い音でも5秒で次へ
      audio.play().catch(done);
    });
    audio.pause();
    await new Promise((r) => setTimeout(r, 400));
  }
  if (autoplay.token === token) stopAutoplay();
}

// ---------------- オリジナル素材 ----------------

/** フォルダの入力欄に出す候補（今のジャンルで使っているフォルダ） */
function renderFolderOptions() {
  const box = $("own-folders");
  box.textContent = "";
  for (const name of foldersOf(ownAssets, ui.genre)) {
    const option = document.createElement("option");
    option.value = name;
    box.append(option);
  }
}

/** 名前やフォルダを変える（どの作品でも同じ素材なので、全作品で変わる） */
async function editOwn(a, fields) {
  Object.assign(a, fields);
  await saveOwnAsset(a).catch((err) => {
    console.error(err);
    toast("保存できませんでした", 5000, { warn: true });
  });
  host.onEdit();
}

async function removeFolder(name) {
  const inside = ownAssets.filter((a) => a.genre === ui.genre && a.folder === name);
  if (
    !confirm(
      `フォルダ「${name}」を削除しますか？\n中の ${inside.length} 個の素材は消えません（「すべてのオリジナル素材」に残ります）。`,
    )
  )
    return;
  for (const a of inside) await editOwn(a, { folder: "" });
}

/** 「編集」で開く欄: 名前・フォルダ・削除 */
function ownEditor(a) {
  const box = document.createElement("div");
  box.className = "asset-opts";
  const field = (text, value, onChange, list) => {
    const label = document.createElement("label");
    label.textContent = text;
    const input = document.createElement("input");
    input.value = value;
    input.maxLength = LABEL_MAX;
    if (list) {
      input.setAttribute("list", list);
      input.placeholder = "なし";
    }
    input.addEventListener("change", () => onChange(input.value.trim()));
    label.append(input);
    return label;
  };
  const others = ownAssets.filter((o) => o !== a);
  box.append(
    field("名前", a.label, (v) => editOwn(a, { label: v ? uniqueLabel(v, others) : a.label })),
    field("フォルダ", a.folder, (v) => editOwn(a, { folder: v }), "own-folders"),
  );
  const del = document.createElement("button");
  del.type = "button";
  del.className = "danger";
  del.textContent = "🗑 削除";
  del.addEventListener("click", () => host.onDelete(a));
  box.append(del);
  return box;
}

/** オリジナル素材1つの行。「✎」は「すべて」とフォルダの両方に出るので、開いている行は欄ごとに覚える */
function ownRow(a, section) {
  const editKey = `${section}:${a.id}`;
  const edit = makeButton(
    "✎",
    () => {
      ui.editing = ui.editing === editKey ? "" : editKey;
      renderOwnList();
    },
    {
      className: "icon",
      label: `${a.label} の名前やフォルダを変える・削除する`,
      title: "名前・フォルダ・削除",
    },
  );
  edit.setAttribute("aria-expanded", String(ui.editing === editKey));
  const li = assetRow(describeAsset(a.id), {
    meta: `${a.id}・${formatSize(a.size)}`,
    buttons: [actionButton(a.id), edit],
  });
  if (ui.editing === editKey) li.append(ownEditor(a));
  return li;
}

/** 開いたり閉じたりできるフォルダの欄 */
function ownSection(key, title, assets, folder = "") {
  const openKey = `own:${ui.genre}:${key}`;
  const { details, ul } = groupDetails(openKey, `${title}（${assets.length}）`);
  details.dataset.group = key;
  for (const a of assets) ul.append(ownRow(a, openKey));
  if (folder) {
    const row = document.createElement("div");
    row.className = "row";
    row.append(makeButton("このフォルダを削除（素材は残す）", () => removeFolder(folder)));
    details.append(row);
  }
  return details;
}

/** オリジナル素材を、ライブラリと同じようにフォルダごとに並べる */
function renderOwnList() {
  renderFolderOptions();
  const list = $("own-list");
  list.textContent = "";
  const { genre } = ui;
  const assets = ownAssets
    .filter((a) => a.genre === genre)
    .sort((a, b) => a.label.localeCompare(b.label, "ja", { numeric: true }));
  if (assets.length) {
    list.append(ownSection("all", "すべてのオリジナル素材", assets));
    for (const f of foldersOf(assets, genre)) {
      const inside = assets.filter((a) => a.folder === f);
      list.append(ownSection(`folder:${f}`, f, inside, f));
    }
  }
  $("own-empty").hidden = assets.length > 0;
  $("own-empty").textContent = `オリジナルの${GENRES[genre].label}はまだありません。`;
  const total = ownAssets.reduce((n, a) => n + a.size, 0);
  $("asset-total").textContent = ownAssets.length
    ? `オリジナル素材 全部で ${ownAssets.length} 個・合計 ${formatSize(total)}（このブラウザの中だけに保存）`
    : "";
  $("own-add").textContent = `＋ ${GENRES[genre].label}を追加`;
  renderSites();
}

function renderSites() {
  const ul = $("lib-sites");
  ul.textContent = "";
  for (const s of lib.sites[ui.genre] ?? []) {
    if (!/^https:\/\//.test(s.url)) continue;
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = s.url;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = s.name;
    li.append(a);
    ul.append(li);
  }
}

/** 追加した素材が見えるように、フォルダを開いておく */
function showAdded(added) {
  if (added.length) {
    const { genre, folder, label } = added[0];
    ui.open.add(`own:${genre}:all`);
    if (folder) ui.open.add(`own:${genre}:folder:${folder}`);
    const names = added.length === 1 ? `「${label}」` : `${added.length} 個の素材`;
    toast(`${names}を追加しました`);
  }
  renderPicker();
}

// ---------------- 起動 ----------------

/** @param {typeof host} handlers */
export function initPicker(handlers) {
  host = handlers;
  initOwnAdd(showAdded);
  for (const btn of document.querySelectorAll("[data-libmode]")) {
    btn.addEventListener("click", () => {
      stopAutoplay();
      ui.source = btn.dataset.libmode;
      renderPicker();
    });
  }
  $("lib-search").addEventListener("input", (e) => {
    ui.search = e.target.value;
    renderLibraryList();
  });
  $("own-add").addEventListener("click", () => openAddOwn(ui.genre));
  $("picker-close").addEventListener("click", () => $("picker-dialog").close());
  $("picker-dialog").addEventListener("close", stopAutoplay);
  $("stand-in-color").addEventListener("input", (e) => ($("stand-in-code").value = e.target.value));
  $("stand-in-code").addEventListener("input", (e) => {
    if (/^#[0-9a-f]{6}$/i.test(e.target.value)) $("stand-in-color").value = e.target.value;
  });
  $("stand-in-color-ok").addEventListener("click", () =>
    useCustom("color", $("stand-in-code").value.trim()),
  );
  $("stand-in-emoji-ok").addEventListener("click", () =>
    useCustom("emoji", $("stand-in-emoji").value.trim()),
  );
}
