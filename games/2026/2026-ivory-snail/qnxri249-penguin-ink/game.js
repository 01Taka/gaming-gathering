/* #GG-NOTES
メッセージ:
- 前回のコードを調べましたが、文法のまちがいは見つかりませんでした。このエラーは「コードが途中で終わっている」という意味なので、コピーや貼り付けのときに後ろが切れた可能性が高いです。制作ページの中身を全部消してから、コードブロックのコピーボタンで貼り直してください。いちばん最後の行が「});」になっていれば、全部入っています
- 貼り直しても同じエラーが出るときは、制作ページに入っているコードの最後の10行くらいを送ってください
変更点: なし
バグ修正:
- 「SyntaxError: expected expression, got end of script」への対応として、途中で切れていない全文を出し直した（コードの文法のまちがいを直したわけではない）
- すべっているかどうかの記録（this.sliding）を、始まるときに最初の値へ戻していなかったのを直した
改善案: なし
*/
GG.defineGame({
  api: 1,
  gameId: "qnxri249",
  meta: {
    ver: 2,
    author: "2026-ivory-snail",
    title: "ペンギン・インクバトル",
    slug: "penguin-ink",
    howToPlay: "矢印かWASDで動き、スペース長押しでインクを撃って、カニより広く床を青くぬろう！",
  },
  imports: [],
  standIns: {},

  controls: "move-space",
  timeLimit: 40,
  background: "#2b3245",

  setup(g) {
    // ---- 決まった数（ここを変えると難しさが変わる） ----
    this.cellSize = 40; // 床のマスの大きさ
    this.topY = 80; // 床が始まる高さ（上は点数の場所）
    this.cols = 32;
    this.rows = 16;
    this.myColor = "#2f8fff";
    this.enemyColor = "#ff9436";

    // ---- 状態を最初の値に戻す ----
    this.cells = []; // 床のマス（壁の場所は null）
    this.counts = [0, 0, 0]; // [ぬっていない, 自分, カニ] のマスの数
    this.bullets = [];
    this.enemyShots = [];
    this.enemies = [];
    this.effects = [];
    this.ink = 100;
    this.inkEmpty = false;
    this.sliding = false; // すべっている間だけ true
    this.hp = 3;
    this.down = false; // やられている間だけ true
    this.safeUntil = 0; // この時刻までは無敵
    this.nextShot = 0;
    this.faceX = 1;
    this.faceY = 0;

    // ---- 壁（c, r は左上のマスの番号、w, h はマスの数） ----
    const walls = [
      { c: 8, r: 3, w: 2, h: 4 },
      { c: 22, r: 9, w: 2, h: 4 },
      { c: 14, r: 7, w: 4, h: 2 },
      { c: 20, r: 2, w: 4, h: 1 },
      { c: 8, r: 13, w: 4, h: 1 },
    ];

    // ---- 床のマスを並べる ----
    const s = this.cellSize;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const inWall = walls.some(
          (k) => c >= k.c && c < k.c + k.w && r >= k.r && r < k.r + k.h
        );
        if (inWall) {
          this.cells.push(null);
          continue;
        }
        const cell = g.add.box({
          x: c * s + s / 2,
          y: this.topY + r * s + s / 2,
          w: s,
          h: s,
          color: "#e8ecf2",
          layer: 0,
          hitbox: "none",
        });
        cell.data.team = 0;
        this.cells.push(cell);
        this.counts[0] += 1;
      }
    }
    this.totalCells = this.counts[0];

    // ---- 壁を作る ----
    for (const k of walls) {
      g.add.box({
        x: (k.c + k.w / 2) * s,
        y: this.topY + (k.r + k.h / 2) * s,
        w: k.w * s,
        h: k.h * s,
        color: "#5b6680",
        layer: 10,
        solid: true,
      });
    }
    // 画面のまわりの壁（上は点数の場所をかねる）
    g.add.box({ x: 640, y: 40, w: 1280, h: 80, color: "#2b3245", layer: 10, solid: true });
    g.add.box({ x: 640, y: 740, w: 1360, h: 40, color: "#2b3245", layer: 10, solid: true });
    g.add.box({ x: -20, y: 400, w: 40, h: 720, color: "#2b3245", layer: 10, solid: true });
    g.add.box({ x: 1300, y: 400, w: 40, h: 720, color: "#2b3245", layer: 10, solid: true });

    // ---- 点数の表示 ----
    this.barWidth = 600;
    this.barLeft = 340;
    g.add.box({ x: 640, y: 48, w: 600, h: 26, color: "#e8ecf2", layer: 10, hitbox: "none" });
    this.myBar = g.add.box({ x: 340, y: 48, w: 1, h: 26, color: this.myColor, layer: 50, hitbox: "none" });
    this.enemyBar = g.add.box({ x: 940, y: 48, w: 1, h: 26, color: this.enemyColor, layer: 50, hitbox: "none" });
    this.myText = g.add.text({ x: 180, y: 48, text: "🐧 0%", size: 34, color: "#8cc4ff", layer: 50, hitbox: "none" });
    this.enemyText = g.add.text({ x: 1100, y: 48, text: "🦀 0%", size: 34, color: "#ffbe85", layer: 50, hitbox: "none" });

    // ---- プレイヤー ----
    this.player = g.add.emoji({
      x: 120,
      y: 400,
      emoji: "🐧",
      size: 56,
      layer: 30,
      hitbox: { shape: "circle", size: 0.65 },
      blocked: true,
    });
    // 撃つ向きの目印
    this.aim = g.add.circle({ x: 190, y: 400, r: 6, color: "#1b2a4a", layer: 40, hitbox: "none" });
    // 頭の上のインクの残りと体力
    this.gaugeBack = g.add.box({ x: 120, y: 356, w: 64, h: 12, color: "#1b2333", layer: 40, hitbox: "none" });
    this.gauge = g.add.box({ x: 120, y: 356, w: 60, h: 8, color: this.myColor, layer: 50, hitbox: "none" });
    this.heartText = g.add.text({ x: 120, y: 338, text: "❤❤❤", size: 16, color: "#e0245e", layer: 50, hitbox: "none" });

    // ---- 始まりの陣地とカニ ----
    this.paint(120, 400, 110, 1);
    this.spawnEnemy(g, 1160, 200);
    this.spawnEnemy(g, 1160, 400);
    this.spawnEnemy(g, 1160, 600);

    // 始まってすぐに出る説明
    const help = g.add.text({
      x: 640,
      y: 670,
      text: "スペース長押しでぬる！ はなすと青い床をすべって回復",
      size: 30,
      color: "#1b2333",
      layer: 50,
      hitbox: "none",
    });
    g.wait(5, () => help.destroy());
  },

  // その場所のマスを返す（壁や外なら null）
  cellAt(x, y) {
    const c = Math.floor(x / this.cellSize);
    const r = Math.floor((y - this.topY) / this.cellSize);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return null;
    return this.cells[r * this.cols + c];
  },

  // その場所の床の色（0: なし、1: 自分、2: カニ）
  teamAt(x, y) {
    const cell = this.cellAt(x, y);
    return cell ? cell.data.team : 0;
  },

  // 円の形に床をぬる
  paint(x, y, radius, team) {
    const s = this.cellSize;
    const c1 = Math.max(0, Math.floor((x - radius) / s));
    const c2 = Math.min(this.cols - 1, Math.floor((x + radius) / s));
    const r1 = Math.max(0, Math.floor((y - radius - this.topY) / s));
    const r2 = Math.min(this.rows - 1, Math.floor((y + radius - this.topY) / s));
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = this.cells[r * this.cols + c];
        if (!cell || cell.data.team === team) continue;
        const dx = cell.x - x;
        const dy = cell.y - y;
        if (dx * dx + dy * dy > radius * radius) continue;
        this.counts[cell.data.team] -= 1;
        this.counts[team] += 1;
        cell.data.team = team;
        cell.color = team === 1 ? this.myColor : this.enemyColor;
      }
    }
  },

  // 床をぬって、インクがはじける演出を出す
  splat(g, x, y, radius, team) {
    this.paint(x, y, radius, team);
    const fx = g.add.circle({
      x: x,
      y: y,
      r: radius,
      color: team === 1 ? this.myColor : this.enemyColor,
      layer: 40,
      hitbox: "none",
    });
    fx.scale = 0.4;
    fx.alpha = 0.7;
    fx.data.age = 0;
    this.effects.push(fx);
  },

  spawnEnemy(g, x, y) {
    const e = g.add.emoji({
      x: x,
      y: y,
      emoji: "🦀",
      size: 54,
      layer: 20,
      hitbox: { shape: "circle", size: 0.75 },
      blocked: true,
    });
    e.data.hp = 3;
    e.data.target = { x: x, y: y };
    e.data.thinkAt = 0; // 次に行き先を決める時刻
    e.data.choseAt = 0; // 最後に行き先を決めた時刻
    e.data.shootAt = g.time + g.random(2, 3.5);
    this.enemies.push(e);
    this.splat(g, x, y, 80, 2);
  },

  // カニの行き先を決める（まだオレンジでない床をえらびやすい）
  chooseTarget(g, e) {
    for (let i = 0; i < 8; i++) {
      const cell = g.pick(this.cells);
      if (!cell) continue;
      e.data.target = { x: cell.x, y: cell.y };
      if (cell.data.team !== 2) break;
    }
    e.data.choseAt = g.time;
    e.data.thinkAt = g.time + g.random(1.5, 3);
  },

  shoot(g) {
    // 少しだけ左右にばらける
    const a = Math.atan2(this.faceY, this.faceX) + g.random(-0.16, 0.16);
    const b = g.add.circle({
      x: this.player.x,
      y: this.player.y,
      r: 10,
      color: "#1668d8",
      layer: 20,
      blocked: true,
    });
    b.vx = Math.cos(a) * 720;
    b.vy = Math.sin(a) * 720;
    b.data.endAt = g.time + g.random(0.3, 0.4);
    this.bullets.push(b);
    g.sound.play("shoot");
  },

  hurtPlayer(g) {
    if (this.down || g.time < this.safeUntil) return;
    this.hp -= 1;
    this.safeUntil = g.time + 0.5;
    g.sound.play("hit");
    g.shake(0.6);
    if (this.hp > 0) return;

    // やられた: まわりがオレンジになり、少しあとに陣地へ戻る
    this.down = true;
    const p = this.player;
    this.splat(g, p.x, p.y, 120, 2);
    g.sound.play("explosion");
    p.vx = 0;
    p.vy = 0;
    p.visible = false;
    g.wait(1.5, () => {
      p.x = 120;
      p.y = 400;
      p.vx = 0;
      p.vy = 0;
      p.visible = true;
      this.hp = 3;
      this.ink = 100;
      this.inkEmpty = false;
      this.down = false;
      this.safeUntil = g.time + 1.5;
      this.splat(g, 120, 400, 110, 1);
      g.sound.play("powerup");
    });
  },

  update(g, dt) {
    this.updatePlayer(g, dt);
    this.updateBullets(g);
    this.updateEnemies(g);
    this.updateEnemyShots(g);
    this.updateEffects(dt);
    this.updateDisplay();
  },

  updatePlayer(g, dt) {
    if (this.down) return;
    const p = this.player;

    // 移動の向き
    let dx = 0;
    let dy = 0;
    if (g.input.isDown("left")) dx -= 1;
    if (g.input.isDown("right")) dx += 1;
    if (g.input.isDown("up")) dy -= 1;
    if (g.input.isDown("down")) dy += 1;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) {
      dx /= len; // ななめでも速さが同じになるようにする
      dy /= len;
      this.faceX = dx;
      this.faceY = dy;
    }

    // インク切れになったら、スペースを離すか少し回復するまで撃てない
    const holding = g.input.isDown("space");
    if (!holding || this.ink >= 30) this.inkEmpty = false;
    if (this.ink < 4) this.inkEmpty = true;
    const shooting = holding && !this.inkEmpty;

    const floor = this.teamAt(p.x, p.y);
    this.sliding = floor === 1 && !shooting;

    // 床の色で速さが変わる
    let speed = 260;
    if (floor === 2) speed = 130;
    if (this.sliding) speed = 440;
    p.vx = dx * speed;
    p.vy = dy * speed;

    if (shooting) {
      if (g.time >= this.nextShot) {
        this.nextShot = g.time + 0.11;
        this.ink -= 4;
        this.shoot(g);
      }
    } else {
      this.ink = Math.min(100, this.ink + (this.sliding ? 70 : 15) * dt);
    }
    if (this.sliding) this.hp = Math.min(3, this.hp + 0.5 * dt);

    // すべっている間は、進む向きに体をたおす
    if (this.sliding) {
      p.angle = (Math.atan2(this.faceY, this.faceX) * 180) / Math.PI + 90;
    } else {
      p.angle = 0;
    }
    p.alpha = g.time < this.safeUntil ? 0.5 : this.sliding ? 0.75 : 1;
  },

  updateBullets(g) {
    for (const b of this.bullets) {
      this.paint(b.x, b.y, 28, 1); // 飛んだあとの床をぬる

      let finished = b.contacts.length > 0 || g.time >= b.data.endAt;
      for (const e of this.enemies) {
        if (!e.alive || !g.hit(b, e)) continue;
        finished = true;
        e.data.hp -= 1;
        if (e.data.hp <= 0) {
          this.splat(g, e.x, e.y, 135, 1);
          g.sound.play("explosion");
          g.shake(0.7);
          e.destroy();
          // 4秒後に新しいカニが出てくる
          g.wait(4, () => this.spawnEnemy(g, 1160, g.pick([200, 400, 600])));
        } else {
          g.sound.play("hit");
        }
        break;
      }

      if (finished) {
        this.splat(g, b.x, b.y, 60, 1);
        b.destroy();
      }
    }
    this.bullets = this.bullets.filter((b) => b.alive);
    this.enemies = this.enemies.filter((e) => e.alive);
  },

  updateEnemies(g) {
    const p = this.player;
    for (const e of this.enemies) {
      // 着いた・時間がたった・壁に当たったら、行き先を決め直す
      const hitWall = e.contacts.length > 0 && g.time > e.data.choseAt + 0.4;
      if (g.time >= e.data.thinkAt || hitWall || g.distance(e, e.data.target) < 25) {
        this.chooseTarget(g, e);
      }
      const speed = this.teamAt(e.x, e.y) === 1 ? 90 : 150;
      g.moveToward(e, e.data.target, speed);
      this.paint(e.x, e.y, 42, 2);

      // カニに体当たりされてもダメージ
      if (!this.down && g.hit(e, p)) this.hurtPlayer(g);

      // 近くにいるプレイヤーをねらって撃つ（すべっている間は見つからない）
      if (g.time >= e.data.shootAt) {
        e.data.shootAt = g.time + g.random(1.6, 2.6);
        if (!this.down && !this.sliding && g.distance(e, p) < 450) {
          const shot = g.add.circle({
            x: e.x,
            y: e.y,
            r: 12,
            color: "#e0661a",
            layer: 20,
            blocked: true,
          });
          g.moveToward(shot, p, 330);
          shot.data.endAt = g.time + 1.3;
          this.enemyShots.push(shot);
        }
      }
    }
  },

  updateEnemyShots(g) {
    for (const shot of this.enemyShots) {
      let finished = shot.contacts.length > 0 || g.time >= shot.data.endAt;
      if (!this.down && g.hit(shot, this.player)) {
        finished = true;
        this.hurtPlayer(g);
      }
      if (finished) {
        this.splat(g, shot.x, shot.y, 55, 2);
        shot.destroy();
      }
    }
    this.enemyShots = this.enemyShots.filter((shot) => shot.alive);
  },

  updateEffects(dt) {
    for (const fx of this.effects) {
      fx.data.age += dt;
      const t = fx.data.age / 0.25; // 0.25秒で消える
      if (t >= 1) {
        fx.destroy();
      } else {
        fx.scale = 0.4 + t * 0.8;
        fx.alpha = 0.7 * (1 - t);
      }
    }
    this.effects = this.effects.filter((fx) => fx.alive);
  },

  updateDisplay() {
    // ぬった割合
    const mine = this.counts[1] / this.totalCells;
    const theirs = this.counts[2] / this.totalCells;
    this.myText.text = "🐧 " + Math.floor(mine * 100) + "%";
    this.enemyText.text = "🦀 " + Math.floor(theirs * 100) + "%";
    const w1 = Math.max(1, this.barWidth * mine);
    const w2 = Math.max(1, this.barWidth * theirs);
    this.myBar.w = w1;
    this.myBar.x = this.barLeft + w1 / 2;
    this.enemyBar.w = w2;
    this.enemyBar.x = this.barLeft + this.barWidth - w2 / 2;

    // プレイヤーについていく表示
    const p = this.player;
    const show = !this.down;
    this.aim.visible = show;
    this.gaugeBack.visible = show;
    this.gauge.visible = show;
    this.heartText.visible = show;
    this.aim.x = p.x + this.faceX * 65;
    this.aim.y = p.y + this.faceY * 65;
    this.gaugeBack.x = p.x;
    this.gaugeBack.y = p.y - 44;
    const gw = Math.max(1, 60 * (this.ink / 100));
    this.gauge.w = gw;
    this.gauge.x = p.x - 30 + gw / 2;
    this.gauge.y = p.y - 44;
    this.gauge.color = this.ink < 25 ? "#ff4d5e" : "#6db8ff";
    this.heartText.x = p.x;
    this.heartText.y = p.y - 62;
    this.heartText.text = "❤".repeat(Math.max(0, Math.ceil(this.hp)));
  },

  onTimeUp(g) {
    const mine = this.counts[1] / this.totalCells;
    const won = this.counts[1] > this.counts[2];
    let stars = 0;
    if (won) {
      stars = 1;
      if (mine >= 0.5) stars = 2;
      if (mine >= 0.65) stars = 3;
    }
    g.end({ cleared: won, stars: stars });
  },
});
