// サンプル: ふうせんわり（マウスで遊ぶゲーム）
GG.defineGame({
  api: 1,
  gameId: "u3e9akzy",
  meta: {
    author: "sample",
    title: "ふうせんわり",
    slug: "balloon-pop",
    description: "のぼっていく ふうせんを わろう！ 15こでクリア",
  },

  controls: { click: "ふうせんを割る" },
  timeLimit: 30,
  background: "#fff8e1",

  setup(g) {
    this.balloons = [];
    this.popped = 0;
    this.goal = 15;
    this.countText = g.add.text({
      x: g.width / 2,
      y: 50,
      text: "0 / " + this.goal,
      size: 40,
      color: "#ff7043",
      layer: 50,
    });

    g.every(0.5, () => {
      const b = g.add.emoji({
        x: g.randomInt(80, g.width - 80),
        y: g.height + 60,
        emoji: g.pick(["🎈", "🎈", "🎈", "🟣"]),
        size: g.randomInt(60, 90),
        layer: 20,
      });
      b.vy = -g.random(120, 260);
      this.balloons.push(b);
    });
  },

  update(g) {
    const p = g.input.pointer;

    for (const b of this.balloons) {
      // クリックした場所が ふうせんの近くなら わる
      if (p.pressed && g.distance(p, b) < b.w / 2) {
        this.popped += 1;
        g.sound.play("click");
        const boom = g.add.emoji({ x: b.x, y: b.y, emoji: "💥", size: 70, layer: 40 });
        g.wait(0.2, () => boom.destroy());
        b.destroy();
      } else if (b.y < -80) {
        b.destroy();
      }
    }
    this.balloons = this.balloons.filter((b) => b.alive);
    this.countText.text = this.popped + " / " + this.goal;

    if (this.popped >= this.goal) {
      // 早くクリアするほど星が多い
      let stars = 1;
      if (g.timeLeft >= 5) stars = 2;
      if (g.timeLeft >= 12) stars = 3;
      g.end({ cleared: true, stars: stars });
    }
  },
});
