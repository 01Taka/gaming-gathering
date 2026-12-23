/* #GG-NOTES
メッセージ:
- 7種類のブロック（I, O, T, S, Z, J, L）が落ちてきて、横1列をそろえると消える落ち物パズルにしました。
- 操作は「← → で移動」「↑ または A で回転」「↓ で速く落とす」「B で一気に落とす（ハードドロップ）」です。
- 制限時間は90秒にして、それまでにできるだけ多くラインを消して高得点を目指すルールにしました（途中で一番上まで積み上がるとゲームオーバーです）。
- クリア条件は「1ライン以上消すこと」にしていますが、もっと難しくしたい・長く遊びたいなどがあれば教えてください！
変更点: なし
バグ修正: なし
改善案:
- やりたいこと: 次のブロック（ネクスト）をきれいに並べて表示し、落ちるブロックの影（ゴースト）も分かりやすく出す
  妥協した点: マス目ごとに四角形（box）を大量に作って色と表示（visible）を切り替えているため、コードが少し長くなっています
  ほしい機能: マス目状に色をぬれるAPI（例: g.add.grid({ cols, rows, cellSize, ... })）や、枠線（stroke）付きの四角形を描くオプション
*/
GG.defineGame({
  // ---- ここから変えない（そのまま写す） ----
  api: 1,
  gameId: "fgn386vu",
  meta: {
    ver: 1,
    author: "2026-ivory-snail",
    title: "ブロックパズル",
    slug: "block-puzzle",
    description: "ブロックをすき間なくならべて、横1列をそろえて消そう！",
  },

  // ---- ここから変えてよい ----
  controls: { move: { horizontal: "ブロックを動かす", vertical: "↑回す ↓早く落とす" }, space: "回す", shift: "一気に落とす" },
  timeLimit: 90,
  background: "#16213e",

  setup(g) {
    this.cols = 10;
    this.rows = 18;
    this.cellSize = 36;
    this.boardX = (g.width - this.cols * this.cellSize) / 2;
    this.boardY = 36;

    this.colors = [
      "#00d2ff", // I
      "#ffd93d", // O
      "#b983ff", // T
      "#6bcb77", // S
      "#ff6b6b", // Z
      "#4d96ff", // J
      "#ff9f43", // L
    ];

    this.shapes = [
      [[1, 1, 1, 1]], // I
      [
        [1, 1],
        [1, 1],
      ], // O
      [
        [0, 1, 0],
        [1, 1, 1],
      ], // T
      [
        [0, 1, 1],
        [1, 1, 0],
      ], // S
      [
        [1, 1, 0],
        [0, 1, 1],
      ], // Z
      [
        [1, 0, 0],
        [1, 1, 1],
      ], // J
      [
        [0, 0, 1],
        [1, 1, 1],
      ], // L
    ];

    // 盤面の背景と枠
    const boardW = this.cols * this.cellSize;
    const boardH = this.rows * this.cellSize;
    g.add.box({
      x: this.boardX + boardW / 2,
      y: this.boardY + boardH / 2,
      w: boardW + 12,
      h: boardH + 12,
      color: "#0f3460",
      layer: 0,
      hitbox: "none",
    });
    g.add.box({
      x: this.boardX + boardW / 2,
      y: this.boardY + boardH / 2,
      w: boardW,
      h: boardH,
      color: "#0b132b",
      layer: 5,
      hitbox: "none",
    });

    // 盤面データ（0=空, 1〜7=色番号）
    this.board = [];
    this.cells = [];
    for (let r = 0; r < this.rows; r++) {
      this.board[r] = [];
      this.cells[r] = [];
      for (let c = 0; c < this.cols; c++) {
        this.board[r][c] = 0;
        const cx = this.boardX + c * this.cellSize + this.cellSize / 2;
        const cy = this.boardY + r * this.cellSize + this.cellSize / 2;
        const box = g.add.box({
          x: cx,
          y: cy,
          w: this.cellSize - 3,
          h: this.cellSize - 3,
          color: "#1c2541",
          layer: 10,
          hitbox: "none",
        });
        this.cells[r][c] = box;
      }
    }

    // 落下中ブロックの描画用（最大4マス）
    this.activeBoxes = [];
    this.ghostBoxes = [];
    for (let i = 0; i < 4; i++) {
      this.ghostBoxes.push(
        g.add.box({
          x: 0,
          y: 0,
          w: this.cellSize - 3,
          h: this.cellSize - 3,
          color: "#ffffff",
          layer: 15,
          hitbox: "none",
        })
      );
      this.ghostBoxes[i].alpha = 0.2;
      this.ghostBoxes[i].visible = false;

      this.activeBoxes.push(
        g.add.box({
          x: 0,
          y: 0,
          w: this.cellSize - 3,
          h: this.cellSize - 3,
          color: "#ffffff",
          layer: 20,
          hitbox: "none",
        })
      );
      this.activeBoxes[i].visible = false;
    }

    // NEXT表示パネル
    const sideX = this.boardX + boardW + 130;
    g.add.text({
      x: sideX,
      y: 110,
      text: "NEXT",
      size: 28,
      color: "#eaeaea",
      layer: 50,
      hitbox: "none",
    });
    g.add.box({
      x: sideX,
      y: 195,
      w: 150,
      h: 110,
      color: "#0b132b",
      layer: 5,
      hitbox: "none",
    });
    this.nextBoxes = [];
    for (let i = 0; i < 4; i++) {
      const nb = g.add.box({
        x: sideX,
        y: 195,
        w: 28,
        h: 28,
        color: "#ffffff",
        layer: 20,
        hitbox: "none",
      });
      nb.visible = false;
      this.nextBoxes.push(nb);
    }

    // スコア・ライン表示
    this.score = 0;
    this.lines = 0;
    this.scoreText = g.add.text({
      x: this.boardX - 150,
      y: 140,
      text: "スコア\n0",
      size: 32,
      color: "#ffd93d",
      layer: 50,
      hitbox: "none",
    });
    this.lineText = g.add.text({
      x: this.boardX - 150,
      y: 260,
      text: "ライン\n0",
      size: 32,
      color: "#6bcb77",
      layer: 50,
      hitbox: "none",
    });

    // 操作ヘルプ
    g.add.text({
      x: sideX,
      y: 410,
      text: "← → 移動\n↑ スペース 回転\n↓ 早送り\nシフト 一気に落とす",
      size: 22,
      color: "#cccccc",
      layer: 50,
      hitbox: "none",
    });

    // 状態変数
    this.nextType = g.randomInt(0, this.shapes.length - 1);
    this.current = null;
    this.dropTimer = 0;
    this.moveTimer = 0;
    this.gameOver = false;

    this.spawnPiece(g);
    this.drawBoard();
  },

  spawnPiece(g) {
    const type = this.nextType;
    this.nextType = g.randomInt(0, this.shapes.length - 1);
    const shape = this.shapes[type].map((row) => row.slice());
    this.current = {
      type: type,
      shape: shape,
      x: Math.floor((this.cols - shape[0].length) / 2),
      y: 0,
    };

    if (this.collides(this.current.shape, this.current.x, this.current.y)) {
      this.gameOver = true;
      g.sound.play("explosion");
      g.shake(2);
      g.end({ cleared: this.lines >= 1, stars: this.calcStars() });
    }
    this.drawNext();
  },

  collides(shape, ox, oy) {
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (!shape[r][c]) continue;
        const nx = ox + c;
        const ny = oy + r;
        if (nx < 0 || nx >= this.cols || ny >= this.rows) return true;
        if (ny >= 0 && this.board[ny][nx] !== 0) return true;
      }
    }
    return false;
  },

  rotateShape(shape) {
    const rows = shape.length;
    const cols = shape[0].length;
    const rotated = [];
    for (let c = 0; c < cols; c++) {
      rotated[c] = [];
      for (let r = rows - 1; r >= 0; r--) {
        rotated[c].push(shape[r][c]);
      }
    }
    return rotated;
  },

  lockPiece(g) {
    const { shape, x, y, type } = this.current;
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (shape[r][c]) {
          const ny = y + r;
          const nx = x + c;
          if (ny >= 0 && ny < this.rows && nx >= 0 && nx < this.cols) {
            this.board[ny][nx] = type + 1;
          }
        }
      }
    }

    // 横1列そろったラインを消す
    let clearedNow = 0;
    for (let r = this.rows - 1; r >= 0; r--) {
      let full = true;
      for (let c = 0; c < this.cols; c++) {
        if (this.board[r][c] === 0) {
          full = false;
          break;
        }
      }
      if (full) {
        this.board.splice(r, 1);
        const emptyRow = [];
        for (let c = 0; c < this.cols; c++) emptyRow.push(0);
        this.board.unshift(emptyRow);
        clearedNow += 1;
        r += 1;
      }
    }

    if (clearedNow > 0) {
      const points = [0, 100, 300, 500, 800];
      this.score += points[clearedNow] || clearedNow * 200;
      this.lines += clearedNow;
      g.sound.play(clearedNow >= 4 ? "powerup" : "coin");
      g.flash("#ffffff");
      g.shake(0.5 * clearedNow);
    } else {
      g.sound.play("click");
    }

    this.scoreText.text = "スコア\n" + this.score;
    this.lineText.text = "ライン\n" + this.lines;

    this.drawBoard();
    this.spawnPiece(g);
  },

  drawBoard() {
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const val = this.board[r][c];
        const box = this.cells[r][c];
        if (val === 0) {
          box.color = "#1c2541";
        } else {
          box.color = this.colors[val - 1];
        }
      }
    }
  },

  drawNext() {
    const shape = this.shapes[this.nextType];
    const color = this.colors[this.nextType];
    const sideX = this.boardX + this.cols * this.cellSize + 130;
    const baseY = 195;
    const step = 30;
    const w = shape[0].length * step;
    const h = shape.length * step;

    let idx = 0;
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (shape[r][c] && idx < 4) {
          const nb = this.nextBoxes[idx];
          nb.x = sideX - w / 2 + c * step + step / 2;
          nb.y = baseY - h / 2 + r * step + step / 2;
          nb.color = color;
          nb.visible = true;
          idx++;
        }
      }
    }
    while (idx < 4) {
      this.nextBoxes[idx].visible = false;
      idx++;
    }
  },

  drawActive() {
    if (!this.current) return;
    const { shape, x, y, type } = this.current;
    const color = this.colors[type];

    // ゴースト（落ちる予定の位置）を計算
    let ghostY = y;
    while (!this.collides(shape, x, ghostY + 1)) {
      ghostY += 1;
    }

    let idx = 0;
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (shape[r][c] && idx < 4) {
          const gx = this.boardX + (x + c) * this.cellSize + this.cellSize / 2;
          const gy = this.boardY + (ghostY + r) * this.cellSize + this.cellSize / 2;
          const gBox = this.ghostBoxes[idx];
          gBox.x = gx;
          gBox.y = gy;
          gBox.color = color;
          gBox.visible = true;

          const ay = this.boardY + (y + r) * this.cellSize + this.cellSize / 2;
          const aBox = this.activeBoxes[idx];
          aBox.x = gx;
          aBox.y = ay;
          aBox.color = color;
          aBox.visible = true;
          idx++;
        }
      }
    }
    while (idx < 4) {
      this.ghostBoxes[idx].visible = false;
      this.activeBoxes[idx].visible = false;
      idx++;
    }
  },

  calcStars() {
    if (this.lines >= 10) return 3;
    if (this.lines >= 5) return 2;
    if (this.lines >= 1) return 1;
    return 0;
  },

  update(g, dt) {
    if (this.gameOver || !this.current) return;

    // 左右移動（押しっぱなしでも少しずつ動く）
    this.moveTimer -= dt;
    if (g.input.pressed("left")) {
      if (!this.collides(this.current.shape, this.current.x - 1, this.current.y)) {
        this.current.x -= 1;
      }
      this.moveTimer = 0.16;
    } else if (g.input.pressed("right")) {
      if (!this.collides(this.current.shape, this.current.x + 1, this.current.y)) {
        this.current.x += 1;
      }
      this.moveTimer = 0.16;
    } else if (this.moveTimer <= 0) {
      if (g.input.isDown("left")) {
        if (!this.collides(this.current.shape, this.current.x - 1, this.current.y)) {
          this.current.x -= 1;
        }
        this.moveTimer = 0.08;
      } else if (g.input.isDown("right")) {
        if (!this.collides(this.current.shape, this.current.x + 1, this.current.y)) {
          this.current.x += 1;
        }
        this.moveTimer = 0.08;
      }
    }

    // 回転（↑ または A）
    if (g.input.pressed("up") || g.input.pressed("space")) {
      const rotated = this.rotateShape(this.current.shape);
      if (!this.collides(rotated, this.current.x, this.current.y)) {
        this.current.shape = rotated;
        g.sound.play("jump");
      } else if (!this.collides(rotated, this.current.x - 1, this.current.y)) {
        this.current.shape = rotated;
        this.current.x -= 1;
        g.sound.play("jump");
      } else if (!this.collides(rotated, this.current.x + 1, this.current.y)) {
        this.current.shape = rotated;
        this.current.x += 1;
        g.sound.play("jump");
      }
    }

    // ハードドロップ（B）
    if (g.input.pressed("shift")) {
      while (!this.collides(this.current.shape, this.current.x, this.current.y + 1)) {
        this.current.y += 1;
        this.score += 2;
      }
      this.lockPiece(g);
      this.dropTimer = 0;
      this.drawActive();
      return;
    }

    // 自動落下（↓ を押している間は速い）
    const baseInterval = Math.max(0.18, 0.7 - this.lines * 0.03);
    const interval = g.input.isDown("down") ? 0.05 : baseInterval;
    this.dropTimer += dt;
    if (this.dropTimer >= interval) {
      this.dropTimer = 0;
      if (!this.collides(this.current.shape, this.current.x, this.current.y + 1)) {
        this.current.y += 1;
        if (g.input.isDown("down")) {
          this.score += 1;
          this.scoreText.text = "スコア\n" + this.score;
        }
      } else {
        this.lockPiece(g);
      }
    }

    this.drawActive();
  },

  onTimeUp(g) {
    g.end({ cleared: this.lines >= 1, stars: this.calcStars() });
  },
});
