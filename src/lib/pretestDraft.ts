import type { CandidatePretest, PretestAnswerMap } from "./admissionPretest";

export type PretestWork = {
  answers: PretestAnswerMap;
  index: number;
  conflicts: number[];
  started: boolean;
};

export type PretestBackup = Pick<PretestWork, "answers" | "index" | "conflicts"> & {
  version: string;
  base: PretestAnswerMap;
  sent?: PretestAnswerMap;
  moved: boolean;
};

export type DraftStorage = "device" | "tab" | "none";

// A choice is bound to one program and an immutable question set. Even an
// authorized user must never restore answers from a previous attempt.
export function pretestDraftKey(attempt: CandidatePretest) {
  return `ypia:pretest-answers:${attempt.choice_id}:${attempt.attempt_no}`;
}

export function sameAnswers(a: PretestAnswerMap, b: PretestAnswerMap) {
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => a[key] === b[key]);
}

export function needsSave(server: CandidatePretest, work: PretestWork) {
  return server.can_work && work.started && (
    !sameAnswers(server.answers ?? {}, work.answers) ||
    (server.draft_index !== undefined && server.draft_index !== work.index)
  );
}

// Only store option numbers, never questions, identity, receipt or sync tokens.
// A successful save only needs a local cursor for older versions of the RPC.
export function backupFor(server: CandidatePretest, work: PretestWork, sent?: PretestAnswerMap): PretestBackup {
  const pending = sent || needsSave(server, work) || work.conflicts.length;
  return {
    version: server.updated_at, base: pending ? server.answers ?? {} : {},
    answers: pending ? work.answers : {}, index: work.index, sent,
    conflicts: work.conflicts, moved: server.draft_index !== undefined && server.draft_index !== work.index,
  };
}

function validAnswers(value: unknown, server: CandidatePretest): value is PretestAnswerMap {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.entries(value).every(([key, option]) =>
      /^(0|[1-9]\d*)$/.test(key) && Number.isInteger(option) && option >= 0 &&
      option < (server.questions?.[Number(key)]?.options.length ?? 0));
}

function firstOpen(server: CandidatePretest, answers: PretestAnswerMap) {
  const open = server.questions?.findIndex((_, i) => answers[i] === undefined) ?? 0;
  return open < 0 ? Math.max(0, server.question_count - 1) : open;
}

function validIndex(value: unknown, total: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < total;
}

export function readBackup(server: CandidatePretest): PretestBackup | null {
  if (!server.can_work) return null;
  const key = pretestDraftKey(server);
  // Prefer a newer fallback if localStorage filled up mid-test.
  for (const name of ["sessionStorage", "localStorage"] as const) {
    try {
      const data = JSON.parse(window[name].getItem(key) ?? "null");
      if (typeof data?.version !== "string" || !validAnswers(data.answers, server)) continue;
      // Migrate drafts from tabs left open on the previous release.
      if (data.base === undefined) {
        if (!Object.keys(data.answers).length) continue;
        return { version: data.version, answers: data.answers, base: {}, moved: false,
          conflicts: [], index: firstOpen(server, data.answers) };
      }
      if (!validAnswers(data.base, server) || (data.sent && !validAnswers(data.sent, server))) continue;
      return {
        version: data.version, answers: data.answers, base: data.base, sent: data.sent,
        index: validIndex(data.index, server.question_count) ? data.index : firstOpen(server, data.answers),
        moved: data.moved === true,
        conflicts: Array.isArray(data.conflicts) ? data.conflicts.filter((i: unknown) => validIndex(i, server.question_count)) : [],
      };
    } catch { /* A blocked or broken store must not hide the server draft. */ }
  }
  return null;
}

export function writeBackup(server: CandidatePretest, backup: PretestBackup): DraftStorage {
  const key = pretestDraftKey(server);
  const json = JSON.stringify(backup);
  try {
    window.localStorage.setItem(key, json);
    try { window.sessionStorage.removeItem(key); } catch { /* Storage is independent. */ }
    return "device";
  } catch {
    try {
      window.sessionStorage.setItem(key, json);
      return "tab";
    } catch {
      return "none";
    }
  }
}

export function clearBackup(server: CandidatePretest) {
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try { window[name].removeItem(pretestDraftKey(server)); } catch { /* Storage may be disabled. */ }
  }
}

// Three-way merge: a changed revision can also mean our last save succeeded
// but the reply was lost. Never overwrite a divergent answer without asking.
export function recoverWork(server: CandidatePretest, local: PretestBackup | null): PretestWork {
  if (!server.can_work) return { answers: {}, index: 0, started: false, conflicts: [] };
  const answers = { ...server.answers };
  const conflicts: number[] = [];
  const current = server.updated_at === local?.version;
  let preferLocalIndex = current;
  if (local) {
    const base = !current && local.sent && sameAnswers(local.sent, answers) ? local.sent : local.base;
    for (const [key, answer] of Object.entries(local.answers)) {
      if (answer === answers[key]) continue;
      const conflict = local.conflicts.includes(Number(key));
      if (answer === base[key] && !conflict) continue;
      if (answers[key] !== undefined && (conflict || (!current && answers[key] !== base[key]))) {
        conflicts.push(Number(key));
      }
      answers[key] = answer;
      preferLocalIndex = true;
    }
    if (local.moved && sameAnswers(base, server.answers ?? {})) preferLocalIndex = true;
  }
  const cursor = preferLocalIndex && local ? local.index : server.draft_index;
  return {
    answers, conflicts, started: !!local || server.status === "in_progress" || Object.keys(answers).length > 0,
    index: validIndex(cursor, server.question_count) ? cursor : firstOpen(server, answers),
  };
}
