// 画面の部品を作る・見つける
export const $ = (id: string) => document.getElementById(id)!;

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/** stars 個ぶん光った星を、total 個ならべる */
export function fillStars(box: HTMLElement, stars: number, total: number) {
  box.textContent = "";
  for (let i = 0; i < total; i++) box.append(make("span", i < stars ? "" : "empty", "★"));
}
