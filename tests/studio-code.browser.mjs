// 制作ページに貼ったコードの扱いを、本物のブラウザで動かして確かめる（npm run test:browser。先に npm run build）
//   ・終わらないくり返しを止めて、行番号を出す
//   ・送ったフォームを、貼り付けて実行したときに空にする
//   ・サムネイル（名前・説明・操作の説明）を、手と専用の貼り付け欄で変える
import assert from "node:assert/strict";
import { join } from "node:path";

import { choose } from "./studio-page.mjs";
import {
  context,
  frameOf,
  page,
  pageErrors,
  pasteCode,
  pasteWith,
  play,
  run,
  until,
} from "./studio-work.mjs";

await run("studio-code", async () => {
  /** 止めた行に、そのくり返しがあるか */
  const loopedAt = async (text) => {
    const lead = page.locator("#error-lead").getByText("くり返しが終わらない");
    await lead.waitFor({ timeout: 25000 });
    const line = Number(/(\d+) 行目/.exec(await lead.innerText())[1]);
    const code = await page.inputValue("#code");
    assert.ok(code.split("\n")[line - 1].includes(text), `${line} 行目: ${code}`);
  };
  await play("update(g) {\n if (g.time > 0.5) {\n while (true) {} } }");
  await loopedAt("while (true)");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "loop.png") });
  // ゲーム画面は固まらず、エラーの画面が出ている
  await frameOf().locator('[role="alert"]').waitFor();
  // AI に送る文章では、行番号のかわりにコードの行で場所を伝える（AI は meta を知らないので番号がずれる）
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#copy-error");
  const loopAsk = await page.evaluate(() => navigator.clipboard.readText());
  await context.clearPermissions();
  assert.match(loopAsk, /エラー: while のくり返しが/);
  assert.match(loopAsk, /\n→ +while \(true\)/);
  assert.ok(!/\d+ 行目|meta|author/.test(loopAsk), loopAsk);
  // 物を増やし続ける・catch で受け止める くり返しも止まる
  await play(
    "setup(g) { this.a = []; for (;;) { try { while (this.a.push({})) { this.b = 1; } } catch (e) { this.e = e; } } }",
  );
  await loopedAt("this.a.push");
  await frameOf().locator('[role="alert"]').waitFor();
  // 毎コマ重いだけのくり返しは止めない（合わせると2秒をこえても、1コマごとに数え直す）
  await play(
    "update(g) { const t = performance.now(); while (performance.now() - t < 60) {} this.n = (this.n || 0) + 1; if (this.n === 60) window.testDone = true; }",
  );
  await frameOf().waitForFunction(() => window.testDone, null, { timeout: 40000 });
  assert.ok(!(await page.isVisible("#error-box")));

  assert.deepEqual(pageErrors, []);
  console.log("終わらないくり返し: OK");

  // フォームのクリア
  const formGame = (n) =>
    `GG.defineGame({ api: 1, meta: { title: "フォーム", author: "a" }, controls: { space: "x" }, timeLimit: 30, setup() { this.n = ${n}; } });`;
  const purpose = (id) => page.click(`[data-purpose="${id}"]`);
  /** コードが入って、動き出すまで待つ（動き出すとゲーム画面にフォーカスが移るので、入力はそのあと） */
  const placedVer = async (n) => {
    const placed = async () => (await page.inputValue("#code")).includes(`this.n = ${n}`);
    await until(placed, `貼り付け ${n}`);
    await page.locator("#play-status").getByText("を実行中").waitFor();
  };
  // 新しく作る: 作品ができたら空になる（自動で消す設定が切でも）
  await page.click('[data-tab="prompt"]');
  await purpose("bug");
  await page.uncheck("#auto-clear");
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  await page.fill("#pf-new-idea", "ねこのゲーム");
  await page.click("#copy-prompt");
  await pasteCode("コードではない文章");
  await page.locator("#choice-buttons button").click();
  assert.equal(await page.inputValue("#pf-new-idea"), "ねこのゲーム"); // 作品ができなければ残る
  await pasteCode(formGame(1));
  await placedVer(1);
  // できたら「新しく作る」の代わりに「変えたい・足したい」が出て、チャットに続けて書けばよいと伝える
  await page.locator("#chat-guide").waitFor();
  assert.match(
    await page.innerText("#chat-guide"),
    /続けて書いて送ってください[\s\S]*新しいAIで途中から始める/,
  );
  assert.equal(await page.getAttribute('[data-purpose="chat"]', "aria-checked"), "true");
  assert.equal(await page.locator('[data-purpose="new"]').count(), 0);
  assert.ok(await page.isHidden("#copy-prompt"));
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "chat.png") });
  // ここで文章を作らずに、チャットの次の答えを貼っても、新しい版になる
  await pasteCode(formGame(11));
  await placedVer(11);
  assert.match(await page.inputValue("#code"), /ver: 2,/);
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  assert.equal(await page.inputValue("#pf-new-idea"), "");
  await page.click('[data-tab="projects"]');
  await page.locator("#project-list li").first().click();
  await page.locator("#play-status").getByText("を実行中").waitFor();
  // 切なら、送ったフォームも残る
  await purpose("bug");
  await page.fill("#pf-bug-problem", "体力が減る");
  assert.match(
    await page.locator("summary:has(#prompt-length)").innerText(),
    /^送る文章を見る\s?（約 [\d,]+ 文字）$/,
  );
  await page.click("#copy-prompt");
  await pasteCode(formGame(2));
  await placedVer(2);
  assert.equal(await page.inputValue("#pf-bug-problem"), "体力が減る");
  // 入なら消える。コピーしていない状況は残る
  await page.check("#auto-clear");
  await purpose("newai");
  await page.fill("#pf-newai-wish", "ボスを足す");
  await purpose("bug");
  await page.click("#copy-prompt");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "form.png") });
  // 答えを待つあいだに再読み込みしても、消す対象を覚えている
  await until(async () => /保存しました/.test(await page.innerText("#save-status")), "保存");
  await page.reload();
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await page.click('[data-tab="prompt"]');
  assert.equal(await page.inputValue("#pf-bug-problem"), "体力が減る");
  await pasteCode(formGame(3));
  await placedVer(3);
  await until(async () => (await page.inputValue("#pf-bug-problem")) === "", "自動で消える");
  // コピーしたあとに書きかえた欄も残る
  await page.fill("#pf-bug-problem", "音がズレる");
  await page.click("#copy-prompt");
  await page.fill("#pf-bug-problem", "書きかけ");
  await pasteCode(formGame(4));
  await placedVer(4);
  assert.equal(await page.inputValue("#pf-bug-problem"), "書きかけ");
  await purpose("newai");
  assert.equal(await page.inputValue("#pf-newai-wish"), "ボスを足す");
  // ボタン: 今のフォームの文章を全部消す。チェックボックスの設定は残す
  await page.click("#clear-form");
  await choose(page, "すべて消す");
  assert.equal(await page.inputValue("#pf-newai-wish"), "");
  assert.ok(await page.isDisabled("#clear-form"));
  await purpose("assets");
  await page.uncheck("#pf-assets-auto");
  // 補足は、ⓘ を押したときだけ出る
  const tip = page.locator("#purpose-form [data-ui=tip]");
  assert.equal(await tip.locator("[data-ui=tip-body]").isVisible(), false);
  await tip.locator("summary").click();
  assert.match(await tip.locator("[data-ui=tip-body]").innerText(), /「取り込んだ素材」だけ/);
  assert.ok(!(await page.isChecked("#pf-assets-auto"))); // ⓘ を押してもチェックは変わらない
  await page.fill("#pf-assets-usage", "音を鳴らす");
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, "assets-form.png") });
  await page.click("#clear-form");
  await choose(page, "すべて消す");
  assert.equal(await page.inputValue("#pf-assets-usage"), "");
  assert.ok(!(await page.isChecked("#pf-assets-auto")));
  await purpose("bug");
  assert.equal(await page.inputValue("#pf-bug-problem"), "書きかけ");
  assert.deepEqual(pageErrors, []);
  console.log("フォームのクリア: OK");

  // サムネイル: はじめのコードの #GG-SETUP から名前が入り、AI に送る文章には出ない
  const thumbPaste = pasteWith("#thumb-paste");
  const codeHas = (text) =>
    until(async () => (await page.inputValue("#code")).includes(text), `コードに ${text}`);
  const setup =
    "/* #GG-NOTES\n変更点: timeLimit: 60 を 30 に変えた\n*/\n/* #GG-SETUP\ntitle: ねこの魚キャッチ\nslug: cat-fish\n*/\n";
  const thumbGame = (n, extra = "") =>
    `GG.defineGame({\n  api: 1,\n${extra}  controls: { move: "移動" },\n  timeLimit: 30,\n\n  setup() {\n    this.n = ${n};\n  },\n});`;
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  await page.click('[data-view="thumb"]');
  assert.ok(await page.isVisible("#thumb-empty"));
  assert.ok(await page.isHidden("#thumb-form"));
  await pasteCode(setup + thumbGame(1));
  await placedVer(1);
  const first1 = await page.inputValue("#code");
  assert.ok(!first1.includes("#GG-SETUP"));
  for (const t of ['title: "ねこの魚キャッチ"', 'slug: "cat-fish"', 'author: "2026-maple-otter"'])
    assert.ok(first1.includes(t), t);
  await page.click('[data-view="thumb"]');
  assert.equal(await page.inputValue("#game-title"), "ねこの魚キャッチ");
  assert.equal(await page.inputValue("#game-description"), "");
  assert.equal(await page.getAttribute("#thumb-show-controls", "alt"), "矢印・WASD: 移動");
  // 見出しの書体が、sandbox の中のゲームにも届いている
  await until(
    () =>
      page
        .frames()
        .find((f) => f.url().includes("play.html"))
        ?.evaluate(() => [...document.fonts].some((f) => f.status === "loaded")),
    "見出しの書体",
  );
  await page.click('[data-tab="submit"]');
  assert.match(await page.innerText("#checks"), /説明が空です/);
  assert.match(
    await page.innerText("#public-card"),
    /ねこの魚キャッチ\s+作: 2026-maple-otter\s+操作: 移動[\s\S]*（説明なし）/,
  );

  // 手で直すとコードに入り、版は増えない。次に AI のコードを貼っても戻らない
  await page.fill("#game-title", "ねこのおさかな大作戦");
  await page.fill("#game-description", "落ちてくる魚を集めよう");
  await page.locator("#game-description").blur();
  await codeHas('description: "落ちてくる魚を集めよう"');
  await codeHas("ver: 1,");
  assert.match(await page.innerText("#checks"), /落ちてくる魚を集めよう/);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "thumb.png") });
  // ゲームに戻ると、新しいタイトル画面から動かし直す
  await page.click('[data-view="game"]');
  await page.locator("#play-status").getByText("「ねこのおさかな大作戦」を実行中").waitFor();
  if (process.env.SHOTS) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(process.env.SHOTS, "thumb-game.png") });
  }
  await pasteCode(thumbGame(2, '  meta: { title: "AIの名前", description: "AIの説明" },\n'));
  await placedVer(2);
  await codeHas('title: "ねこのおさかな大作戦"');
  await codeHas('description: "落ちてくる魚を集めよう"');
  await codeHas("ver: 2,");
  // 名前だけが違うコードを貼り直しても、版は増えない
  await pasteCode(thumbGame(2));
  await page.locator("#play-status").getByText("を実行中").waitFor();
  await codeHas("ver: 2,");

  // 専用の修正依頼と貼り付け欄: ゲームのコードと依頼文そのものは受け付けない
  await page.click('[data-view="thumb"]');
  const kept = await page.inputValue("#code");
  await page.fill("#thumb-wish", "もっと明るく");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#thumb-copy");
  const thumbAsk = await page.evaluate(() => navigator.clipboard.readText());
  await context.clearPermissions();
  assert.match(thumbAsk, /もっと明るく/);
  assert.match(
    thumbAsk,
    /GG\.defineGame[\s\S]*## 今の #GG-SETUP[\s\S]*title: ねこのおさかな大作戦/,
  );
  for (const [text, reason] of [
    [thumbAsk, /AI に送る文章/],
    [thumbGame(3), /ゲームのコードです/],
    ["こんにちは", /見つかりませんでした/],
  ]) {
    await thumbPaste(text);
    assert.match(await page.innerText("#choice-message"), reason);
    await page.locator("#choice-buttons button").click();
  }
  assert.equal(await page.inputValue("#code"), kept);
  await thumbPaste("```text\n#GG-SETUP\ntitle: おさかなパラダイス\n```");
  await codeHas('title: "おさかなパラダイス"');
  assert.equal(await page.inputValue("#game-title"), "おさかなパラダイス");
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, "thumb-ai.png"), fullPage: true });
  await page.click("#thumb-undo");
  await codeHas('title: "ねこのおさかな大作戦"');
  assert.equal(await page.inputValue("#code"), kept);

  // 操作の説明: 手でも AI の答えでも直せて、次に AI のコードを貼っても残る
  const moveText = page.locator('#thumb-controls [data-control="move"] input');
  const lock = page.locator('#thumb-controls [data-control="move"] [data-ui=control-lock]');
  const shownControls = () => page.getAttribute("#thumb-show-controls", "alt");
  await moveText.fill("ねこを動かす");
  assert.equal(await shownControls(), "矢印・WASD: ねこを動かす"); // 書いている途中も見本に映る
  await moveText.press("Enter");
  await codeHas('controls: { move: "ねこを動かす" }');
  await codeHas("ver: 2,");
  await pasteCode(thumbGame(3));
  await placedVer(3);
  await codeHas('controls: { move: "ねこを動かす" }');
  await codeHas("ver: 3,");
  await page.click('[data-view="thumb"]');
  // 使っていない操作は取り込まない
  await thumbPaste("```text\n#GG-SETUP\nspace: ジャンプ\n```");
  assert.match(await page.innerText("#choice-message"), /この作品で使っていない操作/);
  await page.locator("#choice-buttons button").click();
  await thumbPaste("```text\n#GG-SETUP\nmove: ねこの移動\n```");
  await codeHas('controls: { move: "ねこの移動" }');
  await page.click("#thumb-undo");
  await codeHas('controls: { move: "ねこを動かす" }');
  // ロックすると、AI がどう書いても変わらない。読み込み直しても覚えている
  await lock.click();
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, "controls.png"), fullPage: true });
  await thumbPaste("```text\n#GG-SETUP\nmove: ねこの移動\n```");
  await page.locator("#choice-buttons button").click();
  await until(async () => /保存しました/.test(await page.innerText("#save-status")), "保存");
  await page.reload();
  await page.locator("#play-status").getByText("を実行中").waitFor();
  const dash = (n) => thumbGame(n).replace("移動", "ダッシュ");
  await pasteCode(dash(4));
  await placedVer(4);
  await codeHas('controls: { move: "ねこを動かす" }');
  await page.click('[data-view="thumb"]');
  assert.equal(await lock.getAttribute("aria-pressed"), "true");
  // 外したあと、AI が新しい言葉を書いてきたら替わる
  await lock.click();
  await pasteCode(dash(5).replace("ダッシュ", "回避"));
  await placedVer(5);
  await codeHas('controls: { move: "回避" }');

  // メッセージの未読の印は、新しい版のメッセージが来たときだけ。サムネイルに貼っても、手で直しても付かない
  const messageDot = page.locator("#message-dot");
  const withMessage = (n) => `/* #GG-NOTES\nメッセージ:\n- 遊んでみてね\n*/\n${thumbGame(n)}`;
  await page.click('[data-view="game"]');
  await pasteCode(withMessage(6));
  await placedVer(6);
  await messageDot.waitFor();
  await page.click('[data-view="message"]');
  await page.click('[data-view="thumb"]');
  await thumbPaste("```text\n#GG-SETUP\ntitle: ねこの名前\nmove: ねこの移動\n```");
  await codeHas('title: "ねこの名前"');
  await moveText.fill("ねこを走らせる");
  await moveText.press("Enter");
  await codeHas('controls: { move: "ねこを走らせる" }');
  // 印は版の記録を書き換えたあとに付くので、版の一覧に新しい名前が出るまで待つ
  await page.locator("option", { hasText: "ねこの名前" }).first().waitFor({ state: "attached" });
  await page.waitForTimeout(500);
  assert.equal(await messageDot.count(), 0);
  await pasteCode(withMessage(7));
  await placedVer(7);
  await messageDot.waitFor();
  await page.click('[data-view="thumb"]');
  const last = await page.inputValue("#code");

  // 「貼り付けて実行」に貼ったら、サムネイルのタブへ案内する
  await pasteCode("#GG-SETUP\ntitle: x");
  assert.match(await page.innerText("#choice-message"), /サムネイル/);
  await page.locator("#choice-buttons button").click();
  assert.equal(await page.inputValue("#code"), last);

  // AI が名前を書かなくても動く。あとの版で名前が来たら入る
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  await pasteCode(thumbGame(5));
  await page.locator("#play-status").getByText("「名前のないゲーム」を実行中").waitFor();
  await pasteCode(setup + thumbGame(6));
  await page.locator("#play-status").getByText("「ねこの魚キャッチ」を実行中").waitFor();
  await codeHas('slug: "cat-fish"');
  assert.deepEqual(pageErrors, []);
  console.log("サムネイル: OK");
});
