// ワンクリック提出と、作品をほかのメンバーIDに移すこと。送る先とのやり取りは submit.ts、結果の表示は SubmitStatus.tsx
import { readMeta, setMetaFields } from "../../packages/shared/src/index.ts";
import { ask, askOk, askText, notify } from "./ask.ts";
import { getSetting, type LastSubmit, type Project, saveProject, setSetting } from "./db.ts";
import { fillAuthor, identityLabel, setIdentity } from "./identity.ts";
import { submittedOwner } from "./owner.ts";
import { getStudio, reloadProjects, saveNow, setDraft } from "./state.ts";
import {
  codeHash,
  isMerged,
  isSameAsLast,
  newWorkKey,
  oneClickEnabled,
  type RelayAnswer,
  sendMove,
  sendSubmit,
  submitStage,
  waitResult,
} from "./submit.ts";
import { blockers } from "./submit-checks.ts";
import { toast } from "./ui.ts";

/** 作品の値を変えて保存する（今開いている作品でも、ほかの作品でも） */
async function updateProject(key: string, fields: Partial<Project>) {
  const { draft, projects } = getStudio();
  if (key === draft.key) {
    setDraft(fields);
    await saveNow();
    return;
  }
  const p = projects.find((o) => o.key === key);
  if (!p) return;
  await saveProject({ ...p, ...fields });
  await reloadProjects();
}

/** 合言葉がいるとき・違うとき・変わったときは聞いて、もう一度送る。合うか、「やめる」を押すまで聞く */
export async function withPassphrase(
  send: (passphrase: string) => Promise<RelayAnswer>,
): Promise<RelayAnswer> {
  let passphrase = (await getSetting<string>("submitPassphrase").catch(() => "")) || "";
  for (;;) {
    const r = await send(passphrase);
    if (r.ok || r.code !== "passphrase") return r;
    const input = await askText(`${r.message}\n部員から聞いた合言葉を入れてください。`);
    if (input === null) return r;
    passphrase = input.trim();
    await setSetting("submitPassphrase", passphrase).catch(() => {});
  }
}

// ---------------- 結果を待つ ----------------

/** 結果を待っている受付番号（同じものを二重に待たない） */
const waiting = new Set<string>();

/** 結果を待って、作品に残す。移動が済んだら、提出したIDも新しいIDにする */
async function waitAndRecord(projectKey: string, last: LastSubmit): Promise<LastSubmit | null> {
  if (!last.ticket || waiting.has(last.ticket)) return null;
  waiting.add(last.ticket);
  try {
    const merge = (r: RelayAnswer): LastSubmit => ({
      ...last,
      state: r.state ?? "",
      launch: r.launch,
      message: r.message || "",
      prUrl: r.prUrl || "",
      timeout: Boolean(r.timeout),
    });
    // PR ができたら「自動チェック中」にする
    const r = await waitResult(last.ticket, (mid) => {
      updateProject(projectKey, { lastSubmit: merge(mid) }).catch(() => {});
    });
    const next = merge(r);
    const fields: Partial<Project> = { lastSubmit: next };
    if (last.to && isMoved(next)) {
      const { draft, projects } = getStudio();
      const open = draft.key === projectKey;
      const p = open ? draft : projects.find((o) => o.key === projectKey);
      fields.submittedAs = { memberId: last.to, gameId: last.gameId };
      if (p) fields.code = setMetaFields(p.code, { author: last.to });
      // 待っているあいだに前のIDに切り替えて開いていたら、作品といっしょにIDも切り替える
      if (open && draft.memberId !== last.to && (await setIdentity(last.to)))
        toast(`開いている作品が移ったので、メンバーIDを ${last.to} に切り替えました`, 5000);
    }
    await updateProject(projectKey, fields);
    return next;
  } finally {
    waiting.delete(last.ticket);
  }
}

