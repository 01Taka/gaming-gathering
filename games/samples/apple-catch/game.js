/* #GG-NOTES
メッセージ: なし
変更点: なし
バグ修正: なし
改善案: なし
*/
// サンプル: りんごキャッチ（集めるゲーム）
GG.defineGame({
  api: 1,
  gameId: "ee7qz2nt",
  meta: {
    author: "sample",
    title: "りんごキャッチ",
    slug: "apple-catch",
    description: "落ちてくる りんごを集めよう。ばくだんに注意！",
  },

  controls: { move: { horizontal: "カゴを動かす" } },
  timeLimit: 30,
  background: "#87ceeb",
  imports: [],
  standIns: {},

  setup(g) {
    this.basket = g.add.emoji({
      x: g.width / 2,
      y: 640,
      emoji: "🧺",
      size: 80,
      layer: 30,
      hitbox: 0.8,
    });
    this.items = [];
    this.caught = 0;
    this.lives = 3;
    this.scoreText = g.add.text({ x: 120, y: 50, text: "りんご 0", size: 36, layer: 50 });
    this.lifeText = g.add.text({
      x: g.width - 140,
      y: 50,
      text: "❤❤❤",
      size: 36,
      color: "red",
      layer: 50,
    });

    // 0.6秒ごとに何かが落ちてくる
    g.every(0.6, () => {
      const isBomb = g.random() < 0.25;
      const item = g.add.emoji({
        x: g.randomInt(60, g.width - 60),
        y: -40,
        emoji: isBomb ? "💣" : "🍎",
        size: 56,
        layer: 20,
        hitbox: { shape: "circle", size: 0.7 }, // 絵文字の余白のぶん、判定を小さくする
      });
      item.vy = g.random(250, 420) + g.time * 6; // 時間がたつほど速くなる
      item.data.bomb = isBomb;
      this.items.push(item);
    });
  },

  update(g, dt) {
    const speed = 600;
    if (g.input.isDown("left")) this.basket.x -= speed * dt;
    if (g.input.isDown("right")) this.basket.x += speed * dt;
    this.basket.x = Math.max(50, Math.min(g.width - 50, this.basket.x));

    for (const item of this.items) {
      if (g.hit(item, this.basket)) {
        if (item.data.bomb) {
          this.lives -= 1;
          g.sound.play("explosion");
          g.shake();
        } else {
          this.caught += 1;
          g.sound.play("coin");
        }
        item.destroy();
      } else if (item.y > g.height + 60) {
        item.destroy();
      }
    }
    this.items = this.items.filter((item) => item.alive);

    this.scoreText.text = "りんご " + this.caught;
    this.lifeText.text = "❤".repeat(Math.max(0, this.lives));

    if (this.lives <= 0) {
      g.end({ cleared: false, stars: 0 });
    }
  },

  onTimeUp(g) {
    let stars = 0;
    if (this.caught >= 10) stars = 1;
    if (this.caught >= 15) stars = 2;
    if (this.caught >= 20) stars = 3;
    g.end({ cleared: this.caught >= 10, stars: stars });
  },
});
