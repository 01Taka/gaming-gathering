// ギャラリーで遊ばれた記録を、統計用のスプレッドシート（tools/play-stats/Code.gs）へ送る。
//   ・1回遊ぶごとに1件。「スタート！」から数え、タイトル画面だけ見て閉じた分は送らない
//   ・いいねは、作品を閉じるときに、開いたときから変わっていれば1件。連打しても、記録は増えない
//   ・名前やメンバーID は送らない。端末の目印は作品ごとに変わるので、同じ人が何を遊んだかは分からない
//   ・作者が自分の作品を遊んだ分は送らない（制作ページが覚えているメンバーID で見分ける）
//   ・送れたと分かるまでブラウザに残し、次にギャラリーを開いたときに送り直す（同じ番号の記録は、集計で1件にする）
import { iconButton, isTouch } from "./touch.ts";
import { el } from "./works.ts";

/** 遊ばれた作品（ビルドが作る config.js の games・samples） */
type PlayedWork = { path: string; key: string; ver: number | null };

/** 送る1件に、いつも入れるもの */
type Common = {
  id: string;
  work: string;
  ver: number | null;
  device: "pc" | "phone";
  mark: string;
  /** 遊び始めた時刻、いいねを決めた（作品を閉じた）時刻 */
  startedAt: number;
};
type LikeRecord = Common & { kind: "like" | "unlike" };
type PlayRecord = Common & {
  kind: "play";
  /** 最後まで・時間切れ・途中でやめた・エラー */
  end: "done" | "timeup" | "quit" | "error";
  cleared: boolean;
  stars: number;
  /** 「スタート！」からの秒。ほかのタブを見ていた時間は入れない */
  sec: number;
  /** 開いてから何回目か */
  round: number;
  /** この端末で、この作品を遊んだ通算の回数 */
  total: number;
};
type StatsRecord = PlayRecord | LikeRecord;

/** 遊んでいる1回 */
type Round = Pick<PlayRecord, "id" | "round" | "total" | "startedAt"> & {
  playedMs: number;
  /** 時計を動かし始めた時刻。止めている間は null */
  since: number | null;
};

/** 開いている作品 */
type Opened = {
  work: PlayedWork;
  frame: HTMLIFrameElement;
  mark: string;
  own: boolean;
  rounds: number;
  round: Round | null;
};

const DEVICE = "gg-play-device"; // この端末の乱数と、作品ごとに遊んだ回数
const LIKES = "gg-likes"; // いいねを付けている作品
const OUTBOX = "gg-play-outbox"; // まだ送れていない記録
const MAX_OUTBOX = 100;
const MAX_SEND = 20;
/** カウントダウンだけで1.8秒かかる。作品のコードが「始まった」を続けて送っても、数えない */
const MIN_GAP_MS = 1500;

export function load<T>(name: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(name) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
export function save(name: string, value: unknown) {
  try {
    localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // 保存できないブラウザでは、このページを開いている間だけ数える
  }
}

export const hex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
export const randomId = () => hex(crypto.getRandomValues(new Uint8Array(8)));

const device = load(DEVICE, { id: "", plays: {} as Record<string, number> });
if (!device.id) device.id = randomId();

/** 端末の目印。端末の乱数だけを送ると、同じ人が遊んだ作品がつながって見えるので、作品と混ぜる */
async function markOf(key: string) {
  const text = new TextEncoder().encode(`${device.id}\n${key}`);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", text)).slice(0, 8));
}

/** この端末で、その作品を遊んだことがあるか */
export const hasPlayed = (key: string) => Boolean(device.plays[key]);

/** 制作ページが覚えている設定（メンバーIDなど）。制作ページを使ったことがなければ空（保存場所は作らない） */
export function studioSetting(name: string): Promise<string> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open("gg-studio");
      open.onupgradeneeded = () => open.transaction?.abort();
      open.onerror = () => resolve("");
      open.onsuccess = () => {
        const db = open.result;
        try {
          const get = db.transaction("drafts").objectStore("drafts").get(`setting:${name}`);
          get.onsuccess = () => resolve(String(get.result ?? ""));
          get.onerror = () => resolve("");
        } catch {
          resolve("");
        }
        db.close(); // 読み終わってから閉じる。開いたままだと、制作ページの更新を止めてしまう
      };
    } catch {
      resolve("");
    }
  });
}

