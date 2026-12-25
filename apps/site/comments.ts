// ギャラリーの「コメント」。遊んだ作品の作者だけに送る（受け口は tools/comments/Code.gs）。
//   ・一度遊ぶまで押せない。自分の作品・サンプル・作品ID のない古い作品には出さない
//   ・書けるのは合言葉を知っている部員だけ。制作ページで提出したことがあれば、聞かれない
//   ・メンバーID は、本人が選んだときだけ送る
import { GAME_ID_RE } from "../../packages/shared/src/index.ts";
import { COMMENT_KINDS, COMMENT_MAX, type CommentKind } from "./comment-kinds.ts";
import { hasPlayed, hex, load, randomId, save, studioSetting } from "./play-stats.ts";
import { iconButton, isTouch } from "./touch.ts";
import { el } from "./works.ts";

type Work = { path: string; key: string; ver: number | null; title: string };
type Result = { cleared: boolean; timeUp: boolean; stars: number };
type Opened = { work: Work; frame: HTMLIFrameElement; author: string; result: Result | null };
type Answer = { ok?: boolean; id?: string; code?: string; message?: string };

const DEVICE = "gg-comment-device"; // 統計の目印とは別にして、つなげられないようにする
const PASSPHRASE = "gg-comment-passphrase";

/** 「閉じる」の前にボタンを足す。url が空なら何もしない。hold は、書いているあいだゲームを止める */
export function addComments(url: string, closeButton: HTMLElement, hold: (on: boolean) => void) {
  if (!url) return { open() {}, close() {} };
  let opened: Opened | null = null;
  let device = load(DEVICE, "");
  let sending = false;

  const button = iconButton("player-comment", "comment");
  button.append(el("span", "", "コメント"));
  button.setAttribute("aria-label", "コメント");
  button.hidden = true;
  closeButton.before(button);

  // ---------------- 入力の画面 ----------------
  const dialog = el("dialog", "touch-settings comment-dialog");
  dialog.setAttribute("aria-labelledby", "comment-title");
  const form = el("form");
  const heading = el("h2", "", "作者にコメントを送る");
  heading.id = "comment-title";
  const kinds = el("fieldset");
  kinds.append(el("legend", "visually-hidden", "種類"));
  for (const [kind, name] of Object.entries(COMMENT_KINDS)) {
    const box = Object.assign(el("input"), { type: "radio", name: "kind", value: kind });
    box.defaultChecked = kind === "good";
    const label = el("label");
    label.append(box, name);
    kinds.append(label);
  }
  const text = el("textarea");
  text.rows = 4;
  text.maxLength = COMMENT_MAX;
  text.required = true;
  text.setAttribute("aria-label", "コメント");
  const count = el("small", "comment-count");
  const showCount = () => (count.textContent = `${text.value.length} / ${COMMENT_MAX}`);
  text.addEventListener("input", showCount);

  const named = Object.assign(el("input"), { type: "checkbox" });
  const namedText = el("span");
  const namedLabel = el("label", "comment-named");
  namedLabel.append(named, namedText);

  const secret = el("input");
  secret.type = "text";
  secret.autocomplete = "off";
  const secretLabel = el("label", "comment-passphrase");
  secretLabel.append("サークルの合言葉", secret);

  const problem = el("p", "comment-problem");
  problem.setAttribute("role", "alert");
  const cancel = el("button", "plain", "やめる");
  cancel.type = "button";
  const submit = el("button", "", "作者だけに送る");
  submit.type = "submit";
  const buttons = el("div", "comment-buttons");
  buttons.append(cancel, submit);
  form.append(
    heading,
    kinds,
    text,
    count,
    namedLabel,
    secretLabel,
    el("small", "", "作者と管理者だけが読めます。名前や連絡先は書かないでください。"),
    problem,
    buttons,
  );
  const sent = el("div", "comment-sent");
  const done = el("button", "", "とじる");
  done.type = "button";
  sent.append(el("p", "", "送りました。作者が制作ページで読めます。"), done);
  dialog.append(form, sent);
  document.body.append(dialog);

  const clear = () => {
    form.reset();
    showCount();
    problem.textContent = "";
    form.hidden = false;
    sent.hidden = true;
  };
  clear();

  let member = ""; // このブラウザの制作ページが覚えているメンバーID
  button.addEventListener("click", async () => {
    const from = opened;
    if (!from) return;
    hold(true);
    if (!sent.hidden) clear();
    problem.textContent = "";
    namedLabel.hidden = !member;
    namedText.textContent = `自分のメンバーID（${member}）を付ける`;
    secretLabel.hidden = Boolean(await passphrase());
    if (opened === from) dialog.showModal();
    else hold(false);
  });
  for (const b of [cancel, done]) b.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    // 書いている途中の文があるときは、外側を押しただけでは閉じない
    if (e.target === dialog && (!text.value || !sent.hidden)) dialog.close();
  });
  dialog.addEventListener("close", () => {
    hold(false);
    opened?.frame.focus();
  });

  // ---------------- 送る ----------------
  /** 前に合っていた合言葉。なければ、制作ページで提出したときのもの */
  const passphrase = async () => load(PASSPHRASE, "") || (await studioSetting("submitPassphrase"));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!opened || sending) return;
    const { work, author, result } = opened;
    const content = text.value.trim();
    if (!content) {
      problem.textContent = "コメントを書いてください";
      return;
    }
    sending = submit.disabled = true;
    submit.textContent = "送っています…";
    problem.textContent = "";
    if (!device) save(DEVICE, (device = randomId()));
    const kind = new FormData(form).get("kind") as CommentKind;
    const word = secretLabel.hidden ? await passphrase() : secret.value.trim();
    // 同じ文を送り直しても、受け口で1件になるように、中身から番号を作る
    const seed = new TextEncoder().encode([device, work.key, kind, content].join("\n"));
    const id = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", seed)).slice(0, 8));
    const answer = await post(url, {
      action: "add",
      passphrase: word,
      id,
      author,
      gameId: work.key,
      kind,
      text: content,
      ver: work.ver,
      result,
      device: isTouch ? "phone" : "pc",
      mark: device,
      from: member && named.checked ? member : "",
    });
    sending = submit.disabled = false;
    submit.textContent = "作者だけに送る";
    if (answer.ok && answer.id === id) {
      save(PASSPHRASE, word);
      if (opened?.work !== work) return clear(); // 待っているあいだに閉じた
      form.hidden = true;
      sent.hidden = false;
      text.value = "";
      done.focus();
      return;
    }
    if (answer.code === "passphrase") {
      secretLabel.hidden = false;
      secret.focus();
    }
    problem.textContent =
      answer.message ||
      "送れませんでした。インターネットにつながっているか確かめて、もう一度送ってください。";
  });

  // 作品のコードも同じ形の知らせを送れるので、結果の値は受け口で範囲に収める
  window.addEventListener("message", (e: MessageEvent) => {
    if (!opened || e.source !== opened.frame.contentWindow || e.data?.source !== "gg") return;
    const { type, cleared, stars, timeUp } = e.data;
    if (type === "start") {
      opened.result = null;
      button.disabled = false;
      button.title = "";
    }
    if (type === "result")
      opened.result = {
        cleared: cleared === true,
        timeUp: timeUp === true,
        stars: Number(stars) || 0,
      };
  });

  return {
    /** 作品を開いた */
    open(work: Work, frame: HTMLIFrameElement) {
      const author = work.path.split("/")[2];
      const now: Opened = { work, frame, author, result: null };
      opened = now;
      clear();
      button.hidden = true;
      button.disabled = !hasPlayed(work.key);
      button.title = button.disabled ? "遊ぶと押せます" : "";
      if (!GAME_ID_RE.test(work.key)) return;
      void studioSetting("memberId").then((id) => {
        member = id;
        if (opened === now) button.hidden = author === id;
      });
    },
    close() {
      opened = null;
      dialog.close();
    },
  };
}

async function post(url: string, body: Record<string, unknown>): Promise<Answer> {
  try {
    const res = await fetch(url, {
      method: "POST",
      // text/plain にすると、Apps Script へ事前確認（CORS のプリフライト）なしで送れる
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
    });
    return (await res.json()) as Answer;
  } catch {
    return {};
  }
}
