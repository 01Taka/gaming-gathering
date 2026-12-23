// この作品の素材: 今のコードの状態と、「こうしたい」という変更（wishes）の計算。画面によらない（npm test で確かめる）
//
// 素材の状態（Assets）はコードに書いてあり（imports と standIns）、変えるのは AI が出したコードだけ。
// wishes（db.ts の Wishes）は作品のデータに保存し、貼り付けたコードが合うまで覚えておく。合ったら忘れる
import {
  BUILTIN_SE,
  builtinSeIn,
  defaultStandIn,
  hideAssets,
  libraryIdsIn,
  OWN_ID_RE,
  ownIdsIn,
  readAssets,
} from "../../packages/shared/src/index.ts";
import type { Wishes } from "./db.ts";

type StandIns = Record<string, string | null>;

/** 素材の状態 */
export type Assets = {
  /** 取り込んだライブラリの素材ID */
  library: string[];
  /** 取り込んだオリジナル素材の ID → 代わり（無音なら null） */
  standIns: StandIns;
};

/** コードの状態 */
export type CodeAssets = Assets & {
  /** 使っている素材 */
  used: Set<string>;
  /** 使っているのに standIns にない素材 */
  unwritten: string[];
  /** 使っている素材を、出てくる順に並べたもの */
  order: string[];
};

/** ID だけ分かればよいときの、ライブラリの一覧 */
type IdList = { assets: { id: string }[] };

const isMap = (v: unknown) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** 保存してあった wishes を読む（なければ空） */
export function readWishes(saved?: Partial<Wishes> | null): Wishes {
  const part = (key: keyof Wishes) => (isMap(saved?.[key]) ? { ...saved?.[key] } : {});
  return {
    imports: part("imports"),
    standIns: part("standIns"),
    swaps: part("swaps"),
  } as Wishes;
}

const without = <T>(map: Record<string, T>, id: string): Record<string, T> =>
  Object.fromEntries(Object.entries(map).filter(([k]) => k !== id));

/** コードで使っている素材（取り込みの一覧や代わりに書いてあるだけのものは入れない） */
export function usedAssets(code: string, catalog: IdList) {
  const body = hideAssets(code);
  const library = libraryIdsIn(body, catalog);
  const builtin = builtinSeIn(body);
  const own = ownIdsIn(body);
  return { library, builtin, own, all: new Set([...library, ...builtin, ...own]) };
}

/** imports に書いてよい素材か。AI が内蔵の音や、ない素材 ID を書いてしまうことがある（一覧を読めていなければ、ない ID とは決めない） */
function isLibraryId(id: string, catalog: IdList): boolean {
  if (OWN_ID_RE.test(id) || Object.hasOwn(BUILTIN_SE, id)) return false;
  return !catalog.assets.length || catalog.assets.some((a) => a.id === id);
}

