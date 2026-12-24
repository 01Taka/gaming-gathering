import { formatSize } from "../../packages/shared/src/index.ts";
import { isTouch } from "../site/touch.ts";
import { backupAll, remindLater } from "./backup-all.ts";
import { Box, Button, buttonClass, cx } from "./kit.tsx";
import { type BackupInfo, useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";
import { exportWork, importZip } from "./work-zip.ts";

/** 「保存・提出」の下の、バックアップの保存と読み込み */
export function BackupArea() {
  const backup = useStudio((s) => s.backup);
  const busy = useStudio((s) => s.backingUp);
  const hasCode = useStudio((s) => Boolean(s.draft.code.trim()));
  return (
    <>
      <div className="row">
        <h2>バックアップ</h2>
        <Tip>
          作品はこのブラウザにだけ保存されています。別のPCやスマホで続けるときや、念のための保存に使います。
          <br />
          全作品、これまでのバージョン、オリジナル素材が1つのZIPに入ります。「この作品だけ書き出す」は、今開いている作品の今のコードと、取り込んだオリジナル素材だけです。学籍番号は入りません。提出した作品を出し直すための鍵も入るので、ほかの人には渡さないでください。
          <br />
          ZIPから読み込んでも、今ある作品は消えません。ない作品は足し、同じ作品は新しいほうを残し、両方で別々に変わっていたら両方残します。
        </Tip>
      </div>
      <div className="row">
        <Button
          look="primary"
          id="backup-all"
          disabled={busy || !backup?.works}
          onClick={backupAll}
        >
          全作品をまとめて保存
        </Button>
        <Button id="export-work" disabled={!hasCode} onClick={exportWork}>
          この作品だけ書き出す
        </Button>
        <label className={buttonClass()}>
          ZIPから読み込む
          <input
            type="file"
            id="import-zip"
            accept=".zip"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // 同じファイルを、もう一度選べるように
              if (file) importZip(file);
            }}
          />
        </label>
      </div>
      <p className="note" id="backup-info">
        {backup && summary(backup)}
      </p>
    </>
  );
}

function summary({ works, versions, own, size, lastAt }: BackupInfo): string {
  if (!works) return "まだ作品がありません。";
  const last = lastAt
    ? `前に保存した日: ${new Date(lastAt).toLocaleDateString("ja-JP")}`
    : "まだ保存していません";
  return `${works} 作品・バージョン ${versions} 個・オリジナル素材 ${own} 個（約 ${formatSize(size)}）。${last}`;
}

/** しばらくバックアップしていないときのお知らせ（作業は止めない） */
export function BackupRemind() {
  const due = useStudio((s) => s.backup?.due ?? 0);
  const busy = useStudio((s) => s.backingUp);
  const tab = useStudio((s) => s.tab);
  if (!due) return null;
  // スマホの幅では、「作る」と「素材」の中身が動かないように、「作品」と「提出」にだけ出す
  const quiet = tab === "prompt" || tab === "library";
  return (
    <Box tone="warn" className={cx("row text-[13px]", quiet && "max-lg:hidden")} id="backup-remind">
      <span className="flex-1 max-lg:basis-full" id="backup-remind-text">
        まだバックアップしていない更新が {due} 回分あります。
        {isTouch
          ? "しばらく開かないと、ブラウザが作品を消すことがあります。"
          : "ブラウザのデータが消えると、作品も消えます。"}
      </span>
      <Button id="remind-backup" disabled={busy} onClick={backupAll}>
        まとめて保存
      </Button>
      <Button look="link" id="remind-later" onClick={remindLater}>
        あとで
      </Button>
    </Box>
  );
}
