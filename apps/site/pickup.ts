// ギャラリーの「ピックアップ」。作品を1つずつ大きく見せて、自動で次へ切り替える
//   ・残り時間のバー（CSS のアニメーション）が、そのままタイマーになる。バーが止まれば、切り替えも止まる
//   ・カーソルを乗せている間、指で触れている間、キーボードで選んでいる間は止まる（押す瞬間に変わらないように）
//   ・点のボタンかスワイプで自分で選んだら、もう自動では進めない
//   ・動きを減らす設定の人には、自動で切り替えない（site.css）
import { coverOf, el, keysOf, type SiteWork } from "./works.ts";

/** ピックアップに出す数。6秒ずつなので、ひと回りで1分 */
export const PICKUP_MAX = 10;
/** 自動で切り替わった直後の「遊ぶ」は、前の作品を押そうとしたものなので無視する（ミリ秒） */
const JUST_CHANGED = 400;
/** これより長く横に動かしたら、スワイプとみなす（px） */
const SWIPE = 40;

export function showPickup(
  root: HTMLElement,
  works: SiteWork[],
  play: (work: SiteWork, from: HTMLElement) => void,
) {
  if (!works.length) return;
  let current = 0;
  let changedAt = -Infinity;

  // 全部の作品を同じ場所に重ねておく。高さは一番高いものにそろい、切り替わっても下の一覧が動かない
  const slides = el("div", "pickup-slides");
  for (const work of works) {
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
    slide.append(coverOf(work), text);
    slides.append(slide);
  }
  root.append(slides);

  const bar = el("div", "pickup-bar");
  const toggle = el("button", "pickup-toggle");
  toggle.type = "button";
  const dots = works.map((work, i) => {
    const dot = el("button", "pickup-dot");
    dot.type = "button";
    dot.title = work.title;
    dot.setAttribute("aria-label", work.title);
    dot.addEventListener("click", () => choose(i));
    return dot;
  });

  function show(i: number) {
    current = (i + works.length) % works.length;
    [...slides.children].forEach((s, n) => s.classList.toggle("is-on", n === current));
    dots.forEach((d, n) => d.setAttribute("aria-current", String(n === current)));
    bar.replaceChildren(el("span")); // 新しい要素にすると、バーが最初から始まる
  }
  function setStopped(stopped: boolean) {
    root.classList.toggle("is-stopped", stopped);
    toggle.textContent = stopped ? "▶" : "❚❚";
    toggle.title = stopped ? "自動で切り替える" : "切り替えを止める";
    toggle.setAttribute("aria-label", toggle.title);
    // 自分で選んだときだけ、読み上げソフトに新しい作品を伝える
    slides.setAttribute("aria-live", stopped ? "polite" : "off");
  }
  function choose(i: number) {
    setStopped(true);
    show(i);
  }
  const release = () => root.classList.remove("is-held");

  show(0);
  if (works.length === 1) return;
  setStopped(false);
  const controls = el("div", "pickup-controls");
  controls.append(toggle, ...dots);
  root.append(bar, controls);

  bar.addEventListener("animationend", () => {
    changedAt = performance.now();
    show(current + 1);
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
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) choose(current + (dx < 0 ? 1 : -1));
  });
}