/** コードの状態。使っているのに書いていないものは、取り込んであるとみなす。書いてあっても、素材でないものは数えない */
export function assetsInCode(code: string, catalog: IdList): CodeAssets {
  const written = readAssets(code);
  const imports = written.imports.filter((id) => isLibraryId(id, catalog));
  const standIns = Object.fromEntries(
    Object.entries(written.standIns).filter(([id]) => OWN_ID_RE.test(id)),
  );
  const used = usedAssets(code, catalog);
  const unwritten = used.own.filter((id) => !Object.hasOwn(standIns, id));
  return {
    library: [...new Set([...imports, ...used.library])],
    standIns: {
      ...standIns,
      ...Object.fromEntries(unwritten.map((id) => [id, defaultStandIn(id)])),
    },
    used: used.all,
    unwritten,
    order: [...hideAssets(code).matchAll(/["'`]([\w-]+)["'`]/g)]
      .map((m) => m[1])
      .filter((id) => used.all.has(id)),
  };
}

export function isImported(state: Assets, id: string): boolean {
  return state.library.includes(id) || Object.hasOwn(state.standIns, id);
}

/** 取り込んだ素材の ID */
export function importsOf(state: Assets): string[] {
  return [...state.library, ...Object.keys(state.standIns)];
}

function addImport(state: Assets, id: string, standIn = defaultStandIn(id)): Assets {
  if (isImported(state, id) || Object.hasOwn(BUILTIN_SE, id)) return state;
  if (!OWN_ID_RE.test(id)) return { ...state, library: [...state.library, id] };
  return { ...state, standIns: { ...state.standIns, [id]: standIn } };
}

/** 変更が全部入ったときの状態（理想の状態） */
export function desiredAssets(base: Assets, wishes: Wishes): Assets {
  let out: Assets = { library: base.library, standIns: base.standIns };
  for (const [id, wanted] of Object.entries(wishes.imports)) {
    if (wanted) out = addImport(out, id);
    else
      out = {
        library: out.library.filter((o) => o !== id),
        standIns: without(out.standIns, id),
      };
  }
  // 入れ替えで使う素材も取り込む。代わりを選んでいなければ、もとの素材（オリジナル素材なら、その代わり）を引き継ぐ
  for (const [from, to] of Object.entries(wishes.swaps)) {
    out = addImport(out, to);
    if (OWN_ID_RE.test(to) && out.standIns[to] === defaultStandIn(to)) {
      const standIn = OWN_ID_RE.test(from) ? (out.standIns[from] ?? defaultStandIn(to)) : from;
      out = { ...out, standIns: { ...out.standIns, [to]: standIn } };
    }
  }
  const standIns = { ...out.standIns };
  for (const [id, to] of Object.entries(wishes.standIns))
    if (Object.hasOwn(standIns, id)) standIns[id] = to;
  return { ...out, standIns };
}

const sameValue = (a: string | null, b: string | null) =>
  a === b || (a ?? "").toLowerCase() === (b ?? "").toLowerCase();

/** 入れ替えがコードに入ったか: 新しい素材を使っていて、もとの素材が残っていない */
function swapDone(
  base: CodeAssets,
  swaps: Wishes["swaps"],
  from: string,
  before?: CodeAssets,
): boolean {
  if (!base.used.has(swaps[from])) return false;
  if (!Object.values(swaps).includes(from)) return !base.used.has(from);
  // ほかの素材を「もとの素材」に入れ替える予定なら、残っていてよい（取りかえっこ）。
  // 使っている素材だけでは分からないので、前のコードと並びが変わったかを見る
  const touched = new Set([...Object.keys(swaps), ...Object.values(swaps)]);
  const order = (o: CodeAssets) => o.order.filter((id) => touched.has(id)).join();
  return before !== undefined && order(base) !== order(before);
}

/**
 * コードがもう合っている変更と、意味のなくなった変更を除いたもの。
 * before は、貼り付ける前のコードの状態（貼り付けたときだけ）
 */
export function unmetWishes(base: CodeAssets, wishes: Wishes, before?: CodeAssets): Wishes {
  const imports = Object.fromEntries(
    Object.entries(wishes.imports).filter(([id, wanted]) => isImported(base, id) !== wanted),
  );
  // 取りかえっこは両方そろってから入ったとみなすので、全部の入れ替えを見て決める
  const swaps = Object.fromEntries(
    Object.entries(wishes.swaps).filter(([from]) => !swapDone(base, wishes.swaps, from, before)),
  );
  const { standIns: wanted } = desiredAssets(base, { imports, swaps, standIns: {} });
  const standIns = Object.fromEntries(
    Object.entries(wishes.standIns).filter(
      ([id, to]) =>
        Object.hasOwn(wanted, id) &&
        !(Object.hasOwn(base.standIns, id) && sameValue(base.standIns[id], to)),
    ),
  );
  return { imports, standIns, swaps };
}

/** 代わりだけの変更。これから取り込む素材の代わりは、取り込みや入れ替えと合わせて1件に数える */
export function standInOnly({ imports, standIns, swaps }: Wishes): string[] {
  const incoming = Object.values(swaps);
  return Object.keys(standIns).filter((id) => !imports[id] && !incoming.includes(id));
}

export function countWishes(wishes: Wishes): number {
  const { imports, swaps } = wishes;
  return Object.keys(imports).length + standInOnly(wishes).length + Object.keys(swaps).length;
}

// ---------------- 変更を足す・やめる ----------------

export const wishImport = (wishes: Wishes, id: string, wanted: boolean): Wishes => ({
  ...wishes,
  imports: { ...wishes.imports, [id]: wanted },
});

export const wishStandIn = (wishes: Wishes, id: string, to: string | null): Wishes => ({
  ...wishes,
  standIns: { ...wishes.standIns, [id]: to },
});

export function wishSwap(wishes: Wishes, from: string, to: string): Wishes {
  return {
    ...wishes,
    // 入れ替えで使うので、取り込みをやめる予定はなくす
    imports: wishes.imports[to] === false ? without(wishes.imports, to) : wishes.imports,
    swaps: { ...wishes.swaps, [from]: to },
  };
}

/** 変更を1つやめて、今のコードに合わせる */
export function dropWish(wishes: Wishes, kind: keyof Wishes, id: string): Wishes {
  return { ...wishes, [kind]: without<unknown>(wishes[kind], id) };
}

/** ファイルを消した素材についての変更を除く（ほかの作品で消したときも、残らないように） */
export function dropMissing(wishes: Wishes, exists: (id: string) => boolean): Wishes {
  const keep = <T>(map: Record<string, T>, ok: (entry: [string, T]) => boolean) =>
    Object.fromEntries(Object.entries(map).filter(ok));
  return {
    imports: keep(wishes.imports, ([id]) => exists(id)),
    standIns: keep(wishes.standIns, ([id]) => exists(id)),
    swaps: keep(wishes.swaps, ([from, to]) => exists(from) && exists(to)),
  };
}

// ---------------- コードを貼り付けたとき ----------------

/**
 * 貼り付けたコードの素材を、前の状態と変更（wishes）に照らして整える。
 *   ・コードが合った変更は忘れる。合っていないものは残す
 *   ・取り込みは人が決める。頼んでいないのに抜けたものは補い、使っていないのに増えたものは入れない
 *   ・代わりは AI も決める。頼んでいないのに変わったものは changed で返す
 * @param written 貼り付けたコードの状態
 * @param before 前の状態
 * @param nullImages 代わりを null と書いてある画像（null は音だけなので、前の代わりのままにする）
 */
export function takeCode(
  written: CodeAssets,
  before: CodeAssets,
  wishes: Wishes,
  nullImages: string[] = [],
) {
  // 使っているのに代わりを書き落としたものは、前の代わりのままにする
  const dropped = written.unwritten.filter((id) => Object.hasOwn(before.standIns, id));
  const old = Object.fromEntries(dropped.map((id) => [id, before.standIns[id]]));
  written = { ...written, standIns: { ...written.standIns, ...old } };
  const left = unmetWishes(written, wishes, before);
  const asked = (id: string) => Object.hasOwn(wishes.imports, id);
  const incoming = new Set(Object.values(wishes.swaps));
  const restored = importsOf(before).filter((id) => !isImported(written, id) && !asked(id));
  const keep = (id: string) =>
    isImported(before, id) || written.used.has(id) || wishes.imports[id] || incoming.has(id);

  const library = [
    ...before.library.filter((id) => written.library.includes(id) || restored.includes(id)),
    ...written.library.filter((id) => !before.library.includes(id) && keep(id)),
  ];
  const standIns: StandIns = {};
  for (const id of new Set([...Object.keys(before.standIns), ...Object.keys(written.standIns)])) {
    if (restored.includes(id)) standIns[id] = before.standIns[id];
    else if (Object.hasOwn(written.standIns, id) && keep(id)) standIns[id] = written.standIns[id];
  }
  const free = (id: string) =>
    Object.hasOwn(before.standIns, id) && !Object.hasOwn(wishes.standIns, id);
  const kept = nullImages.filter((id) => Object.hasOwn(standIns, id) && free(id));
  for (const id of kept) standIns[id] = before.standIns[id];
  const changed = Object.keys(standIns)
    .filter((id) => free(id) && !incoming.has(id))
    .filter((id) => !sameValue(standIns[id], before.standIns[id]))
    .map((id) => ({ id, from: before.standIns[id], to: standIns[id] }));
  const added = written.library.filter(
    (id) => written.used.has(id) && !isImported(before, id) && !asked(id) && !incoming.has(id),
  );
  return {
    assets: { imports: library, standIns },
    wishes: left,
    restored: [...restored, ...dropped],
    kept,
    changed,
    added,
  };
}
