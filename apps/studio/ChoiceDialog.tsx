import { answer } from "./ask.ts";
import { Button } from "./kit.tsx";
import { Modal } from "./Modal.tsx";
import { useStudio } from "./state.ts";

/** ボタンを並べた確認の画面。出すときは ask.ts の ask を使う */
export function ChoiceDialog() {
  const asking = useStudio((s) => s.asking);
  return (
    <Modal id="choice-dialog" open={Boolean(asking)} onClose={() => answer("cancel")}>
      <p className="mb-4 whitespace-pre-wrap" id="choice-message">
        {asking?.message}
      </p>
      <div className="flex flex-col gap-2" id="choice-buttons">
        {asking?.choices.map(({ label, value, primary }) => (
          <Button key={value} look={primary ? "primary" : "plain"} onClick={() => answer(value)}>
            {label}
          </Button>
        ))}
      </div>
    </Modal>
  );
}