/** 作品が結果待ちのままなら、続きを待つ（ページを閉じて開き直したとき） */
export function resumeWaiting({ key, lastSubmit: s }: Pick<Project, "key" | "lastSubmit">) {
  const stage = submitStage(s); // 移動も、結果待ちなら submitting になる
  // 受け付けたあとで「失敗」になったものも、もう一度聞く（結果の問い合わせだけが失敗していたことがあるため）
  const unsettled =
    stage === "submitting" ||
    stage === "checking" ||
    (s?.ticket && (s.state === "error" || !s.state));
  if (!oneClickEnabled() || !key || !s || !unsettled) return;
  if (!s.ticket) {
    // 送っている途中でページを閉じた: 届いたか分からないので、送り直せるようにする
    const message =
      "送っている途中でページが閉じられました。もう一度「🚀 提出する」を押してください。";
    updateProject(key, { lastSubmit: { ...s, state: "error", message } }).catch(() => {});
    return;
  }
  if (Date.now() - (s.at ?? 0) > 24 * 3600 * 1000) return;
  waitAndRecord(key, s).catch(() => {});
}

/** PR のマージを確かめた時刻。受付番号ごと、このタブの中だけ */
const mergedCheckedAt = new Map<string, number>();

/** PR のマージを確かめる。同じ提出は10分に1回まで。マージされていたら残す */
export async function checkMerged(key: string, s: LastSubmit) {
  if (!s.prUrl || Date.now() - (mergedCheckedAt.get(s.ticket) ?? 0) < 10 * 60 * 1000) return;
  mergedCheckedAt.set(s.ticket, Date.now());
  if ((await isMerged(s.prUrl)) !== true) return;
  const { draft, projects } = getStudio();
  const now = [draft, ...projects].find((p) => p.key === key)?.lastSubmit;
  if (now?.ticket !== s.ticket) return;
  await updateProject(key, { lastSubmit: { ...now, merged: true } });
}

// ---------------- 作品の移動 ----------------

/** ほかのIDの作品を、今のメンバーIDに移す。提出した作品は中継に頼み、結果が届いてから移る */
export async function moveWork(p: Project) {
  const { memberId } = getStudio().draft;
  const from = submittedOwner(p);
  const name = readMeta(p.code).title || p.gameId;
  if (!from) {
    // まだ提出していないので、このブラウザの中で作者を変えるだけ
    await updateProject(p.key, { code: setMetaFields(p.code, { author: memberId }) });
    toast(`「${name}」を ${memberId} に移しました`);
    return;
  }
  const ok = await askOk(
    `「${name}」を ${from.memberId} から ${memberId} に移しますか？\n` +
      "提出した作品なので、1〜3分かかります。先輩が確かめたあと、ギャラリーの作者の表示も変わります。",
    "移す",
  );
  if (!ok) return;
  const r = await withPassphrase((passphrase) =>
    sendMove({
      passphrase,
      fromMemberId: from.memberId,
      memberId,
      gameId: from.gameId,
      key: p.submitKey,
      title: readMeta(p.code).title,
    }),
  );
  if (!r.ok) {
    notify(`「${name}」を移せませんでした。\n${r.message}`);
    return;
  }
  const last: LastSubmit = {
    kind: "move",
    ticket: r.ticket ?? "",
    state: "受付",
    at: Date.now(),
    from: from.memberId,
    to: memberId,
    gameId: from.gameId,
  };
  await updateProject(p.key, { lastSubmit: last });
  toast(`「${name}」を ${memberId} に移しています（1〜3分）…`, 6000);
  const result = await waitAndRecord(p.key, last);
  if (isMoved(result)) toast(`「${name}」を ${memberId} に移しました`, 4000);
  else if (result?.timeout)
    notify(
      `「${name}」を移した結果が、まだ届いていません。\n少しあとで、このページを開き直してください。`,
    );
  else notify(`「${name}」を移せませんでした。\n${result?.message ?? ""}`);
}

