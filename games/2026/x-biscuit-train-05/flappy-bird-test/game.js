/* #GG-NOTES
前回のバージョン: なし
変更点: なし
バグ修正: なし
改善案: なし
*/
GG.defineGame({
  api: 1,
  title: "ぱたぱたバード",
  id: "flappy-bird-test",
  ver: 1,
  author: "x-biscuit-train-05",
  howToPlay: "スペース/Z/クリックで羽ばたいて、土管のすき間を通り抜けよう！",
  timeLimit: 30,
  background: "#87ceeb",

  setup(g) {
    // 背景の装飾（雲と地面）
    this.clouds = [];
    for (let i = 0; i < 4; i++) {
      const cloud = g.add.emoji({
        x: i * 360 + 180,
        y: g.randomInt(100, 260),
        emoji: "☁️",
        size: g.randomInt(80, 120),
        layer: 0,
        hitbox: "none",
        alpha: 0.85,
      });
      cloud.vx = -60;
      this.clouds.push(cloud);
    }

    this.groundY = g.height - 60;
    g.add.box({
      x: g.width / 2,
      y: this.groundY + 30,
      w: g.width,
      h: 60,
      color: "#55aa55",
      layer: 10,
      hitbox: "none",
    });

    // プレイヤー（鳥）
    this.bird = g.add.emoji({
      x: 320,
      y: g.height / 2,
      emoji: "🐥",
      size: 64,
      layer: 30,
      hitbox: { shape: "circle", size: 0.6 },
    });
    this.bird.flip = true; // 右向きにする
    this.gravity = 1500;
    this.jumpSpeed = -520;
    this.bird.vy = 0;

    // 状態管理
    this.pipes = [];
    this.score = 0;
    this.gameOver = false;

    // スコア表示
    this.scoreText = g.add.text({
      x: g.width / 2,
      y: 60,
      text: "0",
      size: 64,
      color: "#ffffff",
      layer: 50,
      hitbox: "none",
    });

    // 1.5秒ごとに土管ペアを生成
    g.every(1.5, () => {
      if (this.gameOver) return;
      const gap = 210; // すき間の広さ
      const pipeW = 90;
      const margin = 120;
      const gapY = g.randomInt(margin + gap / 2, this.groundY - margin - gap / 2);

      // 上の土管
      const topH = gapY - gap / 2;
      const topPipe = g.add.box({
        x: g.width + pipeW,
        y: topH / 2,
        w: pipeW,
        h: topH,
        color: "#2ecc71",
        layer: 20,
      });
      topPipe.vx = -340 - Math.min(180, g.time * 5);
      topPipe.data.passed = false;
      topPipe.data.isTop = true;

      // 下の土管
      const bottomH = this.groundY - (gapY + gap / 2);
      const bottomPipe = g.add.box({
        x: g.width + pipeW,
        y: gapY + gap / 2 + bottomH / 2,
        w: pipeW,
        h: bottomH,
        color: "#2ecc71",
        layer: 20,
      });
      bottomPipe.vx = topPipe.vx;
      bottomPipe.data.isTop = false;

      this.pipes.push(topPipe, bottomPipe);
    });
  },

  update(g, dt) {
    if (this.gameOver) return;

    // 雲のループ
    for (const c of this.clouds) {
      if (c.x < -100) c.x = g.width + 100;
    }

    // ジャンプ入力（ボタンa または クリック）
    if (g.input.pressed("a") || g.input.pointer.pressed) {
      this.bird.vy = this.jumpSpeed;
      g.sound.play("jump");
    }

    // 重力と傾き演出
    this.bird.vy += this.gravity * dt;
    this.bird.angle = Math.max(-30, Math.min(60, this.bird.vy * 0.08));

    // 上下の画面外・地面との衝突判定
    if (this.bird.y > this.groundY - 24 || this.bird.y < 24) {
      this.endGame(g);
      return;
    }

    // 土管との判定・スコア加算・削除
    for (const pipe of this.pipes) {
      if (g.hit(this.bird, pipe)) {
        this.endGame(g);
        return;
      }

      if (pipe.data.isTop && !pipe.data.passed && pipe.x < this.bird.x) {
        pipe.data.passed = true;
        this.score += 1;
        this.scoreText.text = String(this.score);
        g.sound.play("coin");
      }

      if (pipe.x < -120) {
        pipe.destroy();
      }
    }
    this.pipes = this.pipes.filter((p) => p.alive);
  },

  endGame(g) {
    this.gameOver = true;
    g.sound.play("hit");
    g.shake(1.5);
    g.flash("#ff4444");
    g.wait(0.4, () => {
      g.end({ cleared: false, stars: 0 });
    });
  },

  onTimeUp(g) {
    let stars = 1;
    if (this.score >= 8) stars = 2;
    if (this.score >= 14) stars = 3;
    g.end({ cleared: true, stars: stars });
  },
});
