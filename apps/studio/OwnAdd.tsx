// オリジナル素材を追加する画面と、スプライトシートから1コマを選ぶ画面
import { type FormEvent, type MouseEvent, useEffect, useRef, useState } from "react";

import {
  ASSET_TYPES,
  cellRect,
  type Genre,
  GENRES,
  type Grid,
  gridSize,
} from "../../packages/shared/src/index.ts";
import { Button, InlineLabel } from "./kit.tsx";
import { Modal } from "./Modal.tsx";
import { addOwnFiles, type Cell, guessGrid, useOwnAdd } from "./own-add.ts";
import { LABEL_MAX } from "./own-assets.ts";
import { Tip } from "./Tip.tsx";

export function OwnAdd() {
  const { adding, sheet } = useOwnAdd();
  return (
    <>
      <Modal
        id="own-dialog"
        open={Boolean(adding)}
        onClose={() => useOwnAdd.setState({ adding: null })}
      >
        {adding && <AddForm genre={adding} />}
      </Modal>
      <Modal wide id="sheet-dialog" open={Boolean(sheet)} onClose={() => sheet?.answer("none")}>
        {sheet && <SheetForm {...sheet} />}
      </Modal>
    </>
  );
}

/** ファイルとフォルダを選ぶ */
function AddForm({ genre }: { genre: Genre }) {
  const { label, kind } = GENRES[genre];
  const [files, setFiles] = useState<File[]>([]);
  const [folder, setFolder] = useState("");
  const [pickCell, setPickCell] = useState(false);
  const close = () => useOwnAdd.setState({ adding: null });
  const accept = Object.keys(ASSET_TYPES)
    .filter((ext) => ASSET_TYPES[ext].kind === kind)
    .map((ext) => `.${ext}`)
    .join(",");

  function submit(e: FormEvent) {
    e.preventDefault();
    close();
    addOwnFiles(genre, files, folder, pickCell);
  }

  return (
    <form id="own-form" onSubmit={submit}>
      <h2 id="own-dialog-title">{label}を追加する</h2>
      <label className="my-3 flex flex-col gap-1 text-sm">
        ファイル（まとめて選べます）
        <input
          type="file"
          id="own-files"
          multiple
          accept={accept}
          onChange={(e) => setFiles([...(e.target.files ?? [])])}
        />
      </label>
      <label className="my-3 flex flex-col gap-1 text-sm">
        フォルダ（なくてもかまいません。新しい名前を書くとフォルダができます）
        <input
          id="own-folder"
          list="own-folders"
          maxLength={LABEL_MAX}
          autoComplete="off"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
        />
      </label>
      {kind === "image" && (
        <InlineLabel id="own-sheet-row">
          <input
            type="checkbox"
            id="own-sheet"
            checked={pickCell}
            onChange={(e) => setPickCell(e.target.checked)}
          />{" "}
          スプライトシートから1コマだけ使う
        </InlineLabel>
      )}
      <div className="row mt-3">
        <Button type="submit" look="primary" id="own-dialog-ok" disabled={!files.length}>
          追加する
        </Button>
        <Button id="own-dialog-cancel" onClick={close}>
          やめる
        </Button>
      </div>
    </form>
  );
}

// ---------------- スプライトシート ----------------

/** 1コマの大きさとすき間の欄。min より小さい数は使えない */
const SHEET_FIELDS = [
  { key: "w", label: "幅", min: 1 },
  { key: "h", label: "高さ", min: 1 },
  { key: "margin", label: "外側の余白", min: 0 },
  { key: "spacing", label: "コマのすき間", min: 0 },
] as const;

type SheetFields = Record<keyof Grid, string>;

const fieldsOf = (grid: Required<Grid>) =>
  Object.fromEntries(SHEET_FIELDS.map(({ key }) => [key, String(grid[key])])) as SheetFields;

const gridOf = (fields: SheetFields) =>
  Object.fromEntries(
    SHEET_FIELDS.map(({ key, min }) => [key, Math.max(min, Math.floor(Number(fields[key]) || 0))]),
  ) as Required<Grid>;

