// サムネイルの絵（ギャラリーとタイトル画面に出る、遊んでいる場面の画像）。
// 「自動で撮る」がオンのあいだは、遊び終わる0.5秒前か、途中で閉じたときの場面が、ゲームから届く（engine の capture.ts）。
// X キーを押すと、オフのあいだも、その場面が届く。
// 最初の1枚はそのままサムネイルになり、2枚目からは候補に足すだけ。候補は新しい6枚まで残り、ピン留めした絵は消えない。
// 作品に保存するものは db.ts の Project
import { coverBytes, hideMeta, setMetaFields } from "../../packages/shared/src/index.ts";
import type { Project } from "./db.ts";
import { editDraft, getStudio } from "./state.ts";
import { toast } from "./ui.ts";

/** 残しておく候補の数 */
export const PAST_MAX = 6;
/** ピン留めできる数。候補の数には入れない */
export const PINS_MAX = 3;

const work = () => getStudio().draft;

/** ゲームの中身。作品ID・名前・説明などを直しただけなら変わらない */
const bodyOf = (code: string) => hideMeta(setMetaFields(code, { gameId: "" }));

// ---------------- 絵を替える ----------------

/** 候補に1枚足す。今のサムネイルが候補の中にあれば先頭のままにし、その次に入れる。あふれたら古いものから消える */
function withShot(image: string, coverPast: string[], now?: string): string[] {
  const rest = coverPast.filter((p) => p !== image);
  const kept = now && now !== image && rest[0] === now ? rest.splice(0, 1) : [];
  return [...kept, image, ...rest].slice(0, PAST_MAX);
}

/** 絵をサムネイルにする。候補の絵は先頭に移し、ピン留めの絵は場所を変えない */
export function chooseCover(image: string) {
  const { coverPast, coverPins } = work();
  editDraft({
    cover: { image },
    ...(!coverPins.includes(image) && { coverPast: withShot(image, coverPast) }),
  });
}

/** 場面を足す。まだサムネイルがなければそれにし、あれば候補に入れる */
function addShot(image: string) {
  const { cover, coverAuto, coverPast, coverPins } = work();
  if ([...coverPast, ...coverPins].includes(image)) return;
  if (cover) editDraft({ coverPast: withShot(image, coverPast, cover.image) });
  else chooseCover(image);
  // 「自動で撮る」をオフにした人には、印を出さない
  if (coverAuto && getStudio().view !== "thumb") editDraft({ coverNew: true });
}

/** 前の版を遊んだときは、今の作品の場面ではないので足さない */
const isNow = (code: string) => bodyOf(code) === bodyOf(work().code);

// 画像は作品のコードが動く枠から届くので、決まった形のもの（coverBytes）だけを受け取る

/** 遊び終わったか、途中で閉じた場面が届いた */
export function addPlayedShot(image: string, code: string) {
  if (work().coverAuto && coverBytes(image) && isNow(code)) addShot(image);
}

/** X キーで撮った場面が届いた。1回遊ぶあいだに何枚でも撮れる */
export function addKeyShot(image: string, code: string) {
  if (!image) return toast("サムネイルは、ゲームが始まってから撮れます");
  if (!coverBytes(image)) return;
  if (!isNow(code)) return toast("前の版の場面は、サムネイルにできません");
  const first = !work().cover;
  addShot(image);
  toast(first ? "📷 サムネイルにしました" : "📷 サムネイルの候補に足しました");
}

/** ピン留めする・外す。外した絵は、新しい候補として戻る */
export function togglePin(image: string) {
  const { cover, coverPast, coverPins } = work();
  if (coverPins.includes(image))
    editDraft({
      coverPins: coverPins.filter((p) => p !== image),
      coverPast: withShot(image, coverPast, cover?.image),
    });
  else if (coverPins.length < PINS_MAX)
    editDraft({
      coverPins: [...coverPins, image],
      coverPast: coverPast.filter((p) => p !== image),
    });
}

// ---------------- 保存してある・読み込んだ値を確かめる ----------------

const usable = (images: unknown): string[] =>
  (Array.isArray(images) ? images : []).filter((image) => coverBytes(image));

/** 今のサムネイル・候補・ピン留め。今のサムネイルは、必ずどちらかの列に入れる */
export function readCovers(p: Partial<Project>) {
  const cover = coverBytes(p.cover?.image) ? { image: p.cover!.image } : null;
  const coverPins = usable(p.coverPins).slice(0, PINS_MAX);
  const past = usable(p.coverPast);
  const coverPast =
    cover && !coverPins.includes(cover.image)
      ? withShot(cover.image, past)
      : past.slice(0, PAST_MAX);
  return { cover, coverPast, coverPins };
}
