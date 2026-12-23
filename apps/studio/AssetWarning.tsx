import { changeLines, hasCode } from "./asset-state.ts";
import { useStudio } from "./state.ts";
import { showTab } from "./views.ts";
import { copyWishes, discardWishes, extraWish, setExtraWish } from "./wishes.ts";

/**
 * まだコードに入っていない素材の変更（取り込み・入れ替え・代わり）の警告。素材エディタと開発エディタの両方に出す。
 * 閉じているあいだは、1行目とボタンだけ
 */
export function AssetWarning({ canOpen = false }) {
  const open = useStudio((s) => s.warningOpen);
  const extra = useStudio(extraWish);
  // 変更は、開いている作品と読み込んだ素材で決まる
  useStudio((s) => s.draft);
  useStudio((s) => s.assetsRead);
  const lines = hasCode() ? changeLines() : [];
  if (!lines.length) return null;
  // 閉じていても、書いたお願いが文章に入ることが分かるようにする
  const more = extra.trim() ? "くわしく（お願いあり） ▾" : "くわしく ▾";
  return (
    <div className="asset-pending" id="asset-pending">
      <details
        id="asset-pending-more"
        open={open}
        onToggle={(e) => useStudio.setState({ warningOpen: e.currentTarget.open })}
      >
        <summary>
          <b>⚠ 素材の変更が、まだゲームに入っていません</b>
          <span className="toggle" id="asset-pending-toggle">
            {open ? "とじる ▴" : more}
          </span>
        </summary>
        <div className="more">
          <div>
            <span id="asset-pending-count">まだ入っていない変更（{lines.length} 件）</span>
            <ul id="asset-pending-list">
              {lines.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
          <p>
            下のボタンで文章をコピーして AI
            に送り、返ってきたコードを「貼り付けて実行」してください。全部入ると、この警告は消えます。
          </p>
          <label className="field">
            ついでに頼みたいこと（なくてもよい）
            <textarea
              id="asset-extra"
              rows={2}
              placeholder="例: ゴールしたときの音を「チャリン」にして"
              value={extra}
              onChange={(e) => setExtraWish(e.target.value)}
            />
          </label>
        </div>
      </details>
      <div className="row">
        <button type="button" className="primary" id="asset-copy" onClick={copyWishes}>
          📋 素材の変更をAIに頼む文章をコピー
        </button>
        {/* 全部やめるのは、変更を目で見られる素材エディタだけにする */}
        {canOpen ? (
          <button type="button" id="asset-open" onClick={() => showTab("library")}>
            素材エディタを開く
          </button>
        ) : (
          <button type="button" id="asset-discard" onClick={discardWishes}>
            変更をすべてやめる
          </button>
        )}
      </div>
    </div>
  );
}
