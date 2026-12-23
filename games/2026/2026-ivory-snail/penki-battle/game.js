/* #GG-NOTES
前回のバージョン: 1
変更点: なし
バグ修正:
- 344行目あたりの文法エラーでゲームが始まらなかったので、敵と味方が「いちばん近い床」を選ぶ if 文を書き直した（遊びの内容は同じ）
改善案: なし
*/
GG.defineGame({
  api: 1,
  meta: {
    ver: 2,
    author: "2026-ivory-snail",
    title: "ペンキだいさくせん",
    description: "ペンキで床を自分の色に塗ろう。自分の色の上でもぐると、速く動けてペンキも補給できる！",
  },
  id: "penki-battle",
  controls: { move: "移動", space: "長押しで発射", shift: "長押しで潜って補給", drag: "ねらって発射" },
  timeLimit: 45,
  background: "#2b2d42",

  setup(g) {
    // ===== 調整しやすい数字 =====
    const TILE = 40; // 床1マスの大きさ
    const COLS = 32;
    const ROWS = 16;
    const TOP = 80; // 床が始まる高さ（上は点数の場所）
    const SHOT_SPEED = 640;
    const SHOT_LIFE = 0.42; // 弾が飛ぶ秒数（長いほど遠くに届く）

    // チーム番号: 0 = まだぬられていない、1 = 味方（オレンジ）、2 = 敵（青）
    this.tileColors = [
      ["#e9ecef", "#dee2e6"],
      ["#ff9f1c", "#ffac38"],
      ["#3a86ff", "#4f94ff"],
    ];
    this.ringColors = ["", "#a34700", "#0b2f80"];
    this.count = [0, 0, 0]; // それぞれの色のマスの数
    this.tiles = [];
    this.shots = [];
    this.splashes = [];
    this.units = [];

    // ===== 床と壁 =====
    // [列, 行, 横のマス数, たてのマス数]。左右対称に置く
    const walls = [
      [9, 3, 2, 3],
      [21, 3, 2, 3],
      [9, 10, 2, 3],
      [21, 10, 2, 3],
      [15, 6, 2, 4],
    ];
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const isWall = walls.some(
          (w) => col >= w[0] && col < w[0] + w[2] && row >= w[1] && row < w[1] + w[3]
        );
        const shade = (row + col) % 2;
        const x = col * TILE + TILE / 2;
        const y = TOP + row * TILE + TILE / 2;
        const box = g.add.box({
          x: x,
          y: y,
          w: TILE,
          h: TILE,
          color: isWall ? "#4a4e69" : this.tileColors[0][shade],
          layer: 10,
          hitbox: "none",
        });
        this.tiles.push({ x: x, y: y, box: box, wall: isWall, team: 0, shade: shade });
        if (!isWall) this.count[0] += 1;
      }
    }
    this.floorTotal = this.count[0];

    // その場所にあるマスを返す（床の外なら null）
    this.tileAt = (x, y) => {
      const col = Math.floor(x / TILE);
      const row = Math.floor((y - TOP) / TILE);
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return null;
      return this.tiles[row * COLS + col];
    };

    // (x, y) のまわりを team の色でぬる
    this.paint = (x, y, radius, team) => {
      const minCol = Math.max(0, Math.floor((x - radius) / TILE));
      const maxCol = Math.min(COLS - 1, Math.floor((x + radius) / TILE));
      const minRow = Math.max(0, Math.floor((y - radius - TOP) / TILE));
      const maxRow = Math.min(ROWS - 1, Math.floor((y + radius - TOP) / TILE));
      for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
          const t = this.tiles[row * COLS + col];
          if (t.wall || t.team === team) continue;
          if (Math.hypot(t.x - x, t.y - y) > radius) continue;
          this.count[t.team] -= 1;
          this.count[team] += 1;
          t.team = team;
          t.box.color = this.tileColors[team][t.shade];
        }
      }
    };

    // ペンキが飛びちる演出
    this.splash = (x, y, team, amount, power) => {
      for (let i = 0; i < amount; i++) {
        const c = g.add.circle({
          x: x,
          y: y,
          r: g.random(4, 10),
          color: this.tileColors[team][0],
          layer: 40,
          hitbox: "none",
        });
        const angle = g.random(0, Math.PI * 2);
        const speed = g.random(power * 0.4, power);
        c.vx = Math.cos(angle) * speed;
        c.vy = Math.sin(angle) * speed;
        this.splashes.push(c);
      }
    };

    // ===== キャラクター =====
    this.addUnit = (team, emoji, x, y, isPlayer) => {
      const ring = g.add.circle({
        x: x,
        y: y,
        r: 24,
        color: this.ringColors[team],
        layer: 20,
      });
      const face = g.add.emoji({
        x: x,
        y: y,
        emoji: emoji,
        size: isPlayer ? 46 : 40,
        layer: isPlayer ? 30 : 20,
        hitbox: "none",
      });
      const unit = {
        team: team,
        isPlayer: isPlayer,
        ring: ring,
        face: face,
        homeX: x,
        homeY: y,
        hp: 100,
        ink: 100,
        dead: 0, // 0より大きい間はやられている
        safe: 0, // 0より大きい間は無敵
        cool: 0, // 次の弾が撃てるまでの秒数
        dive: false,
        dirX: team === 1 ? 1 : -1,
        dirY: 0,
        think: 0,
        goalX: x,
        goalY: y,
        foe: null,
      };
      this.units.push(unit);
      this.paint(x, y, 90, team);
      return unit;
    };
    this.player = this.addUnit(1, "🐧", 100, 300, true);
    this.addUnit(1, "🐤", 100, 500, false);
    this.addUnit(2, "🦀", g.width - 100, 300, false);
    this.addUnit(2, "👾", g.width - 100, 500, false);

    // そこに立てるか（四すみが床の上で、壁でないか）
    this.canStand = (x, y) => {
      const s = 16;
      for (const dx of [-s, s]) {
        for (const dy of [-s, s]) {
          const t = this.tileAt(x + dx, y + dy);
          if (!t || t.wall) return false;
        }
      }
      return true;
    };

    // 横とたてを別々に動かすと、壁にそってすべるように動ける
    this.move = (u, dx, dy) => {
      if (this.canStand(u.ring.x + dx, u.ring.y)) u.ring.x += dx;
      if (this.canStand(u.ring.x, u.ring.y + dy)) u.ring.y += dy;
    };

    // (dirX, dirY) の向きに撃つ。blur は狙いのぶれ
    this.shoot = (u, dirX, dirY, blur) => {
      const angle = Math.atan2(dirY, dirX) + g.random(-blur, blur);
      const shot = g.add.circle({
        x: u.ring.x,
        y: u.ring.y,
        r: 10,
        color: this.ringColors[u.team],
        layer: 20,
      });
      shot.vx = Math.cos(angle) * SHOT_SPEED;
      shot.vy = Math.sin(angle) * SHOT_SPEED;
      shot.data.team = u.team;
      shot.data.life = SHOT_LIFE * g.random(0.8, 1.1);
      shot.data.power = u.isPlayer ? 35 : 20;
      this.shots.push(shot);
    };

    // やられたとき。たおした側の色が大きく広がる
    this.knockOut = (u, byTeam) => {
      u.dead = 2;
      u.ring.visible = false;
      u.face.visible = false;
      this.paint(u.ring.x, u.ring.y, 110, byTeam);
      this.splash(u.ring.x, u.ring.y, byTeam, 16, 420);
      g.sound.play("explosion");
      if (u.isPlayer) {
        g.shake();
        this.showMessage("やられた！", 1.5);
      } else if (byTeam === 1) {
        this.showMessage("たおした！", 0.8);
      }
    };

    // ===== 画面の表示 =====
    this.myText = g.add.text({
      x: 170, y: 50, text: "", size: 32, color: "#ff9f1c", layer: 50, hitbox: "none",
    });
    this.foeText = g.add.text({
      x: g.width - 170, y: 50, text: "", size: 32, color: "#7fb2ff", layer: 50, hitbox: "none",
    });
    g.add.box({ x: 640, y: 50, w: 608, h: 28, color: "#111111", layer: 0, hitbox: "none" });
    this.myBar = g.add.box({
      x: 340, y: 50, w: 1, h: 20, color: "#ff9f1c", layer: 50, hitbox: "none",
    });
    this.foeBar = g.add.box({
      x: 940, y: 50, w: 1, h: 20, color: "#3a86ff", layer: 50, hitbox: "none",
    });
    // プレイヤーの頭の上のゲージ（緑 = 体力、茶色 = ペンキの残り）
    this.hpBar = g.add.box({
      x: 0, y: 0, w: 56, h: 6, color: "#2b9348", layer: 50, hitbox: "none",
    });
    this.inkBar = g.add.box({
      x: 0, y: 0, w: 56, h: 6, color: "#a34700", layer: 50, hitbox: "none",
    });
    this.message = g.add.text({
      x: 640, y: 180, text: "", size: 56, color: "#d00000", layer: 50, hitbox: "none",
    });
    this.messageTime = 0;
    this.showMessage = (text, seconds) => {
      this.message.text = text;
      this.messageTime = seconds;
    };
    this.showMessage("床をたくさんぬろう！", 2);
    this.hurried = false;
  },

  update(g, dt) {
    for (const u of this.units) {
      // ----- やられている間は待って、スタート地点から復活 -----
      if (u.dead > 0) {
        u.dead -= dt;
        if (u.dead > 0) continue;
        u.dead = 0;
        u.hp = 100;
        u.ink = 100;
        u.safe = 1.5;
        u.think = 0;
        u.ring.x = u.homeX;
        u.ring.y = u.homeY;
        u.ring.visible = true;
        u.face.visible = true;
        this.paint(u.homeX, u.homeY, 90, u.team);
      }
      u.cool -= dt;
      u.safe = Math.max(0, u.safe - dt);

      // ----- 足もとの色で速さと体力が変わる -----
      const floor = this.tileAt(u.ring.x, u.ring.y).team;
      const onMine = floor === u.team;
      const onFoe = floor !== 0 && !onMine;
      if (onFoe) {
        // 敵の色の上では体力が減る（これだけではやられない）
        if (u.hp > 30) u.hp = Math.max(30, u.hp - 15 * dt);
      } else {
        u.hp = Math.min(100, u.hp + (onMine ? 20 : 8) * dt);
      }
      let speed = u.isPlayer ? 280 : 180;
      if (onFoe) speed *= 0.5;

      if (u.isPlayer) {
        // ----- プレイヤーの操作 -----
        let mx = 0;
        let my = 0;
        if (g.input.isDown("left")) mx -= 1;
        if (g.input.isDown("right")) mx += 1;
        if (g.input.isDown("up")) my -= 1;
        if (g.input.isDown("down")) my += 1;
        u.dive = g.input.isDown("shift") && onMine;
        if (u.dive) speed *= 1.9;
        if (mx !== 0 || my !== 0) {
          const len = Math.hypot(mx, my);
          u.dirX = mx / len;
          u.dirY = my / len;
          this.move(u, u.dirX * speed * dt, u.dirY * speed * dt);
        }

        const pointer = g.input.pointer;
        const firing = (pointer.isDown || g.input.isDown("space")) && !u.dive;
        if (firing) {
          if (u.cool <= 0 && u.ink >= 4) {
            let ax = u.dirX;
            let ay = u.dirY;
            if (pointer.isDown) {
              // マウスのときはマウスの方向、ボタンのときは向いている方向
              ax = pointer.x - u.ring.x;
              ay = pointer.y - u.ring.y;
            }
            this.shoot(u, ax, ay, 0.1);
            u.ink -= 4;
            u.cool = 0.13;
            g.sound.play("shoot");
          } else if (u.ink < 4 && this.messageTime <= 0) {
            this.showMessage("ペンキ切れ！ Shiftでもぐろう", 0.8);
          }
        } else {
          u.ink = Math.min(100, u.ink + (u.dive ? 80 : 15) * dt);
        }
      } else {
        // ----- コンピューターの動き -----
        u.think -= dt;
        if (u.think <= 0) {
          u.think = g.random(0.6, 1.2);
          // 近くの相手をねらう（もぐっている相手は見えない）
          u.foe = null;
          for (const other of this.units) {
            if (other.team === u.team || other.dead > 0 || other.dive) continue;
            if (g.distance(u.ring, other.ring) < 260 && g.random() < 0.6) u.foe = other;
          }
          // まだ自分の色でない床を、近いものから選ぶ
          let best = Infinity;
          for (let i = 0; i < 12; i++) {
            const t = g.pick(this.tiles);
            if (t.wall || t.team === u.team) continue;
            const d = Math.hypot(t.x - u.ring.x, t.y - u.ring.y);
            const isNearer = best > d;
            if (isNearer) {
              best = d;
              u.goalX = t.x;
              u.goalY = t.y;
            }
          }
        }
        const gx = u.goalX - u.ring.x;
        const gy = u.goalY - u.ring.y;
        const len = Math.hypot(gx, gy);
        if (len > 20) {
          u.dirX = gx / len;
          u.dirY = gy / len;
          this.move(u, u.dirX * speed * dt, u.dirY * speed * dt);
        }
        if (u.foe && (u.foe.dead > 0 || u.foe.dive)) u.foe = null;
        if (u.cool <= 0) {
          if (u.foe) {
            this.shoot(u, u.foe.ring.x - u.ring.x, u.foe.ring.y - u.ring.y, 0.25);
          } else {
            this.shoot(u, u.dirX, u.dirY, 0.5);
          }
          u.cool = u.team === 1 ? 0.3 : 0.5; // 連射の間隔（右が敵。大きいほど弱い）
        }
      }

      // ----- 見た目 -----
      u.face.x = u.ring.x;
      u.face.y = u.ring.y;
      u.face.scale = u.dive ? 0.6 : 1;
      const blink = u.safe > 0 && Math.floor(g.time * 10) % 2 === 0;
      u.face.alpha = u.dive || blink ? 0.4 : 1;
      u.ring.alpha = u.dive ? 0.25 : 1;
    }

    // ===== 弾 =====
    for (const shot of this.shots) {
      const team = shot.data.team;
      shot.data.life -= dt;
      const t = this.tileAt(shot.x, shot.y);
      if (!t || t.wall) {
        this.splash(shot.x, shot.y, team, 2, 150);
        shot.destroy();
        continue;
      }
      this.paint(shot.x, shot.y, 29, team); // 飛んでいる間も下をぬる
      for (const u of this.units) {
        if (u.team === team || u.dead > 0 || u.safe > 0) continue;
        if (!g.hit(shot, u.ring)) continue;
        u.hp -= shot.data.power;
        shot.data.life = 0;
        if (u.isPlayer || team === 1) g.sound.play("hit");
        if (u.hp <= 0) this.knockOut(u, team);
        break;
      }
      if (shot.data.life <= 0) {
        this.paint(shot.x, shot.y, 58, team); // 落ちたところは大きくぬる
        this.splash(shot.x, shot.y, team, 3, 180);
        shot.destroy();
      }
    }
    this.shots = this.shots.filter((s) => s.alive);

    // ===== 飛びちり =====
    for (const c of this.splashes) {
      c.alpha = Math.max(0, c.alpha - dt * 2.5);
      if (c.alpha <= 0) c.destroy();
    }
    this.splashes = this.splashes.filter((c) => c.alive);

    // ===== 表示 =====
    const mine = this.count[1] / this.floorTotal;
    const foes = this.count[2] / this.floorTotal;
    this.myText.text = "味方 " + Math.round(mine * 100) + "%";
    this.foeText.text = "敵 " + Math.round(foes * 100) + "%";
    this.myBar.w = Math.max(1, 600 * mine);
    this.myBar.x = 340 + this.myBar.w / 2;
    this.foeBar.w = Math.max(1, 600 * foes);
    this.foeBar.x = 940 - this.foeBar.w / 2;

    const p = this.player;
    this.hpBar.visible = p.dead <= 0;
    this.inkBar.visible = p.dead <= 0;
    this.hpBar.w = Math.max(1, 56 * (p.hp / 100));
    this.inkBar.w = Math.max(1, 56 * (p.ink / 100));
    this.hpBar.x = p.ring.x - 28 + this.hpBar.w / 2;
    this.inkBar.x = p.ring.x - 28 + this.inkBar.w / 2;
    this.hpBar.y = p.ring.y - 44;
    this.inkBar.y = p.ring.y - 35;

    if (!this.hurried && g.timeLeft <= 10) {
      this.hurried = true;
      this.showMessage("のこり10秒！", 1.5);
      g.sound.play("powerup");
    }
    this.messageTime -= dt;
    this.message.visible = this.messageTime > 0;
  },

  onTimeUp(g) {
    const mine = this.count[1] / this.floorTotal;
    const win = this.count[1] > this.count[2];
    let stars = 0;
    if (win) stars = 1;
    if (win && mine >= 0.55) stars = 2;
    if (win && mine >= 0.65) stars = 3;
    g.end({ cleared: win, stars: stars });
  },
});
