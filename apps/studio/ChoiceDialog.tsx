import { answer } from "./ask.ts";
import { Modal } from "./Modal.tsx";
import { useStudio } from "./state.ts";

/** ボタンを並べた確認の画面。出すときは ask.ts の ask を使う */
export function ChoiceDialog() {
  const asking = useStudio((s) => s.asking);
  return (
    <Modal id="choice-dialog" open={Boolean(asking)} onClose={() => answer("cancel")}>
      <p id="choice-message">{asking?.message}</p>
      <div className="choices" id="choice-buttons">
        {asking?.choices.map(({ label, value, primary }) => (
          <button
            key={value}
            type="button"
            className={primary ? "primary" : undefined}
            onClick={() => answer(value)}
          >
            {label}
          </button>
        ))}
      </div>
    </Modal>
  );
}
