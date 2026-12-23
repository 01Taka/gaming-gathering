// サンプル: ボールよけ（重力・はね返るボール・回る障害物）
GG.defineGame({
  api: 1,
  gameId: "b6xr3tqn",
  meta: {
    author: "sample",
    title: "ボールよけ",
    slug: "ball-dodge",
    description: "はねるボールと回るバーをよけきろう！",
  },

  controls: { move: { horizontal: "移動" }, space: "ジャンプ" },
  timeLimit: 30,
  background: "#fef9ef",

  setup(g) {
    // 床と左右の壁。天井は作らないので、ボールは画面の上から入ってくる
    const walls = [
      { x: 640, y: 690, w: 1280, h: 60 },
      { x: 10, y: 260, w: 20, h: 920 },
      { x: 1270, y: 260, w: 20, h: 920 },
    ];
    for (const w of walls) g.add.box({ ...w, color: "#227c9d", layer: 10, solid: true });

    // 回る障害物。spin は1秒あたりの角度。当たり判定もいっしょに回る
    this.bars = [
      g.add.box({ x: 340, y: 520, w: 170, h: 16, color: "#e63946", layer: 20, spin: 120 }),
      g.add.box({ x: 940, y: 520, w: 170, h: 16, color: "#e63946", layer: 20, spin: -120 }),
    ];

    this.player = g.add.emoji({
      x: 640,
      y: 620,
      emoji: "🐧",
      size: 60,
      layer: 30,
      hitbox: { shape: "circle", size: 0.7 },
      blocked: true,
      gravity: 1800,
    });

    this.balls = [];
    this.lives = 3;
    this.safe = 0; // 0より大きい間は無敵
    this.text = g.add.text({ x: 110, y: 50, text: "", size: 36, color: "red", layer: 50 });

    this.addBall(g);
    g.every(4, () => this.addBall(g));
  },

  addBall(g) {
    const ball = g.add.circle({
      x: g.random(200, g.width - 200),
      y: -40,
      r: g.random(18, 32),
      color: g.pick(["#ff9f1c", "#2ec4b6", "#9b5de5"]),
      layer: 20,
      blocked: true, // 壁に当たる
      gravity: 700, // 落ちる
      bounce: 1, // 同じ速さではね返るので、ずっとはね続ける
    });
    ball.vx = g.pick([-1, 1]) * g.random(150, 260);
    this.balls.push(ball);
  },

  update(g, dt) {
    const p = this.player;
    p.vx = 0;
    if (g.input.isDown("left")) p.vx = -380;
    if (g.input.isDown("right")) p.vx = 380;
    if (g.input.pressed("space") && p.touching.down) {
      p.vy = -700;
      g.sound.play("jump");
    }

    this.safe -= dt;
    p.alpha = this.safe > 0 ? 0.4 : 1;
    const danger = [...this.balls, ...this.bars];
    if (this.safe <= 0 && danger.some((o) => g.hit(p, o))) {
      this.lives -= 1;
      this.safe = 1.5;
      g.sound.play("hit");
      g.shake();
    }

    this.text.text = "❤".repeat(Math.max(0, this.lives));
    if (this.lives <= 0) g.end({ cleared: false, stars: 0 });
  },

  onTimeUp(g) {
    // 残った体力が、そのまま星の数
    g.end({ cleared: true, stars: this.lives });
  },
});
