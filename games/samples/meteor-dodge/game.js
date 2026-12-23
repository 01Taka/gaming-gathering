// サンプル: いん石よけ（避けるゲーム）
GG.defineGame({
  api: 1,
  gameId: "jv69h9c2",
  meta: {
    author: "sample",
    title: "いん石よけ",
    slug: "meteor-dodge",
    description: "飛んでくる いん石をよけきろう！",
  },

  controls: { move: "ロケットを動かす" },
  timeLimit: 30,
  background: "#0b1026",

  setup(g) {
    // 背景の星
    for (let i = 0; i < 60; i++) {
      const star = g.add.circle({
        x: g.randomInt(0, g.width),
        y: g.randomInt(0, g.height),
        r: g.random(1, 3),
        color: "white",
        layer: 0,
      });
      star.alpha = g.random(0.3, 1);
      star.layer = -1;
    }

    this.rocket = g.add.emoji({ x: g.width / 2, y: 600, emoji: "🚀", size: 64, layer: 30 });
    this.rocket.angle = -45; // 🚀 を上向きにする
    this.meteors = [];
    this.hp = 3;
    this.invincible = 0;
    this.hpText = g.add.text({
      x: 110,
      y: 50,
      text: "HP ❤❤❤",
      size: 34,
      color: "#ff8a80",
      layer: 50,
    });

    this.spawnMeteor = () => {
      const m = g.add.emoji({
        x: g.randomInt(40, g.width - 40),
        y: -50,
        emoji: "☄️",
        size: 60,
        layer: 20,
      });
      m.vy = g.random(300, 450) + g.time * 10;
      m.vx = g.random(-80, 80);
      this.meteors.push(m);
    };
    g.every(0.45, this.spawnMeteor);
  },

  update(g, dt) {
    const speed = 520;
    if (g.input.isDown("left")) this.rocket.x -= speed * dt;
    if (g.input.isDown("right")) this.rocket.x += speed * dt;
    if (g.input.isDown("up")) this.rocket.y -= speed * dt;
    if (g.input.isDown("down")) this.rocket.y += speed * dt;
    this.rocket.x = Math.max(40, Math.min(g.width - 40, this.rocket.x));
    this.rocket.y = Math.max(60, Math.min(g.height - 40, this.rocket.y));

    // ぶつかった直後は少しのあいだ無敵（点滅）
    if (this.invincible > 0) {
      this.invincible -= dt;
      this.rocket.alpha = Math.floor(this.invincible * 10) % 2 === 0 ? 0.3 : 1;
    } else {
      this.rocket.alpha = 1;
    }

    for (const m of this.meteors) {
      if (this.invincible <= 0 && g.hit(m, this.rocket)) {
        this.hp -= 1;
        this.invincible = 1.5;
        m.destroy();
        g.sound.play("hit");
        g.shake(1.5);
        g.flash("red");
      } else if (g.offscreen(m, 80)) {
        m.destroy();
      }
    }
    this.meteors = this.meteors.filter((m) => m.alive);
    this.hpText.text = "HP " + "❤".repeat(Math.max(0, this.hp));

    if (this.hp <= 0) {
      g.sound.play("explosion");
      g.end({ cleared: false, stars: 0 });
    }
  },

  onTimeUp(g) {
    // 生き残ったらクリア。残りHPがそのまま星の数
    g.end({ cleared: true, stars: this.hp });
  },
});
