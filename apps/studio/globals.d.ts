/** ビルドが作る config.js（scripts/assemble-gg.mjs） */
interface Window {
  GG_SITE?: {
    /** GitHub の「持ち主/リポジトリ」。なければ "" */
    repo: string;
    engineVersion?: string;
    /** 改善案の送り先（なければ送らない） */
    feedbackUrl?: string;
    /** ワンクリック提出の送り先（なければ、ZIP と GitHub で提出する） */
    submitUrl?: string;
    /** 作品へのコメントの受け口（なければ、コメントを出さない） */
    commentsUrl?: string;
    /** このサイトを作った時刻 */
    builtAt?: number;
    /** 公開されている作品 */
    games?: { path: string; title: string; cover?: boolean; favorite?: boolean }[];
  };
}
