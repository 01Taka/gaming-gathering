// 1つの作品の ZIP（提出用と、「この作品だけ書き出す」）を作る・読み込む。全作品のバックアップは backup-all.ts
import {
  ASSET_TYPES,
  checkPackage,
  COVER_FILE,
  coverBytes,
  GAME_ID_RE,
  type Genre,
  GENRES,
  makeZip,
  MEMBER_ID_RE,
  readMeta,
  readZip,
  type ZipFile,
} from "../../packages/shared/src/index.ts";
import { askOk, notify } from "./ask.ts";
import { ownIdsOf } from "./asset-state.ts";
import { ownAssets, ownById, refreshOwnAssets } from "./asset-store.ts";
import { readWishes } from "./asset-work.ts";
import { BACKUP_MARK, BACKUP_MAX_BYTES } from "./backup.ts";
import { restoreAll } from "./backup-all.ts";
import { readCoverInput, readCoverPast } from "./cover.ts";
import { type Project, saveOwnAsset } from "./db.ts";
import { fillAuthor } from "./identity.ts";
import { absorbAssets, LABEL_MAX, type ZipAsset } from "./own-assets.ts";
import { createProject } from "./projects.ts";
import { type Draft, getStudio } from "./state.ts";
import { WORK_KEY_RE } from "./submit.ts";
import { folderNameOf } from "./submit-checks.ts";
import { NO_HOW_TEXT, readyCover, readyToSubmit } from "./submit-flow.ts";
import { bytesToDataUrl, dataUrlToBytes, download, toast, today } from "./ui.ts";
import { showTab } from "./views.ts";

// ---------------- 書き出す ----------------

/** 提出用の ZIP。オリジナル素材は入れない（作品で使えるのはライブラリの素材だけ） */
function submissionFiles({ code, cover, memberId, gameId }: Draft) {
  const files: Parameters<typeof makeZip>[0] = [{ name: "game.js", data: code }];
  const image = coverBytes(cover?.image);
  if (image) files.push({ name: COVER_FILE, data: image });
  const info = { format: 1, title: readMeta(code).title, author: memberId, id: gameId };
  files.push({ name: "gg.json", data: JSON.stringify(info, null, 2) });
  return files;
}

/** 書き出した作品の gg.json に足すもの。読み込んだときに、制作ページの状態を戻す */
type WorkInfo = Pick<
  Project,
  "coverAuto" | "coverInput" | "coverKept" | "coverPast" | "wishes" | "submitKey" | "submittedAs"
> & {
  coverBase: string;
  /** オリジナル素材の名前・ジャンル・フォルダ（ファイルそのものは assets/ に入る） */
  assetLabels: Record<string, string>;
  assetMeta: Record<string, { genre: Genre; folder: string }>;
};

/** 今開いている作品だけを ZIP にする（今のコードと、取り込んだオリジナル素材。前のバージョンは入らない） */
export function exportWork() {
  const { draft } = getStudio();
  const own = ownIdsOf(draft).flatMap((id) => ownById(id) ?? []);
  const info: WorkInfo = {
    coverBase: draft.cover?.base ?? "",
    coverAuto: draft.coverAuto,
    coverInput: draft.coverInput,
    coverKept: draft.coverKept,
    coverPast: draft.coverPast,
    wishes: draft.wishes, // まだコードに入っていない素材の変更
    // 作品の鍵（別のPCでも出し直せるように）。提出用の ZIP には入れない
    submitKey: draft.submitKey,
    submittedAs: draft.submittedAs,
    assetLabels: Object.fromEntries(own.map((a) => [a.id, a.label])),
    assetMeta: Object.fromEntries(own.map(({ id, genre, folder }) => [id, { genre, folder }])),
  };
  const files = submissionFiles(draft);
  const json = files.at(-1)!;
  json.data = JSON.stringify({ ...JSON.parse(String(json.data)), ...info }, null, 2);
  files.push(
    ...own.map((a) => ({ name: `assets/${a.id}.${a.ext}`, data: dataUrlToBytes(a.dataUrl) })),
  );
  download(`work-${folderNameOf(draft)}-${today()}.zip`, makeZip(files), "application/zip");
}

/** 「提出用ZIPをダウンロード」 */
export async function downloadSubmission() {
  if (!readyToSubmit()) return;
  const { description } = readMeta(getStudio().draft.code);
  if (!description.trim() && !(await askOk(NO_HOW_TEXT, "このままダウンロードする"))) return;
  if (!(await readyCover())) return;
  fillAuthor();
  const { draft } = getStudio();
  const zip = makeZip(submissionFiles(draft));
  download(`${draft.memberId}-${folderNameOf(draft)}.zip`, zip, "application/zip");
}

