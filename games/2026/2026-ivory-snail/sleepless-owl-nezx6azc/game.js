/* #GG-NOTES
メッセージ:
- 「眠れないフクロウの攻撃を40秒よけきる」というお話にしました。攻撃は、木の葉 → 枝のすきま → 月の光 → 星、の順に変わります
- よけるだけだと一か所にとどまりがちなので、ホットミルク（🥛）を拾う目標を足しました。6回出て、1回5秒で消えます
- 星の数は、よけきると1つ、体力が3以上残っていると+1、ミルクを4つ以上拾うと+1です
- 敵の攻撃の速さや量は、遊んで確かめてください。「2番目の攻撃だけ簡単にして」のように頼めば、攻撃ごとに変えられます
- 次は「こうどう」「みのがす」のようなコマンドを選ぶ場面や、ジャンプでよける攻撃も足せます
変更点: なし
バグ修正: なし
改善案:
- やりたいこと: 弾を、白い枠の中だけに表示する
  妥協した点: 切り抜きができないので、枠の少し外で弾を出したり消したりしている
  ほしい機能: g.add.〇〇 に clip: { x, y, w, h } のように、表示する範囲を決めるオプション
*/
GG.defineGame({
  api: 1,
  gameId: "nezx6azc",
  meta: {
    ver: 1,
    author: "2026-ivory-snail",
    title: "ねむれないフクロウ",
    slug: "sleepless-owl",
    description: "攻撃をよけてミルクを集めよう！",
  },
  imports: [],
  standIns: {},

  controls: { move: "移動" },
  timeLimit: 40,
  background: "#0b0b14",

  setup(g) {
    // よける場所（白い枠の内側）
    this.area = { left: 440, right: 840, top: 290, bottom: 610 };
    const a = this.area;
    const cx = (a.left + a.right) / 2;
    const cy = (a.top + a.bottom) / 2;
    const areaW = a.right - a.left;
    const areaH = a.bottom - a.top;

    // 状態を最初の値に戻す
    this.hp = 5;
    this.milk = 0;
    this.bullets = [];
    this.milks = [];
    this.safeUntil = 0; // この時間までは攻撃を受けない
    this.step = -1; // 今、schedule の何番目か
    this.attack = "none";
    this.nextShot = 0;
    this.shotCount = 0;
    this.gapY = cy;
    this.nextMilk = 4;
    this.milkLeft = 6;

    // 何秒から、どの攻撃をするか
    this.schedule = [
      { at: 0, attack: "none", text: "ねむれない フクロウが あらわれた！" },
      { at: 1.5, attack: "leaf", text: "フクロウは 木の葉を ちらした" },
      { at: 10, attack: "none", text: "ホットミルクを ひろって ねむらせよう" },
      { at: 11.5, attack: "branch", text: "枝の すきまを とおりぬけろ！" },
      { at: 20, attack: "none", text: "フクロウは 月を 見上げている…" },
      { at: 21.5, attack: "moon", text: "うすい光の ばしょから はなれろ！" },
      { at: 29.5, attack: "none", text: "夜空の星が ざわめいている…" },
      { at: 31, attack: "star", text: "フクロウの さいごの 夜ふかし！" },
      { at: 38, attack: "none", text: "フクロウは おおきな あくびをした" },
    ];

    // 枠（壁）
    const t = 6;
    const wall = { color: "white", layer: 10, solid: true };
    g.add.box({ ...wall, x: cx, y: a.top - t / 2, w: areaW + t * 2, h: t });
    g.add.box({ ...wall, x: cx, y: a.bottom + t / 2, w: areaW + t * 2, h: t });
    g.add.box({ ...wall, x: a.left - t / 2, y: cy, w: t, h: areaH + t * 2 });
    g.add.box({ ...wall, x: a.right + t / 2, y: cy, w: t, h: areaH + t * 2 });

    // フクロウ
    this.owl = g.add.emoji({ x: cx, y: 135, emoji: "🦉", size: 110, layer: 20, hitbox: "none" });
    this.sleepMark = g.add.emoji({ x: cx + 85, y: 90, emoji: "💤", size: 44, layer: 40, hitbox: "none" });
    this.sleepMark.visible = false;

    // プレイヤー
    this.player = g.add.emoji({
      x: cx,
      y: cy + 60,
      emoji: "💗",
      size: 34,
      layer: 30,
      hitbox: { shape: "circle", size: 0.6 },
      blocked: true,
    });

    // 文字
    this.messageText = g.add.text({
      x: cx, y: 232, text: "", size: 30, color: "white", layer: 50, hitbox: "none",
    });
    this.hpText = g.add.text({
      x: 540, y: 665, text: "", size: 34, color: "#ff5566", layer: 50, hitbox: "none",
    });
    this.milkText = g.add.text({
      x: 760, y: 665, text: "", size: 30, color: "white", layer: 50, hitbox: "none",
    });
    this.updateLabels();
  },

  update(g, dt) {
    this.movePlayer(g);
    this.updateSchedule(g);

    if (this.attack !== "none" && g.time >= this.nextShot) {
      if (this.attack === "leaf") this.shootLeaf(g);
      if (this.attack === "branch") this.shootBranch(g);
      if (this.attack === "moon") this.shootMoon(g);
      if (this.attack === "star") this.shootStar(g);
      this.shotCount += 1;
    }

    this.updateMilk(g);
    this.updateBullets(g);

    // フクロウをゆらゆらさせる
    this.owl.y = 135 + Math.sin(g.time * 2) * 7;
    this.owl.angle = Math.sin(g.time * 1.3) * 5;
    this.sleepMark.visible = this.milk >= 4;

    // 攻撃を受けた直後は点滅する
    const safe = g.time < this.safeUntil;
    this.player.alpha = safe && Math.floor(g.time * 12) % 2 === 0 ? 0.25 : 1;

    this.updateLabels();

    if (this.hp <= 0) {
      g.end({ cleared: false, stars: 0 });
    }
  },

  movePlayer(g) {
    let dx = 0;
    let dy = 0;
    if (g.input.isDown("left")) dx -= 1;
    if (g.input.isDown("right")) dx += 1;
    if (g.input.isDown("up")) dy -= 1;
    if (g.input.isDown("down")) dy += 1;
    // ななめに動いても速くならないようにする
    const speed = dx !== 0 && dy !== 0 ? 270 * 0.707 : 270;
    this.player.vx = dx * speed;
    this.player.vy = dy * speed;
  },

  updateSchedule(g) {
    const next = this.schedule[this.step + 1];
    if (next && g.time >= next.at) {
      this.step += 1;
      this.attack = next.attack;
      this.nextShot = g.time + 0.3;
      this.shotCount = 0;
      this.messageText.text = next.text;
    }
  },

  // 攻撃1: 上から木の葉が落ちてくる
  shootLeaf(g) {
    const a = this.area;
    // 4枚に1枚は、プレイヤーの真上から落とす
    const aimed = this.shotCount % 4 === 3;
    const leaf = g.add.emoji({
      x: aimed ? this.player.x : g.random(a.left + 15, a.right - 15),
      y: a.top - 25,
      emoji: "🍃",
      size: 34,
      layer: 20,
      hitbox: { shape: "circle", size: 0.5 },
      spin: 150,
    });
    leaf.vx = aimed ? 0 : g.random(-35, 35);
    leaf.vy = g.random(180, 260);
    this.bullets.push(leaf);
    this.nextShot = g.time + 0.26;
  },

  // 攻撃2: すきまのある枝が横から来る（3本ごとに向きが変わる）
  shootBranch(g) {
    const a = this.area;
    const fromRight = Math.floor(this.shotCount / 3) % 2 === 0;
    const halfGap = 48;

    // すきまの位置を、前の枝から少しだけずらす
    let move = g.random(50, 110) * g.pick([-1, 1]);
    if (this.gapY + move < a.top + 70 || this.gapY + move > a.bottom - 70) move = -move;
    this.gapY = Math.max(a.top + 70, Math.min(a.bottom - 70, this.gapY + move));

    const x = fromRight ? a.right + 25 : a.left - 25;
    const vx = fromRight ? -220 : 220;
    const topH = this.gapY - halfGap - a.top;
    const bottomH = a.bottom - (this.gapY + halfGap);
    const parts = [
      { y: a.top + topH / 2, h: topH },
      { y: a.bottom - bottomH / 2, h: bottomH },
    ];
    for (const part of parts) {
      const branch = g.add.box({ x: x, y: part.y, w: 18, h: part.h, color: "#d9a066", layer: 20 });
      branch.vx = vx;
      this.bullets.push(branch);
    }

    // 向きが変わる前は長めに待つ（反対向きの枝が重ならないように）
    const lastOfThree = this.shotCount % 3 === 2;
    this.nextShot = g.time + (lastOfThree ? 2.3 : 1.15);
  },

  // 攻撃3: うすい光で予告してから、月の光が出る
  shootMoon(g) {
    const a = this.area;
    const size = 66;
    const half = size / 2;
    const vertical = this.shotCount % 2 === 0;
    const min = (vertical ? a.left : a.top) + half;
    const max = (vertical ? a.right : a.bottom) - half;
    const target = vertical ? this.player.x : this.player.y;

    // 1本はプレイヤーをねらい、もう1本はランダム
    for (const wanted of [target, g.random(min, max)]) {
      const pos = Math.max(min, Math.min(max, wanted));
      const beam = g.add.box({
        x: vertical ? pos : (a.left + a.right) / 2,
        y: vertical ? (a.top + a.bottom) / 2 : pos,
        w: vertical ? size : a.right - a.left,
        h: vertical ? a.bottom - a.top : size,
        color: "#ffe680",
        layer: 20,
      });
      beam.alpha = 0.2;
      beam.data.beam = true;
      beam.data.fired = false;
      beam.data.fireAt = g.time + 0.75;
      beam.data.endAt = g.time + 1.05;
      this.bullets.push(beam);
    }
    this.nextShot = g.time + 1.1;
  },

  // 攻撃4: 枠の角から、星が扇の形に広がる
  shootStar(g) {
    const a = this.area;
    const corners = [
      { x: a.left + 15, y: a.top + 15 },
      { x: a.right - 15, y: a.top + 15 },
      { x: a.left + 15, y: a.bottom - 15 },
      { x: a.right - 15, y: a.bottom - 15 },
    ];
    // プレイヤーに近すぎる角からは出さない
    const corner = g.pick(corners.filter((c) => g.distance(c, this.player) > 190));
    const centerX = (a.left + a.right) / 2;
    const centerY = (a.top + a.bottom) / 2;
    const base = Math.atan2(centerY - corner.y, centerX - corner.x) + g.random(-0.12, 0.12);

    for (let i = -3; i <= 3; i++) {
      const angle = base + i * 0.25;
      const star = g.add.emoji({
        x: corner.x,
        y: corner.y,
        emoji: "⭐",
        size: 28,
        layer: 20,
        hitbox: { shape: "circle", size: 0.55 },
        spin: 200,
      });
      star.vx = Math.cos(angle) * 190;
      star.vy = Math.sin(angle) * 190;
      this.bullets.push(star);
    }
    g.sound.play("shoot");
    this.nextShot = g.time + 0.95;
  },

  updateBullets(g) {
    const a = this.area;
    for (const b of this.bullets) {
      let dangerous = true;

      if (b.data.beam) {
        dangerous = g.time >= b.data.fireAt;
        if (dangerous && !b.data.fired) {
          b.data.fired = true;
          b.alpha = 0.95;
          g.sound.play("shoot");
        }
        if (g.time >= b.data.endAt) {
          b.destroy();
          continue;
        }
      } else if (
        b.x < a.left - 45 || b.x > a.right + 45 ||
        b.y < a.top - 45 || b.y > a.bottom + 30
      ) {
        b.destroy();
        continue;
      }

      if (dangerous && g.time >= this.safeUntil && g.hit(b, this.player)) {
        this.hp -= 1;
        this.safeUntil = g.time + 1.2;
        g.sound.play("hit");
        g.shake();
      }
    }
    this.bullets = this.bullets.filter((b) => b.alive);
  },

  updateMilk(g) {
    const a = this.area;
    if (this.milkLeft > 0 && g.time >= this.nextMilk) {
      this.milkLeft -= 1;
      this.nextMilk += 6;

      // プレイヤーから少しはなれた場所を探す
      const pos = { x: 0, y: 0 };
      for (let i = 0; i < 20; i++) {
        pos.x = g.random(a.left + 40, a.right - 40);
        pos.y = g.random(a.top + 40, a.bottom - 40);
        if (g.distance(pos, this.player) > 130) break;
      }
      const milk = g.add.emoji({
        x: pos.x, y: pos.y, emoji: "🥛", size: 38, layer: 20, hitbox: { shape: "circle", size: 0.9 },
      });
      milk.data.until = g.time + 5;
      this.milks.push(milk);
    }

    for (const milk of this.milks) {
      const left = milk.data.until - g.time;
      // 消える前に点滅する
      milk.alpha = left < 1.5 && Math.floor(g.time * 8) % 2 === 0 ? 0.3 : 1;
      if (g.hit(milk, this.player)) {
        this.milk += 1;
        g.sound.play(this.milk === 4 ? "powerup" : "coin");
        milk.destroy();
      } else if (left <= 0) {
        milk.destroy();
      }
    }
    this.milks = this.milks.filter((m) => m.alive);
  },

  updateLabels() {
    this.hpText.text = "❤".repeat(Math.max(0, this.hp));
    this.milkText.text = "🥛 " + this.milk + " / 4";
  },

  onTimeUp(g) {
    let stars = 1;
    if (this.hp >= 3) stars += 1;
    if (this.milk >= 4) stars += 1;
    g.end({ cleared: true, stars: stars });
  },
});
