// この作品の素材（取り込み・代わり・入れ替え）と、まだ確定していない変更の計算。画面によらない（npm test で確かめる）
//
//   素材の状態: { library: 取り込んだライブラリの素材ID[], standIns: { 取り込んだオリジナル素材の ID: 代わり（無音なら null） },
//                 swaps: AI に頼む入れ替え { from, to, where }[] }
//   確定した状態は、standIns がコードの中、library と swaps が作品のデータにある
import { BUILTIN_SE, builtinSeIn, libraryIdsIn, OWN_ID_RE, ownIdsIn } from "./library.js";
import { defaultStandIn, hideAssets, mergeStandIns, readAssets } from "./rules.js";

/** コードで使っている素材（standIns に代わりとして書いてあるだけのものは入れない） */
export function usedAssets(code, catalog) {
  const body = hideAssets(code);
  const library = libraryIdsIn(body, catalog);
  const builtin = builtinSeIn(body);
  const own = ownIdsIn(body);
  return { library, builtin, own, all: new Set([...library, ...builtin, ...own]) };
}

/** 確定してある状態（入れ替えは、確定するたびに空から始める） */
export function confirmedAssets({ code, library }, catalog) {
  const used = usedAssets(code, catalog);
  return {
    library: [...new Set([...(library ?? []), ...used.library])],
    // コードで使っているのに書いていないものは、初期値で足す
    standIns: mergeStandIns({}, readAssets(code).standIns, used.own).standIns,
    swaps: [],
  };
}

export function isImported(state, id) {
  return state.library.includes(id) || Object.hasOwn(state.standIns, id);
}

/** 取り込んだ素材の ID */
export function importsOf(state) {
  return [...state.library, ...Object.keys(state.standIns)];
}

/** 取り込む。オリジナル素材の代わりは初期値にする */
export function addImport(state, id) {
  if (isImported(state, id) || Object.hasOwn(BUILTIN_SE, id)) return state;
  if (!OWN_ID_RE.test(id)) return { ...state, library: [...state.library, id] };
  return { ...state, standIns: { ...state.standIns, [id]: defaultStandIn(id) } };
}

/** 取り込みをやめる。その素材に入れ替える予定もなくす */
export function removeImport(state, id) {
  const standIns = { ...state.standIns };
  delete standIns[id];
  return {
    library: state.library.filter((o) => o !== id),
    standIns,
    swaps: state.swaps.filter((s) => s.to !== id),
  };
}

/** 2つの入れ替えが両立しない（同じ素材を、同じ場面で別のものにする） */
function conflicts(a, b) {
  return a.from === b.from && (!a.where || !b.where || a.where === b.where);
}

/** 入れ替える素材の代わり。前の素材（オリジナル素材なら、その代わり）を引き継ぐ */
function inherited(state, { from, to }) {
  return OWN_ID_RE.test(from) ? (state.standIns[from] ?? defaultStandIn(to)) : from;
}

/** 入れ替えを足す。前の入れ替えと両立しなければ、あとのほうを残す */
export function addSwap(state, swap) {
  const { to } = swap;
  // もう取り込んであって、代わりが初期値のままなら、ここで引き継ぐ
  const untouched = Object.hasOwn(state.standIns, to) && state.standIns[to] === defaultStandIn(to);
  return {
    ...state,
    standIns: untouched ? { ...state.standIns, [to]: inherited(state, swap) } : state.standIns,
    swaps: [...state.swaps.filter((s) => !conflicts(s, swap)), swap],
  };
}

/**
 * 入れ替えで使う素材も取り込んだ状態にする（代わりは、入れ替える前の素材から引き継ぐ）。
 * 入れ替えをやめれば、取り込みもなかったことになる
 */
export function withSwaps(state) {
  let out = state;
  for (const swap of state.swaps) {
    const { to } = swap;
    if (isImported(out, to)) continue;
    out = addImport(out, to);
    if (OWN_ID_RE.test(to))
      out = { ...out, standIns: { ...out.standIns, [to]: inherited(out, swap) } };
  }
  return out;
}

/**
 * 確定してある状態との違い
 * @returns {{ added: string[], removed: string[], standIns: string[], swaps: object[], count: number }}
 *   standIns: 前からある素材のうち、代わりを変えたもの。count: 画面に出す件数（新しい素材への入れ替えは1件に数える）
 */
export function changesOf(base, state) {
  const now = withSwaps(state);
  const before = importsOf(base);
  const added = importsOf(now).filter((id) => !before.includes(id));
  const removed = before.filter((id) => !isImported(now, id));
  const standIns = Object.keys(now.standIns).filter(
    (id) => Object.hasOwn(base.standIns, id) && base.standIns[id] !== now.standIns[id],
  );
  const alone = added.filter((id) => !state.swaps.some((s) => s.to === id));
  const count = alone.length + removed.length + standIns.length + state.swaps.length;
  return { added, removed, standIns, swaps: state.swaps, count };
}

/** 前に頼んで、まだコードに入っていない入れ替えに、新しく確定した分を足す。外した素材への入れ替えは落とす */
export function mergeSwaps(old, state) {
  const kept = old.filter(
    (o) =>
      (isImported(state, o.to) || Object.hasOwn(BUILTIN_SE, o.to)) &&
      !state.swaps.some((s) => conflicts(o, s)),
  );
  return [...kept, ...state.swaps];
}

/** 頼んだ入れ替えのうち、貼り付けたコードに入っていないもの */
export function undoneSwaps(swaps, code, catalog) {
  const { all } = usedAssets(code, catalog);
  return swaps.filter((s) => {
    if (!all.has(s.to)) return true;
    // 全部を入れ替えたら、元の素材は残らない（ほかの素材をそれに入れ替えたときは残る）
    return !s.where && all.has(s.from) && !swaps.some((o) => o.to === s.from);
  });
}
