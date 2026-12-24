// 制作ページ用: 遊んでいるあいだの出来事を残しておき、ゲームから離れた瞬間に、直前の記録として渡す。
// 「ゲームがバグった」で、AI が原因を調べる材料にする。
import { type describeObjects } from "./debug";
import { runtime } from "./runtime";

/** さかのぼる長さ（秒） */
const KEEP_SEC = 10;
/** 残す出来事の数。弾を大量に出す作品などで、増えすぎないように */
const EVENTS_MAX = 400;
/** 物の様子を見て回る間隔（秒）。毎コマ見ると重い */
const WATCH_EVERY_SEC = 1;
const NOTICES_MAX = 20;
/** 同じ組が、これだけ離れてからまた当たったら、別の1回と数える（秒） */
const HIT_GAP_SEC = 0.1;

/** t はゲームの時間、real は始まってからの実際の時間（秒）。early は始まる前（カウントダウン中に setup が動いたとき） */
type PlayEvent = { t: number; real: number; text: string; early?: true };

export class PlayLog {
  private events: PlayEvent[] = [];
  /** 最後に BGM を鳴らし始めたとき。音とのズレを調べるのに要るので、10秒より前でも残す */
  private music: PlayEvent | null = null;
  /** 気づいたこと → はじめて気づいた時刻。10秒に限らず、そのプレイの最初から集める */
  private notices = new Map<string, number>();
  private hits = new WeakMap<object, WeakMap<object, number>>();
  private time = 0;
  private real = 0;
  private lastFrame = 0;
  private started = false;
  private watchAt = 0;

  /** 1コマ進んだ。time はゲームの時間 */
  tick(time: number) {
    const now = performance.now() / 1000;
    if (this.lastFrame) this.real += now - this.lastFrame;
    this.lastFrame = now;
    this.time = time;
    this.started = true;
  }

  /** 止めているあいだは、実際の時間に数えない */
  skipPause() {
    this.lastFrame = 0;
  }

  add(text: string) {
    this.events.push({
      t: this.time,
      real: this.real,
      text,
      ...(!this.started && { early: true }),
    });
    if (this.events.length > EVENTS_MAX) this.events.shift();
  }

  /** BGM を鳴らし始めた */
  startMusic(text: string) {
    this.add(text);
    this.music = this.events.at(-1)!;
  }

  /** 当たっているあいだは毎コマ呼ばれるので、当たり始めだけを残す */
  hit(a: object, b: object, text: () => string) {
    let others = this.hits.get(a);
    if (!others) this.hits.set(a, (others = new WeakMap()));
    if (this.time - (others.get(b) ?? -Infinity) > HIT_GAP_SEC) this.add(text());
    others.set(b, this.time);
  }

  notice(text: string) {
    if (!this.notices.has(text) && this.notices.size < NOTICES_MAX)
      this.notices.set(text, this.time);
  }

  /** ときどき物を見て回り、見えない物などに気づく */
  watch(list: () => ReturnType<typeof describeObjects>) {
    if (this.time < this.watchAt) return;
    this.watchAt = this.time + WATCH_EVERY_SEC;
    for (const o of list()) for (const text of o.hidden) this.notice(`${o.label}: ${text}`);
  }

  record() {
    const round = (sec: number) => Math.round(sec * 100) / 100;
    const rounded = (e: PlayEvent) => ({ ...e, t: round(e.t), real: round(e.real) });
    return {
      time: round(this.time),
      real: round(this.real),
      events: this.events.filter((e) => e.t >= this.time - KEEP_SEC).map(rounded),
      music: this.music && rounded(this.music),
      notices: [...this.notices].map(([text, t]) => ({ text, t: round(t) })),
    };
  }
}

/** ゲームから離れたか（ゲームの外を押した・閉じた）、遊び終わった瞬間の記録を、親ページに送る */
export function sendPlayLog() {
  // 離れたあともゲームは進む。戻ってくるまでは、離れた瞬間の記録を残す
  let away = false;
  const back = () => {
    away = false;
  };
  const send = () => {
    if (away) return;
    const data = runtime.playRecord?.();
    if (data) runtime.post({ source: "gg", type: "play-record", data });
  };
  const leave = () => {
    send();
    away = true;
  };
  window.addEventListener("blur", leave);
  for (const type of ["focus", "pointerdown", "keydown"]) window.addEventListener(type, back);
  return { leave, back, ended: send };
}
