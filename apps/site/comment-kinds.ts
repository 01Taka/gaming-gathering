// 作品へのコメントの種類と長さ。ギャラリー（書く）と制作ページ（読む）で使う。
// 受け口（tools/comments/Code.gs）にも同じ言葉がある
export const COMMENT_KINDS = {
  good: "おもしろかった",
  idea: "こうするともっと良くなりそう",
  bug: "うまく動かなかった",
};
export type CommentKind = keyof typeof COMMENT_KINDS;
export const COMMENT_MAX = 200;
