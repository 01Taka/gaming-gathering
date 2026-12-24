// ギャラリーの「ピックアップ」。作品を1つずつ大きく見せて、自動で次へ切り替える
//   ・次の作品までのバー（CSS のアニメーション）が、そのままタイマーになる。満ちたら切り替わる。バーが止まれば、切り替えも止まる
//   ・カーソルを乗せている間、指で触れている間、キーボードで選んでいる間は止まる（押す瞬間に変わらないように）
//   ・次の作品は、まだ出ていないものから抽選する。全部出たら、また全部から抽選する。
//     出た作品の記録はこの画面の中だけに持つので、別のページへ移ると消える
//   ・前へ・次へのボタンかスワイプで自分で動かすか、停止ボタンを押したら、再生ボタンを押すまで進めない
//   ・動きを減らす設定の人には、自動で切り替えない（site.css）
import { coverOf, el, keysOf, type SiteWork } from "./works.ts";

/** 自動で切り替わった直後の「遊ぶ」は、前の作品を押そうとしたものなので無視する（ミリ秒） */
const JUST_CHANGED = 400;
/** これより長く横に動かしたら、スワイプとみなす（px） */
const SWIPE = 40;

/** 1番目の作品（0）から始めて、出す順番を決めていく。戻れるように、出た順に覚えておく */
function lottery(count: number) {
  const order = [0];
  let left: number[] = []; // まだ出ていない作品
  for (let i = 1; i < count; i++) left.push(i);
  return (position: number) => {
    while (order.length <= position) {
      const last = order[order.length - 1];
      if (!left.length) left = [...Array(count).keys()];
      // ひと回りした直後に、同じ作品が続かないようにする
      const choices = left.filter((i) => i !== last);
      const drawn = choices[Math.floor(Math.random() * choices.length)];
      left = left.filter((i) => i !== drawn);
      order.push(drawn);
    }
    return order[position];
  };
}

export function showPickup(
  root: HTMLElement,
  works: SiteWork[],
  play: (work: SiteWork, from: HTMLElement) => void,
) {
  if (!works.length) return;
  const at = lottery(works.length);
  let position = 0;
  let changedAt = -Infinity;

  // 全部の作品を同じ場所に重ねておく。高さは一番高いものにそろい、切り替わっても下の一覧が動かない。
  // サムネイルは、作品が増えても重くならないよう、出番の1つ前に読み込む
  const slides = el("div", "pickup-slides");
  const all = works.map((work) => {
    const slide = el("div", "pickup-slide");
    const text = el("div", "pickup-text");
    const button = el("button", "", "▶ 遊ぶ");
    button.type = "button";
    button.addEventListener("click", () => {
      if (performance.now() - changedAt < JUST_CHANGED) return;
      release(); // 隠れると、カーソルが外れたことが伝わらない
      play(work, button);
    });
    text.append(
      el("span", "", "ピックアップ"),
      el("h2", "", work.title),
      el("span", "", work.author ? `作: ${work.author}` : ""),
      el("span", "", keysOf(work)),
      button,
    );
    slide.append(el("span", "cover"), text);
    slides.append(slide);
    return slide;
  });
  root.append(slides);

  const bar = el("div", "pickup-bar");
  const toggle = el("button", "pickup-toggle");
  toggle.type = "button";
  const arrow = (label: string, text: string, step: 1 | -1) => {
    const button = el("button", "", text);
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", () => choose(step));
    return button;
  };
  const back = arrow("前の作品", "←", -1);
  const forward = arrow("次の作品", "→", 1);

  const loaded = new Set<number>();
  function load(i: number) {
    if (loaded.has(i)) return;
    loaded.add(i);
    all[i].firstElementChild?.replaceWith(coverOf(works[i]));
  }
  /** となりの作品へ、横に流して切り替える。step が 0 なら、今の作品を出すだけ */
  function show(step: 1 | -1 | 0) {
    const from = all[at(position)];
    position += step;
    const to = all[at(position)];
    load(at(position));
    if (works.length > 1) load(at(position + 1));
    from.classList.remove("is-on");
    to.classList.add("is-on");
    if (step && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const slide = (node: HTMLElement, start: number, end: number) =>
        node.animate(
          [start, end].map((x) => ({ transform: `translateX(${x}%)`, visibility: "visible" })),
          { duration: 300, easing: "ease-out" },
        );
      slide(from, 0, -100 * step);
      slide(to, 100 * step, 0);
    }
    back.disabled = position === 0;
    bar.replaceChildren(el("span")); // 新しい要素にすると、バーが最初から始まる
  }
  function setStopped(stopped: boolean) {
    root.classList.toggle("is-stopped", stopped);
    // \uFE0E がないと、iPhone では絵文字になる
    toggle.textContent = stopped ? "▶\uFE0E" : "❚❚";
    toggle.title = stopped ? "自動で切り替える" : "切り替えを止める";
    toggle.setAttribute("aria-label", toggle.title);
    // 自動で切り替わっている間は、読み上げソフトに伝えない
    slides.setAttribute("aria-live", stopped ? "polite" : "off");
  }
  function choose(step: 1 | -1) {
    if (position + step < 0) return;
    setStopped(true);
    show(step);
  }
  const release = () => root.classList.remove("is-held");

  show(0);
  if (works.length === 1) return;
  setStopped(false);
  const controls = el("div", "pickup-controls");
  controls.append(toggle, back, forward);
  root.append(bar, controls);

  bar.addEventListener("animationend", () => {
    changedAt = performance.now();
    show(1);
  });
  toggle.addEventListener("click", () => setStopped(!root.classList.contains("is-stopped")));

  // 指のときも、触れると enter、離すと leave が来る
  slides.addEventListener("pointerenter", () => root.classList.add("is-held"));
  slides.addEventListener("pointerleave", release);
  document.addEventListener("visibilitychange", () =>
    root.classList.toggle("is-away", document.hidden),
  );

  let start: PointerEvent | null = null;
  slides.addEventListener("pointerdown", (e) => {
    start = e.pointerType !== "mouse" && e.isPrimary ? e : null;
  });
  slides.addEventListener("pointercancel", () => (start = null));
  slides.addEventListener("pointerup", (e) => {
    if (!start || e.pointerId !== start.pointerId) return;
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) choose(dx < 0 ? 1 : -1);
  });
}