/** コマの枠を付けて描く。返すのは拡大した倍率 */
function drawSheet(canvas: HTMLCanvasElement, img: HTMLImageElement, { grid, index }: Cell) {
  const { naturalWidth: W, naturalHeight: H } = img;
  const scale = scaleOf(img);
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { cols, rows } = gridSize(W, H, grid);
  for (let i = 0; i < cols * rows; i++) {
    const r = cellRect(i, cols, grid);
    ctx.strokeStyle = i === index ? "#e11d48" : "rgba(37,99,235,0.8)";
    ctx.lineWidth = i === index ? 3 : 1;
    ctx.strokeRect(r.x * scale + 0.5, r.y * scale + 0.5, r.w * scale - 1, r.h * scale - 1);
  }
}

/** 小さいシートは拡大して見やすくする（ドットがぼやけないように） */
const scaleOf = ({ naturalWidth: W, naturalHeight: H }: HTMLImageElement) =>
  Math.max(1, Math.min(8, Math.floor(640 / Math.max(W, H))));

function SheetForm(props: NonNullable<ReturnType<typeof useOwnAdd.getState>["sheet"]>) {
  const { name, img, answer } = props;
  const [fields, setFields] = useState(() => fieldsOf(guessGrid(img)));
  const [picked, setPicked] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const grid = gridOf(fields);
  const { cols, rows } = gridSize(img.naturalWidth, img.naturalHeight, grid);
  const count = cols * rows;
  const index = picked < count ? picked : 0;
  const { w, h, margin, spacing } = grid;
  useEffect(() => {
    if (canvas.current) drawSheet(canvas.current, img, { grid: { w, h, margin, spacing }, index });
  }, [img, w, h, margin, spacing, index]);

  function pick(e: MouseEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * img.naturalWidth;
    const y = ((e.clientY - box.top) / box.height) * img.naturalHeight;
    for (let i = 0; i < count; i++) {
      const r = cellRect(i, cols, grid);
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return setPicked(i);
    }
  }

  return (
    <>
      <div className="row">
        <h2>スプライトシートを分ける</h2>
        <Tip>
          1コマの大きさと、すき間を合わせてください。使いたいコマを押して「このコマを使う」を押します。
        </Tip>
      </div>
      <p className="note" id="sheet-name">
        {name}
      </p>
      <div className="row my-2">
        {SHEET_FIELDS.map(({ key, label, min }) => (
          <label key={key} className="text-[13px]">
            {label}{" "}
            <input
              className="w-18"
              type="number"
              id={`sheet-${key}`}
              min={min}
              value={fields[key]}
              onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
            />
          </label>
        ))}
        <Button id="sheet-auto" onClick={() => setFields(fieldsOf(guessGrid(img)))}>
          自動で合わせる
        </Button>
      </div>
      <div className="max-h-[60vh] overflow-auto rounded-lg border border-line bg-[repeating-conic-gradient(#e5e7eb_0_25%,#fff_0_50%)] bg-size-[16px_16px]">
        <canvas
          className="max-w-full cursor-pointer [image-rendering:pixelated]"
          id="sheet-canvas"
          ref={canvas}
          onClick={pick}
        />
      </div>
      <p className="note my-2" id="sheet-info">
        {count
          ? `${cols} × ${rows} コマ。選んでいるのは ${index + 1} 番目（左上から右へ数えて）`
          : "コマが1つもありません。幅と高さを見直してください。"}
      </p>
      <div className="row">
        <Button
          look="primary"
          id="sheet-ok"
          disabled={!count}
          onClick={() => answer({ grid, index })}
        >
          このコマを使う
        </Button>
        <Button id="sheet-whole" onClick={() => answer("whole")}>
          分けずに、画像全体を使う
        </Button>
        <Button id="sheet-cancel" onClick={() => answer("none")}>
          追加しない
        </Button>
      </div>
    </>
  );
}
