// ワンクリック提出と、メンバーIDを直したときの作品の移動。送る先とのやり取りは submit.ts、結果の表示は SubmitResult.tsx
import { readMeta } from "../../packages/shared/src/index.ts";
import { ask, askText, notify } from "./ask.ts";
import { ensureCover } from "./cover.ts";
import {
  getSetting,
  type LastSubmit,
  type Project,
  saveProject,
  setSetting,
  type SubmittedAs,
} from "./db.ts";
import { fillAuthor, identityLabel } from "./identity.ts";
import {
  type Draft,
  getStudio,
  reloadProjects,
  saveNow,
  savePendingEdits,
  setDraft,
} from "./state.ts";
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
import { showView } from "./views.ts";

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

/** 合言葉がいるとき・違うとき・変わったときは聞いて、もう一度送る。聞くのは3回まで */
async function withPassphrase(
  send: (passphrase: string) => Promise<RelayAnswer>,
): Promise<RelayAnswer> {
  let passphrase = (await getSetting<string>("submitPassphrase").catch(() => "")) || "";
  for (let asked = 0; ; asked++) {
    const r = await send(passphrase);
    if (r.ok || r.code !== "passphrase") return r;
    if (asked === 3) return { ...r, message: "合言葉が違います。部員に確かめてください。" };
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
    if (last.kind === "move" && last.to && (next.state === "ok" || next.state === "same"))
      fields.submittedAs = { memberId: last.to, gameId: last.gameId };
    await updateProject(projectKey, fields);
    return next;
  } finally {
    waiting.delete(last.ticket);
  }
}

/** 開いた作品が結果待ちのままなら、続きを待つ（ページを閉じて開き直したとき） */
export function resumeWaiting({ key, lastSubmit: s }: Draft) {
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

/** 承認（PR のマージ）を確かめた時刻。受付番号ごと、このタブの中だけ */
const mergedCheckedAt = new Map<string, number>();

/** 承認（PR のマージ）を確かめる。同じ提出は10分に1回まで。マージされていたら残す */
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

/** 提出してある作品 */
type Submitted = Project & { submittedAs: SubmittedAs };

/** 前のメンバーIDで提出した作品を、今のメンバーIDに移す。全部移せたら true */
async function moveProjects(list: Submitted[]): Promise<boolean> {
  const { memberId } = getStudio().draft;
  const started: { key: string; title: string; last: LastSubmit }[] = [];
  for (const { key, code, submitKey, submittedAs: from } of list) {
    const { title } = readMeta(code);
    const name = title || from.gameId;
    const r = await withPassphrase((passphrase) =>
      sendMove({
        passphrase,
        fromMemberId: from.memberId,
        memberId,
        gameId: from.gameId,
        key: submitKey,
        title,
      }),
    );
    if (!r.ok) {
      notify(`「${name}」を移せませんでした。\n${r.message}`);
      continue;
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
    await updateProject(key, { lastSubmit: last });
    started.push({ key, title: name, last });
  }
  if (started.length === 0) return false;
  toast(`作品を ${memberId} に移しています（1〜3分）…`, 6000);
  const results = await Promise.all(started.map((s) => waitAndRecord(s.key, s.last)));
  const failed = started.filter((_, i) => !["ok", "same"].includes(results[i]?.state ?? ""));
  if (failed.length) {
    notify(
      `移せなかった作品があります: ${failed.map((s) => `「${s.title}」`).join("、")}\n「📦 保存・提出」に理由が出ています。`,
    );
  } else {
    toast(`作品を ${memberId} に移しました`, 4000);
  }
  return failed.length === 0 && started.length === list.length;
}

/** 学籍番号を直してメンバーIDが変わったとき: 前のIDで提出した作品を移すか聞く */
export async function offerMove(oldMemberId: string) {
  if (!oneClickEnabled()) return;
  await savePendingEdits();
  await reloadProjects();
  const { projects, draft } = getStudio();
  const list = projects.filter(
    (p): p is Submitted => Boolean(p.submitKey) && p.submittedAs?.memberId === oldMemberId,
  );
  if (list.length === 0) return;
  const names = list.map((p) => `「${readMeta(p.code).title || p.submittedAs.gameId}」`).join("、");
  const c = await ask(
    `前のメンバーID ${oldMemberId} で提出した作品が ${list.length} 本あります（${names}）。\n` +
      `新しいメンバーID ${draft.memberId} に移しますか？ 移すと、ギャラリーの作者の表示も新しいメンバーIDになります。`,
    [
      { label: "移す", value: "move", look: "primary" },
      { label: "移さない", value: "keep" },
    ],
  );
  if (c === "move") await moveProjects(list);
}

// ---------------- 提出 ----------------

export const NO_HOW_TEXT =
  "⚠ 説明が空です。はじめて遊ぶ人に、遊び方が伝わりません（右側の「サムネイル」のタブで書けます）。このまま提出しますか？";

/** 提出の前に、直さないといけないところがあれば知らせる。あれば false */
export function readyToSubmit(): boolean {
  const list = blockers();
  if (list.length)
    notify(`提出の前に直すところがあります:\n${list.map((t) => `・${t}`).join("\n")}`);
  return !list.length;
}

/** 提出の前に、サムネイルが付いた状態にする。撮っている途中なら待つ。付けられなければ null */
export async function readyCover(): Promise<string | null> {
  const wait = setTimeout(() => toast("サムネイルを撮っています。少し待ってください", 4000), 300);
  await ensureCover();
  clearTimeout(wait);
  const { cover } = getStudio().draft;
  if (cover) return cover.image;
  notify(
    "サムネイルを撮れませんでした。\n右側の「サムネイル」のタブで「自動で更新する」のチェックを外して、遊びながら自分で撮ってから提出してください。",
  );
  showView("thumb");
  return null;
}

/** 前のメンバーIDで提出した作品なら、先に移すか聞く。提出を続けてよければ true */
async function settleOwner(): Promise<boolean> {
  const { submittedAs: as, submitKey, memberId, gameId, key } = getStudio().draft;
  if (!submitKey || !as || as.gameId !== gameId || as.memberId === memberId) return true;
  const c = await ask(
    `この作品は、前のメンバーID ${as.memberId} で提出しています。今のメンバーID ${memberId} に移してから提出しますか？`,
    [
      { label: "移してから提出する", value: "move", look: "primary" },
      { label: "移さずに、別の作品として提出する", value: "new" },
      { label: "やめる", value: "cancel" },
    ],
  );
  if (c !== "move") return c === "new";
  await savePendingEdits();
  const p = getStudio().projects.find((o) => o.key === key);
  return Boolean(p?.submittedAs) && moveProjects([p as Submitted]);
}

/** 「🚀 提出する」 */
export async function submitWork() {
  if (!readyToSubmit()) return;
  fillAuthor();
  const cover = await readyCover();
  if (!cover) return;
  const { code, memberId, gameId, key, lastSubmit } = getStudio().draft;
  const meta = readMeta(code);
  const hash = await codeHash(code + cover);
  if (isSameAsLast(lastSubmit, { memberId, gameId, hash })) {
    notify(
      "前に提出したものと、コードもサムネイルもまったく同じです。\nもう一度提出する必要はありません。直したいところがあれば、変えてから押してください。",
    );
    return;
  }
  if (!(await settleOwner())) return;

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
      ...(meta.howToPlay.trim() ? [] : ["", NO_HOW_TEXT]),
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