/** 「GitHub の提出フォームを開く」 */
export function openSubmitForm() {
  const { code, gameId, memberId } = getStudio().draft;
  const repo = window.GG_SITE?.repo;
  if (!repo) {
    notify("提出フォームの場所が設定されていません（管理者向け: config.js の repo）");
    return;
  }
  const params = new URLSearchParams({
    template: "submit-game.yml",
    title: `[提出] ${readMeta(code).title || gameId || "作品"}`,
    "member-id": memberId,
    "game-id": gameId,
  });
  window.open(`https://github.com/${repo}/issues/new?${params}`, "_blank", "noopener");
}

// ---------------- 読み込む ----------------

/** gg.json を読む。人が直したかもしれないので、使える値だけを取り出す */
function readInfo(files: ZipFile[]): Partial<WorkInfo> & { id?: string } {
  const file = files.find((f) => f.name.endsWith("gg.json"));
  if (!file) return {};
  try {
    const info = JSON.parse(new TextDecoder().decode(file.data)) ?? {};
    const as = info.submittedAs;
    const canResubmit =
      WORK_KEY_RE.test(info.submitKey ?? "") &&
      MEMBER_ID_RE.test(as?.memberId ?? "") &&
      GAME_ID_RE.test(as?.gameId ?? "");
    return {
      id: String(info.id ?? ""),
      wishes: readWishes(info.wishes),
      coverBase: String(info.coverBase ?? ""),
      coverAuto: info.coverAuto !== false,
      coverInput: readCoverInput(info.coverInput),
      coverKept: Boolean(info.coverKept),
      coverPast: readCoverPast(info.coverPast),
      assetLabels: Object(info.assetLabels),
      assetMeta: Object(info.assetMeta),
      ...(canResubmit && {
        submitKey: info.submitKey,
        submittedAs: { memberId: as.memberId, gameId: as.gameId },
      }),
    };
  } catch {
    return {}; // gg.json が読めなくても続ける
  }
}

/** ZIP の中のオリジナル素材を、全作品で共有のところに入れる（同じ素材がもうあれば、それを使う） */
async function absorb(
  assets: ReturnType<typeof checkPackage>["assets"],
  { assetLabels = {}, assetMeta = {} }: Partial<WorkInfo>,
) {
  const items: ZipAsset[] = [];
  for (const { name, ext, data } of assets) {
    const type = ASSET_TYPES[ext];
    if (!type) continue;
    const meta = assetMeta[name];
    items.push({
      name,
      ext,
      size: data.length,
      dataUrl: await bytesToDataUrl(data, type.mime),
      label: String(assetLabels[name] ?? "").slice(0, LABEL_MAX),
      genre: GENRES[meta?.genre]?.kind === type.kind ? meta.genre : undefined,
      folder: String(meta?.folder ?? ""),
    });
  }
  await refreshOwnAssets();
  for (const a of absorbAssets(items, ownAssets)) await saveOwnAsset(a);
  await refreshOwnAssets();
}

/** 「ZIPから読み込む」。1つの作品は、新しい作品として足す（今の作品は上書きしない） */
export async function importZip(file: File) {
  let files: ZipFile[];
  let result: ReturnType<typeof checkPackage>;
  try {
    files = await readZip(await file.arrayBuffer(), { maxTotal: BACKUP_MAX_BYTES });
    if (files.some((f) => f.name === BACKUP_MARK)) {
      await restoreAll(files);
      return;
    }
    result = checkPackage(files);
  } catch (err) {
    console.error(err);
    notify(`ZIPを読み込めませんでした: ${(err as Error).message}`);
    return;
  }
  if (result.code === null) {
    notify("このZIPには game.js が入っていません");
    return;
  }
  const info = readInfo(files);
  await absorb(result.assets, info);
  const { id, coverBase = "", assetLabels: _labels, assetMeta: _meta, ...fields } = info;
  await createProject({
    ...fields,
    code: result.code,
    gameId: id,
    cover: result.cover && {
      image: await bytesToDataUrl(result.cover, "image/jpeg"),
      base: coverBase,
    },
  });
  toast("ZIPを新しい作品として読み込みました");
  if (result.errors.length)
    notify(`読み込みましたが、直すところがあります:\n${result.errors.join("\n")}`);
  showTab("prompt");
}
