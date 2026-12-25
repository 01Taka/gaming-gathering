/* #GG-NOTES
メッセージ:
- 足場をのぼって左上の旗を目指すゲームにしました
- 敵は上から踏むと倒せます。落ちるか敵に当たると最初に戻り、3回で失敗です
- 星は5こです。右下の星は少し寄り道が必要です
変更点: なし
バグ修正: なし
改善案: なし
*/

GG.defineGame({
  gameId: "b7vabj3s",
  meta: {
    ver: 1,
    author: "2025-waffle-diary",
    title: "P研ジャンプ",
    slug: "game",
    description: "ゴールしよう",
  },
  imports: [],
  standIns: {},

  api: 1,
  gameId: "b7vabj3s",
  controls: { move: { horizontal: "移動" }, space: "ジャンプ" },
  timeLimit: 30,
  background: "#87ceeb",



  setup(g) {
    // 床と足場 [中心x, 中心y, 幅, 高さ]
    const blocks = [
      [210, 690, 420, 60], [740, 690, 320, 60], [1170, 690, 220, 60],
      [975, 550, 150, 20], [730, 430, 180, 20], [450, 310, 180, 20], [160, 210, 200, 20],
    ];
    for (const [x, y, w, h] of blocks) {
      g.add.box({ x, y, w, h, color: "#8b5a2b", layer: 10, solid: true });
    }
    // 画面の左右の外にある壁
    for (const x of [-20, 1300]) {
      g.add.box({ x, y: 360, w: 40, h: 1440, color: "#8b5a2b", layer: 10, solid: true });
    }

    this.player = g.add.emoji({
      x: 80, y: 600, emoji: "🐱", size: 64, layer: 30,
      hitbox: 0.8, blocked: true, gravity: 1500,
    });
    this.goal = g.add.emoji({ x: 110, y: 168, emoji: "🚩", size: 64, layer: 20, hitbox: 0.6 });

    this.stars = [[500, 520], [975, 505], [730, 375], [450, 255], [1220, 490]].map(([x, y]) =>
      g.add.emoji({ x, y, emoji: "⭐", size: 44, layer: 20, hitbox: 0.8 })
    );

    this.enemies = [
      this.makeEnemy(g, "👾", 820, 636, 620, 860, -110),
      this.makeEnemy(g, "🦇", 560, 200, 270, 580, -150),
    ];

    this.count = 0;
    this.lives = 3;
    this.starText = g.add.text({ x: 110, y: 50, text: "⭐ 0/5", size: 36, layer: 50 });
    this.lifeText = g.add.text({ x: 1160, y: 50, text: "❤❤❤", size: 36, color: "red", layer: 50 });
  },

  makeEnemy(g, emoji, x, y, min, max, speed) {
    const e = g.add.emoji({ x, y, emoji, size: 56, layer: 20, hitbox: 0.6 });
    e.vx = speed;
    e.data.min = min;
    e.data.max = max;
    return e;
  },

  update(g) {
    const p = this.player;
    p.vx = g.input.isDown("left") ? -340 : g.input.isDown("right") ? 340 : 0;
    if (g.input.pressed("space") && p.touching.down) {
      p.vy = -700;
      g.sound.play("jump");
    }

    for (const star of this.stars) {
      if (star.alive && g.hit(p, star)) {
        star.destroy();
        this.count += 1;
        this.starText.text = "⭐ " + this.count + "/5";
        g.sound.play("coin");
      }
    }

    let hurt = p.y > g.height + 40; // 穴に落ちた
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.x < e.data.min) e.vx = Math.abs(e.vx);
      if (e.x > e.data.max) e.vx = -Math.abs(e.vx);
      if (!g.hit(p, e)) continue;
      if (p.vy > 0 && p.y < e.y - 15) {
        e.destroy(); // 上から踏んだ
        p.vy = -500;
        g.sound.play("hit");
      } else {
        hurt = true;
      }
    }

    if (hurt) {
      this.miss(g);
    } else if (g.hit(p, this.goal)) {
      g.sound.play("powerup");
      g.end({
        cleared: true,
        stars: 1 + (this.count >= 3 ? 1 : 0) + (this.count >= 5 ? 1 : 0),
        heading: "ゴール！",
        score: "⭐ " + this.count + "/5",
        message: this.count >= 5 ? "コンプリート！" : "次は星をぜんぶ集めよう",
      });
    }
  },

  miss(g) {
    this.lives -= 1;
    this.lifeText.text = "❤".repeat(Math.max(0, this.lives));
    g.sound.play("explosion");
    g.shake();
    if (this.lives <= 0) {
      g.end({ cleared: false, stars: 0, heading: "ざんねん…" });
      return;
    }
    const p = this.player;
    p.x = 80;
    p.y = 600;
    p.vx = 0;
    p.vy = 0;
  },

  onTimeUp(g) {
    g.end({ cleared: false, stars: 0, heading: "時間切れ", message: "もう一度ちょうせん！" });
  },
});