/** 遊ばれた記録を取り、「閉じる」の前にいいねボタンを足す。url が空なら何もしない */
export function watchPlays(url: string, closeButton: HTMLElement) {
  let opened: Opened | null = null;
  if (!url) return { open() {}, close() {}, hold() {} };

  async function send(records: StatsRecord[]) {
    if (!records.length) return;
    try {
      const res = await fetch(url, {
        method: "POST",
        keepalive: true, // ページを閉じても送り切る
        // text/plain にすると、Apps Script へ事前確認（CORS のプリフライト）なしで送れる
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ records }),
      });
      const answer = (await res.json()) as { ok?: boolean };
      if (answer.ok !== true) return;
      // 送っている間に、続きを遊んで書き換わったものは残す
      const sent = new Set(records.map((r) => JSON.stringify(r)));
      save(
        OUTBOX,
        load<StatsRecord[]>(OUTBOX, []).filter((r) => !sent.has(JSON.stringify(r))),
      );
    } catch {
      // ネットがないなど。次に開いたときに送り直す
    }
  }

  /** 送れたと分かるまで残しておき、送る。同じ番号の古い記録は置きかえる */
  function post(record: StatsRecord) {
    const waiting = load<StatsRecord[]>(OUTBOX, []).filter((r) => r.id !== record.id);
    save(OUTBOX, [...waiting, record].slice(-MAX_OUTBOX));
    void send([record]);
  }
  const common = ({ work, mark }: Opened) => ({
    work: work.key,
    ver: work.ver,
    device: isTouch ? ("phone" as const) : ("pc" as const),
    mark,
  });

  function report(
    from: Opened,
    round: Round,
    end: PlayRecord["end"],
    result = { cleared: false, stars: 0 },
  ) {
    if (from.own) return;
    const { id, total, startedAt } = round;
    post({
      ...common(from),
      id,
      kind: "play",
      end,
      ...result,
      sec: Math.round(round.playedMs / 100) / 10,
      round: round.round,
      total,
      startedAt,
    });
  }

  // ---------------- いいね ----------------
  // 作品の枠の外にあるので、作品のコードからは押せない
  const likes = load<Record<string, true>>(LIKES, {});
  const saved = { ...likes }; // 最後に記録したときの状態
  const heart = iconButton("player-like", "heart");
  heart.append(el("span", "", "いいね"));
  heart.setAttribute("aria-label", "いいね");
  heart.hidden = true;
  closeButton.before(heart);

  /** 遊ぶまでは押せない。作者には出さない */
  function showLike() {
    if (!opened) return;
    const { key } = opened.work;
    const liked = Boolean(likes[key]);
    heart.hidden = opened.own || !opened.mark;
    heart.disabled = !liked && !device.plays[key];
    heart.title = heart.disabled ? "遊ぶと押せます" : liked ? "いいねを取り消す" : "いいねを付ける";
    heart.setAttribute("aria-pressed", String(liked));
    if (liked) heart.classList.remove("is-calling");
  }
  heart.addEventListener("click", () => {
    if (!opened) return;
    const { key } = opened.work;
    if (likes[key]) delete likes[key];
    else likes[key] = true;
    heart.classList.remove("is-calling");
    showLike();
    opened.frame.focus(); // 続けてキーボードで遊べるように
  });
  /** いいねが変わっていれば記録する。押すたびに送ると、連打でシートの行が増える */
  function reportLike() {
    if (!opened) return;
    const { key } = opened.work;
    if (likes[key] === saved[key]) return;
    if (likes[key]) saved[key] = true;
    else delete saved[key];
    save(LIKES, saved);
    post({
      ...common(opened),
      id: randomId(),
      kind: likes[key] ? "like" : "unlike",
      startedAt: Date.now(),
    });
  }

  /** 時計を止める。もう止まっていれば false */
  function pause(round: Round) {
    if (round.since === null) return false;
    round.playedMs += performance.now() - round.since;
    round.since = null;
    return true;
  }

  function finish(end: PlayRecord["end"], result?: { cleared: boolean; stars: number }) {
    const round = opened?.round;
    if (!opened || !round) return;
    pause(round);
    opened.round = null;
    report(opened, round, end, result);
  }

  function start() {
    if (!opened || opened.round || !opened.mark) return;
    const { key } = opened.work;
    if (!opened.own) {
      device.plays[key] = (device.plays[key] ?? 0) + 1;
      save(DEVICE, device);
      showLike();
    }
    opened.rounds += 1;
    opened.round = {
      id: randomId(),
      round: opened.rounds,
      total: device.plays[key] ?? 0,
      startedAt: Date.now(),
      playedMs: 0,
      since: document.hidden ? null : performance.now(),
    };
  }

  let lastStart = -Infinity;
  // 作品のコードも同じ形の知らせを送れるので、値は信用せず、範囲に収めてから使う
  window.addEventListener("message", (e: MessageEvent) => {
    if (!opened || e.source !== opened.frame.contentWindow || e.data?.source !== "gg") return;
    const { type, cleared, stars, timeUp } = e.data;
    if (type === "start") {
      if (performance.now() - lastStart < MIN_GAP_MS) return;
      lastStart = performance.now();
      start();
    } else if (type === "result") {
      finish(timeUp === true ? "timeup" : "done", {
        cleared: cleared === true,
        stars: Math.max(0, Math.min(3, Math.round(Number(stars) || 0))),
      });
      // 遊び終わったら、いいねボタンを目立たせる
      heart.classList.toggle("is-calling", !likes[opened.work.key]);
    } else if (type === "error") {
      finish("error");
    }
  });

  // スマホでは、アプリを閉じた瞬間が分からないことがある。画面が隠れた時点で「途中でやめた」と送っておき、
  // 戻って続きを遊んだら、同じ番号で送り直す
  const hide = () => {
    const round = opened?.round;
    if (opened && round && pause(round)) report(opened, round, "quit");
    reportLike();
  };
  let held = false;
  const show = () => {
    const round = opened?.round;
    if (round && round.since === null && !document.hidden && !held) round.since = performance.now();
  };
  document.addEventListener("visibilitychange", () => (document.hidden ? hide() : show()));
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);

  void send(load<StatsRecord[]>(OUTBOX, []).slice(0, MAX_SEND));

  return {
    /** 作品を開いた */
    open(work: PlayedWork, frame: HTMLIFrameElement) {
      const now: Opened = { work, frame, mark: "", own: false, rounds: 0, round: null };
      opened = now;
      heart.hidden = true;
      heart.classList.remove("is-calling");
      // タイトル画面とカウントダウンの間に終わる
      void Promise.all([markOf(work.key), studioSetting("memberId")]).then(([mark, member]) => {
        now.own = member !== "" && work.path.split("/")[2] === member;
        now.mark = mark;
        if (opened === now) showLike();
      });
    },
    /** コメントを書いているあいだは、ゲームも時計も止める */
    hold(on: boolean) {
      held = on;
      if (!on) show();
      else if (opened?.round) pause(opened.round);
    },
    /** 作品を閉じた。遊んでいる途中なら「途中でやめた」 */
    close() {
      finish("quit");
      reportLike();
      opened = null;
    },
  };
}
