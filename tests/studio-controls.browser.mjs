// 使う操作（controls）のお知らせを、本物のブラウザで動かして確かめる（npm run test:browser。先に npm run build）
//   ・使う操作（controls）にない操作が効かず、3回押すと控えめに知らせる
//   ・マウスとキーの両方を使う作品には、最初の1回だけ知らせる
import assert from "node:assert/strict";
import { join } from "node:path";

import { context, frameOf, page, pageErrors, play, run, stored, until } from "./studio-work.mjs";

await run("studio-controls", async () => {
  // 使う操作（controls）にない操作は効かない。3回押したら、控えめに知らせる
  const seen = `(window.testSeen ||= { x: new Set() }); const p = g.input.pointer; window.testSeen.x.add(p.x);
    for (const k of ["up", "space", "shift"]) if (g.input.isDown(k)) window.testSeen[k] = true; if (p.isDown || p.pressed) window.testSeen.mouse = true;`;
  const press = async (key, n) => {
    for (let i = 0; i < n; i++) {
      await page.keyboard.press(key, { delay: 300 }); // 描画の遅い環境でも、1コマより長く押す
      await page.waitForTimeout(200);
    }
  };
  // カウントダウンが終わって動きだすまで。描画が遅いと、ゲームの時間（1.8秒）も伸びるので長めに待つ
  const started = (fn) => frameOf().waitForFunction(fn, null, { timeout: 40000 });
  await play(`controls: { move: "移動" }, update(g) { ${seen} }`);
  await started(() => window.testSeen);
  assert.equal(await page.innerText("#keys"), "矢印・WASD: 移動、X: サムネイルを撮る");
  await press("ArrowUp", 4);
  await press("Space", 2);
  await page.locator("#stage iframe").click();
  assert.ok(await page.isHidden("#input-hint")); // 1〜2回の押しまちがいでは出さない
  await press("Space", 1);
  await page.locator("#input-hint").waitFor();
  assert.deepEqual(
    await frameOf().evaluate(() => {
      const { x, ...keys } = window.testSeen;
      return [[...x], keys];
    }),
    [[640], { up: true }],
  );
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "input-hint.png") });
  await page.click("#input-hint");
  assert.match(await page.innerText("#input-title"), /スペースは、この作品では効きません/);
  assert.match(await page.innerText("#input-reason"), /コードの中ではスペースも使おうとしています/);
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, "input-dialog.png") });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#input-copy");
  await page.locator("#input-dialog").waitFor({ state: "hidden" });
  const asked = await page.evaluate(() => navigator.clipboard.readText());
  await context.clearPermissions(); // このあとは、また貼り付け欄から貼る
  assert.match(asked, /controls に書いていないので/);
  assert.match(asked, /controls に space: "説明" を足して/);

  // コードが使っていない操作なら、問題ではないと伝える
  await play('controls: { click: "押す" }, update(g) { window.testDone = g.input.pointer.x; }');
  await started(() => window.testDone !== undefined);
  assert.ok(await page.isHidden("#input-hint")); // 動かし直すと消える
  await press("Shift", 3);
  await page.click("#input-hint");
  assert.match(await page.innerText("#input-reason"), /問題ではありません/);
  await page.click("#input-close");

  // 左右だけの作品では、上下は効かない。マウスの位置は、押している間だけ変わる
  const look = `const p = g.input.pointer; const s = (window.testSeen ||= {}); s.x = Math.round(p.x);
    for (const k of ["up", "left"]) if (g.input.isDown(k)) s[k] = true; if (p.isDown) s.held = true; if (p.pressed) s.pressed = true;`;
  const seenNow = () => frameOf().evaluate(() => window.testSeen);
  const stageAt = async (rate) => {
    const box = await page.locator("#stage iframe").boundingBox();
    return [box.x + box.width * rate, box.y + box.height / 2];
  };
  for (const [name, held] of [
    ["click", undefined],
    ["drag", true],
  ]) {
    await play(
      `controls: { move: { horizontal: "移動" }, ${name}: "押す" }, update(g) { ${look} }`,
    );
    if (await page.isVisible("#both-ok")) await page.click("#both-ok");
    await started(() => window.testSeen);
    await page.locator("#stage iframe").focus();
    await press("ArrowUp", 1);
    await press("ArrowLeft", 1);
    await page.mouse.move(...(await stageAt(0.25)));
    await page.waitForTimeout(300);
    assert.deepEqual(await seenNow(), { x: 640, left: true }); // 動かしただけでは変わらない
    await page.mouse.down();
    await until(async () => (await seenNow()).pressed, "押した");
    await page.waitForTimeout(300);
    await page.mouse.up();
    const after = await seenNow();
    assert.ok(Math.abs(after.x - 320) <= 3, `x: ${after.x}`);
    assert.equal(after.held, held);
  }
  assert.deepEqual(pageErrors, []);
  console.log("効かない操作のお知らせ: OK");

  // マウスとキーの両方を使う作品には、最初の1回だけ知らせる
  assert.ok(await page.isHidden("#both-box")); // マウスだけの作品では出ない
  await play('controls: { move: "移動", drag: "撃つ" }, update() {}');
  await page.locator("#both-box").waitFor();
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "both.png") });
  await page.click("#both-ok");
  assert.ok(await page.isHidden("#both-box"));
  await until(async () => (await stored()).projects.some((p) => p.toldBoth), "覚える");
  await page.click("#run");
  await page.locator("#play-status").getByText("を実行中").waitFor();
  assert.ok(await page.isHidden("#both-box"));
  assert.deepEqual(pageErrors, []);
  console.log("マウスとキーの両方を使うお知らせ: OK");
});
