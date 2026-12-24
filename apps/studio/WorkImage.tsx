import { cx } from "./kit.tsx";

/** 一覧に出す、作品のサムネイル。まだなければ、ギャラリーと同じ紺色 */
export function WorkImage({ image }: { image?: string }) {
  const shape = "aspect-video w-28 flex-none rounded-md";
  if (image) return <img className={cx(shape, "object-cover")} src={image} alt="" />;
  return <div className={cx(shape, "bg-linear-to-b from-(--cover-top) to-(--cover-bottom)")} />;
}
