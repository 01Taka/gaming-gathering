// サンプル: あしばジャンプ（壁・床・動く床）
GG.defineGame({
  api: 1,
  gameId: "s4jm8vkt",
  meta: {
    author: "sample",
    title: "あしばジャンプ",
    slug: "step-jump",
    description: "足場をわたって、星を6こ全部あつめよう！",
  },

  controls: { move: { horizontal: "移動" }, space: "ジャンプ" },
  timeLimit: 40,
  background: "#bde0fe",

  setup(g) {
    // 床・壁・足場は solid: true にするだけで、blocked の物が止まる
    const walls = [
      { x: 640, y: 690, w: 1280, h: 60 }, // 床
      { x: 10, y: 360, w: 20, h: 720 }, // 左の壁
      { x: 1270, y: 360, w: 20, h: 720 }, // 右の壁
      { x: 900, y: 610, w: 50, h: 100 }, // とびこえる壁
      { x: 280, y: 540, w: 240, h: 24 },
      { x: 280, y: 290, w: 240, h: 24 },
      { x: 1040, y: 310, w: 260, h: 24 },
    ];
    for (const w of walls) g.add.box({ ...w, color: "#6c584c", layer: 10, solid: true });

    // 動く床は vx を入れて動かす（上に乗ると、いっしょに運ばれる）
    this.lift = g.add.box({
      x: 640,
      y: 420,
      w: 180,
      h: 24,
      color: "#e76f51",
      layer: 10,
      solid: true,
    });
    this.lift.vx = 150;

    this.player = g.add.emoji({
      x: 100,
      y: 600,
      emoji: "🐱",
      size: 60,
      layer: 30,
      hitbox: 0.8,
      blocked: true,
      gravity: 1500,
    });

    this.stars = [
      [280, 480],
      [280, 230],
      [640, 340],
      [900, 520],
      [1040, 250],
      [1160, 620],
    ].map(([x, y]) =>
      g.add.emoji({
        x,
        y,
        emoji: "⭐",
        size: 48,
        layer: 20,
        hitbox: { shape: "circle", size: 0.8 },
      }),
    );
    this.total = this.stars.length;
    this.text = g.add.text({ x: 130, y: 50, text: "", size: 36, layer: 50, hitbox: "none" });
  },

  update(g) {
    const p = this.player;
    p.vx = 0;
    if (g.input.isDown("left")) p.vx = -320;
    if (g.input.isDown("right")) p.vx = 320;

    // 重力（gravity）で自動で落ちる。床に立っているときだけジャンプできる
    if (g.input.pressed("space") && p.touching.down) {
      p.vy = -720;
      g.sound.play("jump");
    }

    if (this.lift.x > 790) this.lift.vx = -150;
    if (this.lift.x < 510) this.lift.vx = 150;

    for (const star of this.stars) {
      if (g.hit(p, star)) {
        star.destroy();
        g.sound.play("coin");
      }
    }
    this.stars = this.stars.filter((star) => star.alive);
    this.text.text = "のこり " + this.stars.length;

    if (this.stars.length === 0) {
      g.end({ cleared: true, stars: g.timeLeft > 15 ? 3 : 2 });
    }
  },

  onTimeUp(g) {
    // 半分より多く集めていたら、星1
    const got = this.total - this.stars.length;
    g.end({ cleared: false, stars: got > this.total / 2 ? 1 : 0 });
  },
});