/** 移動が済んだか */
const isMoved = (s: LastSubmit | null) =>
  s?.kind === "move" && (s.state === "ok" || s.state === "same");

// ---------------- 提出 ----------------

export const NO_HOW_TEXT =
  "⚠ 説明が空です。はじめて遊ぶ人に、遊び方が伝わりません（「サムネイル」のタブで書けます）。このまま提出しますか？";

/** 提出の前に、直さないといけないところがあれば知らせる。あれば false */
export function readyToSubmit(): boolean {
  const list = blockers();
  if (list.length)
    notify(`提出の前に直すところがあります:\n${list.map((t) => `・${t}`).join("\n")}`);
  return !list.length;
}

/** 「🚀 提出する」 */
export async function submitWork() {
  if (!readyToSubmit()) return;
  fillAuthor();
  const { code, memberId, gameId, key, lastSubmit, ...draft } = getStudio().draft;
  const cover = draft.cover!.image; // なければ、readyToSubmit で止まる
  const meta = readMeta(code);
  const hash = await codeHash(code + cover);
  if (isSameAsLast(lastSubmit, { memberId, gameId, hash })) {
    notify(
      "前に提出したものと、コードもサムネイルもまったく同じです。\nもう一度提出する必要はありません。直したいところがあれば、変えてから押してください。",
    );
    return;
  }

  const { submitKey, submittedAs } = getStudio().draft;
  const again = submitKey && submittedAs?.memberId === memberId && submittedAs.gameId === gameId;
  const c = await ask(
    [
      `「${meta.title || gameId}」を提出します。`,
      `作者（メンバーID）: ${identityLabel()}`,
      `作品ID: ${gameId}`,
      again
        ? "前に提出したものを、今のコードで上書きします。"
        : "はじめての提出です。作者としてこのメンバーIDが公開されるので、学籍番号が合っているか確かめてください。",
      "作品は MIT ライセンスで公開されます（だれでも遊んだり、直したりできます）。",
      ...(meta.description.trim() ? [] : ["", NO_HOW_TEXT]),
    ].join("\n"),
    [
      { label: "🚀 提出する", value: "go", look: "primary" },
      { label: "やめる", value: "cancel" },
    ],
  );
  if (c !== "go") return;

  // 鍵は送る前に保存する（受け付けのあとにページが閉じても、出し直せるように）。
  // 押した瞬間から「提出中」を見せる（受付番号はまだない）
  const workKey = submitKey || newWorkKey();
  const sending: LastSubmit = {
    kind: "submit",
    ticket: "",
    state: "受付",
    at: Date.now(),
    gameId,
    memberId,
    codeHash: hash,
    ver: meta.ver,
  };
  await updateProject(key, { submitKey: workKey, lastSubmit: sending });
  const r = await withPassphrase((passphrase) =>
    sendSubmit({ passphrase, memberId, gameId, key: workKey, title: meta.title, code, cover }),
  );
  if (!r.ok) {
    // 受け付けられなかっただけなので、前の提出（公開済みかもしれない）の結果は「失敗」で消さない
    const before = submitStage(lastSubmit);
    if (before && before !== "failed" && before !== "submitting") {
      await updateProject(key, { lastSubmit });
      notify(
        r.code === "network"
          ? r.message || ""
          : `今回の提出は受け付けられませんでした。\n${r.message}\n\n前の提出はそのままです。`,
      );
      return;
    }
    await updateProject(key, { lastSubmit: { ...sending, state: "error", message: r.message } });
    return;
  }
  // 中継がまだ前の版だと、サムネイルは届かない
  if (!r.cover)
    toast("提出はできましたが、サムネイルは届きませんでした。部員に知らせてください", 8000, {
      warn: true,
    });
  const last = { ...sending, ticket: r.ticket ?? "" };
  await updateProject(key, { submittedAs: { memberId, gameId }, lastSubmit: last });
  waitAndRecord(key, last).catch(() => {});
}
