import { useState } from "react";

import { CONTROL_KINDS, controlsText, readMeta } from "../../packages/shared/src/index.ts";
import { blockedInputText } from "./game-texts.ts";
import { Button } from "./kit.tsx";
import { Modal } from "./Modal.tsx";
import { type BlockedInput, useStudio } from "./state.ts";
import { copyText } from "./ui.ts";

/** 作品が使わない操作を何度か押したときの「もしかして、操作が効きませんか？」と、押すと開く説明 */
export function InputHint() {
  const blocked = useStudio((s) => s.blockedInput);
  const code = useStudio((s) => s.play?.code ?? "");
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      {blocked && (
        <Button look="link" id="input-hint" onClick={() => setOpen(true)}>
          もしかして、操作が効きませんか？
        </Button>
      )}
      <Modal
        id="input-dialog"
        labelledBy="input-title"
        open={open && Boolean(blocked)}
        onClose={close}
      >
        {blocked && <Reason blocked={blocked} code={code} />}
        <div className="row">
          <Button
            look="primary"
            id="input-copy"
            onClick={async () => {
              if (blocked) await copyText(blockedInputText(blocked, code), "error");
              close();
            }}
          >
            修正依頼をコピー
          </Button>
          <Button id="input-close" onClick={close}>
            閉じる
          </Button>
        </div>
      </Modal>
    </>
  );
}

function Reason({ blocked: { kind, used }, code }: { blocked: BlockedInput; code: string }) {
  const name = CONTROL_KINDS[kind];
  const now = controlsText(readMeta(code).controls);
  return (
    <>
      <h2 className="mb-3" id="input-title">
        {name}は、この作品では効きません
      </h2>
      <p className="mb-3" id="input-reason">
        {used
          ? `この作品が使う操作は「${now}」と書かれています。でも、コードの中では${name}も使おうとしています。AIが操作を書き忘れたのかもしれません。`
          : `この作品が使う操作は「${now}」だけです。${name}を使わないように作られているので、問題ではありません。`}
      </p>
      <p className="mb-3" id="input-advice">
        {used
          ? "修正依頼をコピーして、AIに送ってください。"
          : `まちがえて押しただけなら、何もしなくて大丈夫です。${name}も使えるようにしたいときだけ、修正依頼をコピーしてAIに送ってください。`}
      </p>
    </>
  );
}
