// AI が「できない」と答えたとき（#GG-REQUEST）
import { readMeta } from "../../packages/shared/src/index.ts";
import { sameText, sendFeedback } from "./feedback.ts";
import { type AiRequest, editDraft, getStudio } from "./state.ts";
import { copyText } from "./ui.js";

/** 「できない」答えを作品に残し、開発者に送る */
export function recordRequest(req: AiRequest) {
  const text = (req.developer || req.raw).trim();
  if (!text) return;
  const { code, requests } = getStudio().draft;
  const { ver } = readMeta(code);
  if (!requests.some((r) => sameText(r.text) === sameText(text))) {
    const { student, summary } = req;
    const engine = window.GG_SITE?.engineVersion ?? "";
    editDraft({ requests: [...requests, { text, student, summary, ver, engine, at: Date.now() }] });
  }
  sendFeedback([{ kind: "request", text, ver }]);
}

export function copyRequest(req: AiRequest) {
  const { code, memberId, gameId } = getStudio().draft;
  const text = [
    "【機能の相談】",
    `メンバーID: ${memberId || "(未入力)"}`,
    `作品: ${readMeta(code).title || "(なし)"}（${gameId || "作品IDなし"}）`,
    "",
    req.raw,
  ].join("\n");
  copyText(text, "request");
}

/** GitHub の相談フォームを開く。サイトにリポジトリの設定がなければ、相談の文章をコピーする */
export function openRequestForm(req: AiRequest) {
  const repo = window.GG_SITE?.repo;
  if (!repo) return copyRequest(req);
  const { memberId, gameId } = getStudio().draft;
  const params = new URLSearchParams({
    template: "request-feature.yml",
    title: `[相談] ${req.summary || "できないこと"}`,
    "member-id": memberId,
    "game-id": gameId,
    student: req.student.slice(0, 2000),
    developer: req.developer.slice(0, 4000),
  });
  window.open(`https://github.com/${repo}/issues/new?${params}`, "_blank", "noopener");
}
