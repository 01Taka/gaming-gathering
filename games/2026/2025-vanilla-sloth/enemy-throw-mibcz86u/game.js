/* #GG-NOTES
メッセージ:
- 敵を持ち上げて、別の敵にぶつけたり、場外に投げ飛ばしたりするゲームにしました。
- 制限時間は35秒、体力は3つにしました。
- 6体以上倒すとクリア、15体以上倒すと星3つになります。
変更点: なし
バグ修正: なし
改善案: なし
*/
GG.defineGame({
  api: 1,
  gameId: "mibcz86u",
  meta: {
    ver: 1,
    author: "2025-vanilla-sloth",
    title: "敵をつかんでぶん投げろ！",
    slug: "enemy-throw",
    description: "敵を投げろ！！",
  },
  imports: [],
  standIns: {},

  controls: {
    move: "移動",
    space: "持ち上げる・投げる"
  },

  timeLimit: 35,
  background: "#14202b",

  setup(g) {
    this.enemies = [];
    this.projectiles = [];
    this.heldEnemy = null;

    this.score = 0;
    this.lives = 3;
    this.invincible = 0;
    this.faceX = 1;
    this.faceY = 0;
    this.finished = false;

    // バトルフィールド
    g.add.box({
      x: 640,
      y: 390,
      w: 1160,
      h: 590,
      color: "#354b58",
      layer: 0
    });

    g.add.box({
      x: 640,
      y: 390,
      w: 1120,
      h: 550,
      color: "#526d69",
      layer: 1
    });

    // フィールドの模様
    for (let x = 140; x <= 1140; x += 100) {
      g.add.box({
        x: x,
        y: 390,
        w: 2,
        h: 550,
        color: "#638079",
        layer: 2
      });
    }

    for (let y = 140; y <= 640; y += 100) {
      g.add.box({
        x: 640,
        y: y,
        w: 1120,
        h: 2,
        color: "#638079",
        layer: 2
      });
    }

    // プレイヤー
    this.player = g.add.emoji({
      x: 640,
      y: 390,
      emoji: "🤖",
      size: 76,
      layer: 30,
      hitbox: 0.75
    });

    // 投げる方向を示す矢印
    this.arrow = g.add.text({
      x: 710,
      y: 390,
      text: "➤",
      size: 38,
      color: "#ffdf64",
      layer: 40
    });

    // 倒した敵の数
    this.scoreText = g.add.text({
      x: 170,
      y: 45,
      text: "撃破数：0体",
      size: 34,
      color: "#ffffff",
      layer: 50
    });

    // 体力
    this.lifeText = g.add.text({
      x: 1100,
      y: 45,
      text: "❤️❤️❤️",
      size: 34,
      layer: 50
    });

    // 現在の操作
    this.helpText = g.add.text({
      x: 640,
      y: 45,
      text: "敵に近づいてスペース",
      size: 28,
      color: "#ffffff",
      layer: 50
    });

    // 最初の敵
    for (let i = 0; i < 5; i++) {
      this.spawnEnemy(g);
    }

    // 敵を追加する
    g.every(0.9, () => {
      if (!this.finished && this.enemies.length < 13) {
        this.spawnEnemy(g);
      }
    });
  },

  // 敵を出現させる
  spawnEnemy(g) {
    const side = g.randomInt(0, 3);

    let x;
    let y;

    if (side === 0) {
      x = g.randomInt(110, 1170);
      y = 130;
    } else if (side === 1) {
      x = 1160;
      y = g.randomInt(130, 650);
    } else if (side === 2) {
      x = g.randomInt(110, 1170);
      y = 650;
    } else {
      x = 120;
      y = g.randomInt(130, 650);
    }

    const enemy = g.add.emoji({
      x: x,
      y: y,
      emoji: g.pick(["👾", "👹", "👻"]),
      size: 62,
      layer: 20,
      hitbox: 0.75
    });

    enemy.data.speed = g.random(85, 125) + g.time * 1.5;

    this.enemies.push(enemy);
  },

  // 一番近くにいる敵を持ち上げる
  grabEnemy(g) {
    let nearest = null;
    let nearestDistance = 115;

    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;

      const distance = g.distance(this.player, enemy);

      if (distance <= nearestDistance) {
        nearest = enemy;
        nearestDistance = distance;
      }
    }

    if (nearest === null) {
      g.sound.play("click", 0.3);
      return;
    }

    this.heldEnemy = nearest;

    this.enemies = this.enemies.filter(
      (enemy) => enemy !== nearest
    );

    nearest.vx = 0;
    nearest.vy = 0;
    nearest.layer = 40;
    nearest.scale = 1.1;

    g.sound.play("powerup", 0.6);
  },

  // 持ち上げた敵を投げる
  throwEnemy(g) {
    const enemy = this.heldEnemy;

    if (enemy === null) return;

    enemy.x = this.player.x + this.faceX * 65;
    enemy.y = this.player.y + this.faceY * 65;

    enemy.vx = this.faceX * 1050;
    enemy.vy = this.faceY * 1050;
    enemy.spin = 720;
    enemy.scale = 1;
    enemy.layer = 20;

    this.projectiles.push(enemy);
    this.heldEnemy = null;

    g.sound.play("shoot", 0.7);
  },

  // 撃破時の演出
  effect(g, x, y, points) {
    const burst = g.add.emoji({
      x: x,
      y: y,
      emoji: "💥",
      size: 90,
      layer: 40
    });

    const text = g.add.text({
      x: x,
      y: y - 55,
      text: "+" + points,
      size: 42,
      color: "#ffdf64",
      layer: 50
    });

    text.vy = -100;

    g.wait(0.35, () => {
      burst.destroy();
    });

    g.wait(0.65, () => {
      text.destroy();
    });
  },

  update(g, dt) {
    if (this.finished) return;

    const p = this.player;

    this.invincible = Math.max(
      0,
      this.invincible - dt
    );

    // プレイヤーの移動
    let dx = 0;
    let dy = 0;

    if (g.input.isDown("left")) dx -= 1;
    if (g.input.isDown("right")) dx += 1;
    if (g.input.isDown("up")) dy -= 1;
    if (g.input.isDown("down")) dy += 1;

    if (dx !== 0 || dy !== 0) {
      const length = Math.sqrt(dx * dx + dy * dy);

      dx /= length;
      dy /= length;

      this.faceX = dx;
      this.faceY = dy;

      const speed = this.heldEnemy ? 310 : 420;

      p.x += dx * speed * dt;
      p.y += dy * speed * dt;
    }

    // 場外に出ないようにする
    p.x = Math.max(110, Math.min(1170, p.x));
    p.y = Math.max(145, Math.min(635, p.y));

    // 投げる方向を表示する
    this.arrow.x = p.x + this.faceX * 78;
    this.arrow.y = p.y + this.faceY * 78;
    this.arrow.angle =
      Math.atan2(this.faceY, this.faceX) * 180 / Math.PI;

    // スペースで持ち上げる・投げる
    if (g.input.pressed("space")) {
      if (this.heldEnemy !== null) {
        this.throwEnemy(g);
      } else {
        this.grabEnemy(g);
      }
    }

    // 持ち上げた敵を頭の上に表示する
    if (this.heldEnemy !== null) {
      this.heldEnemy.x = p.x;
      this.heldEnemy.y = p.y - 60;

      this.arrow.color = "#ffdf64";
      this.helpText.text = "スペースで投げる！";
    } else {
      this.arrow.color = "#ffffff";
      this.helpText.text = "敵に近づいてスペース";
    }

    // 敵がプレイヤーに近づく
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;

      g.moveToward(enemy, p, enemy.data.speed);
    }

    // 投げた敵と、ほかの敵の当たり判定
    for (const projectile of this.projectiles) {
      if (!projectile.alive) continue;

      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;

        if (g.hit(projectile, enemy)) {
          this.effect(g, enemy.x, enemy.y, 2);

          projectile.destroy();
          enemy.destroy();

          this.score += 2;

          g.sound.play("explosion", 0.6);
          g.shake(0.7);
          g.hitStop(0.06);

          break;
        }
      }

      // 敵を場外に投げ飛ばした場合
      if (
        projectile.alive &&
        (
          projectile.x < 60 ||
          projectile.x > 1220 ||
          projectile.y < 95 ||
          projectile.y > 685
        )
      ) {
        this.effect(
          g,
          Math.max(110, Math.min(1170, projectile.x)),
          Math.max(150, Math.min(635, projectile.y)),
          1
        );

        projectile.destroy();
        this.score += 1;

        g.sound.play("coin", 0.6);
      }
    }

    // 敵に触れるとダメージを受ける
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;

      if (
        this.invincible <= 0 &&
        g.hit(p, enemy)
      ) {
        this.lives -= 1;
        this.invincible = 2;

        enemy.destroy();

        g.sound.play("hit", 0.7);
        g.shake(1);

        break;
      }
    }

    // ダメージ直後は点滅する
    p.alpha = this.invincible > 0
      ? (Math.floor(g.time * 12) % 2 === 0 ? 0.35 : 1)
      : 1;

    // 消えた敵を一覧から取り除く
    this.enemies = this.enemies.filter(
      (enemy) => enemy.alive
    );

    this.projectiles = this.projectiles.filter(
      (enemy) => enemy.alive
    );

    // 表示を更新する
    this.scoreText.text = "撃破数：" + this.score + "体";

    this.lifeText.text =
      "❤️".repeat(Math.max(0, this.lives)) +
      "🖤".repeat(3 - Math.max(0, this.lives));

    if (this.lives <= 0) {
      this.finished = true;
      this.helpText.visible = false;

      g.end({
        cleared: false,
        stars: 0,
        score: this.score + "体撃破",
        message: "敵に囲まれないようにしよう！"
      });
    }
  },

  onTimeUp(g) {
    if (this.finished) return;

    this.finished = true;
    this.helpText.visible = false;

    let stars = 0;

    if (this.score >= 6) stars = 1;
    if (this.score >= 10) stars = 2;
    if (this.score >= 15) stars = 3;

    g.end({
      cleared: this.score >= 6,
      stars: stars,
      score: this.score + "体撃破",
      message: stars === 3
        ? "ぶん投げマスター！"
        : stars >= 1
          ? "ナイススロー！"
          : "もう一度挑戦しよう！"
    });
  }
});
