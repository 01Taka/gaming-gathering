/* #GG-NOTES
前回のバージョン: 1
変更点:
- 作品IDを ink-battle から ink-battle-arena に変更した
バグ修正: なし
改善案: なし
*/
GG.defineGame({
  api: 1,
  meta: {
    ver: 2,
    author: "2026-ivory-snail",
    title: "インクバトル！",
    description: "インクを撃って、自分の色で床を塗りつぶそう！",
  },
  id: "ink-battle-arena",
  controls: { move: "動く", space: "インクを撃つ" },
  timeLimit: 30,
  background: "#eeeeee",

  setup(g) {
    this.cols = 16;
    this.rows = 9;
    this.tiles = [];

    this.playerColor = "#24a9ff";
    this.enemyColor = "#ff4b72";

    this.player = g.add.emoji({
      x: 640,
      y: 360,
      emoji: "🦑",
      size: 62,
      layer: 30,
      hitbox: { shape: "circle", size: 0.65 }
    });

    this.enemy = g.add.emoji({
      x: 1040,
      y: 360,
      emoji: "🐙",
      size: 62,
      layer: 30,
      hitbox: { shape: "circle", size: 0.65 }
    });

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const tile = g.add.box({
          x: x * 80 + 40,
          y: y * 80 + 40,
          w: 79,
          h: 79,
          color: "#d8d8d8",
          layer: 10,
          hitbox: "none"
        });

        tile.data.owner = 0;
        tile.data.tx = x;
        tile.data.ty = y;
        this.tiles.push(tile);
      }
    }

    for (const tile of this.tiles) {
      if (tile.data.tx < 3) {
        tile.data.owner = 1;
        tile.color = this.playerColor;
      }
      if (tile.data.tx > 12) {
        tile.data.owner = 2;
        tile.color = this.enemyColor;
      }
    }

    this.dirX = 1;
    this.dirY = 0;

    this.bullets = [];
    this.scorePlayer = 0;
    this.scoreEnemy = 0;

    this.shotCooldown = 0;
    this.enemyCooldown = 0;

    this.scoreText = g.add.text({
      x: 640,
      y: 28,
      text: "🔵 0%    🔴 0%",
      size: 30,
      color: "#222222",
      layer: 50
    });

    this.message = g.add.text({
      x: 640,
      y: 690,
      text: "青チーム：あなた    赤チーム：敵",
      size: 22,
      color: "#222222",
      layer: 50
    });

    this.paint = (px, py, radius, owner) => {
      for (const tile of this.tiles) {
        const dx = tile.x - px;
        const dy = tile.y - py;

        if (Math.abs(dx) <= radius && Math.abs(dy) <= radius) {
          tile.data.owner = owner;
          tile.color = owner === 1
            ? this.playerColor
            : this.enemyColor;
        }
      }
    };

    this.enemyTimer = g.every(0.35, () => {
      this.paint(this.enemy.x, this.enemy.y, 45, 2);
    });
  },

  update(g, dt) {
    const speed = 330;

    let mx = 0;
    let my = 0;

    if (g.input.isDown("left")) mx -= 1;
    if (g.input.isDown("right")) mx += 1;
    if (g.input.isDown("up")) my -= 1;
    if (g.input.isDown("down")) my += 1;

    if (mx !== 0 || my !== 0) {
      const length = Math.sqrt(mx * mx + my * my);
      mx /= length;
      my /= length;

      this.player.x += mx * speed * dt;
      this.player.y += my * speed * dt;

      this.dirX = mx;
      this.dirY = my;
    }

    this.player.x = Math.max(35, Math.min(1245, this.player.x));
    this.player.y = Math.max(35, Math.min(685, this.player.y));

    this.shotCooldown -= dt;

    if (g.input.isDown("space") && this.shotCooldown <= 0) {
      this.shotCooldown = 0.13;

      const bullet = g.add.circle({
        x: this.player.x + this.dirX * 35,
        y: this.player.y + this.dirY * 35,
        r: 13,
        color: this.playerColor,
        layer: 20,
        hitbox: "circle"
      });

      bullet.vx = this.dirX * 850;
      bullet.vy = this.dirY * 850;
      bullet.data.owner = 1;
      this.bullets.push(bullet);

      g.sound.play("shoot");
    }

    const dx = this.player.x - this.enemy.x;
    const dy = this.player.y - this.enemy.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist > 100) {
      this.enemy.x += dx / dist * 150 * dt;
      this.enemy.y += dy / dist * 150 * dt;
    }

    this.enemyCooldown -= dt;

    if (this.enemyCooldown <= 0) {
      this.enemyCooldown = 0.8;

      if (dist > 0) {
        const bullet = g.add.circle({
          x: this.enemy.x,
          y: this.enemy.y,
          r: 12,
          color: this.enemyColor,
          layer: 20,
          hitbox: "circle"
        });

        bullet.vx = dx / dist * 500;
        bullet.vy = dy / dist * 500;
        bullet.data.owner = 2;

        this.bullets.push(bullet);
      }
    }

    for (const bullet of this.bullets) {
      bullet.x += bullet.vx * dt;
      bullet.y += bullet.vy * dt;

      if (g.offscreen(bullet, 10)) {
        bullet.destroy();
        continue;
      }

      this.paint(
        bullet.x,
        bullet.y,
        bullet.data.owner === 1 ? 55 : 45,
        bullet.data.owner
      );

      if (bullet.data.owner === 2 && g.hit(bullet, this.player)) {
        g.sound.play("hit");
        g.shake(0.3);
        bullet.destroy();
        continue;
      }

      if (bullet.data.owner === 1 && g.hit(bullet, this.enemy)) {
        g.sound.play("hit");
        bullet.destroy();
        continue;
      }

      bullet.destroy();
    }

    this.bullets = this.bullets.filter((b) => b.alive);

    this.scorePlayer = 0;
    this.scoreEnemy = 0;

    for (const tile of this.tiles) {
      if (tile.data.owner === 1) this.scorePlayer++;
      if (tile.data.owner === 2) this.scoreEnemy++;
    }

    const total = this.tiles.length;

    const p = Math.floor(this.scorePlayer / total * 100);
    const e = Math.floor(this.scoreEnemy / total * 100);

    this.scoreText.text =
      "🔵 青 " + p + "%     🔴 赤 " + e + "%";

    if (g.timeLeft < 5) {
      this.message.text = "ラストスパート！！";
    } else if (p > e) {
      this.message.text = "いいぞ！青チームがリード中！";
    } else {
      this.message.text = "もっと塗って逆転しよう！";
    }
  },

  onTimeUp(g) {
    const total = this.tiles.length;

    const p = this.scorePlayer / total;
    const e = this.scoreEnemy / total;

    if (p > e) {
      g.sound.play("powerup");
      g.end({
        cleared: true,
        stars: p >= 0.55 ? 3 : p >= 0.4 ? 2 : 1
      });
    } else {
      g.sound.play("hit");
      g.end({
        cleared: false,
        stars: 0
      });
    }
  }
});
