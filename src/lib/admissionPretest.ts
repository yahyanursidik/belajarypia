export type PretestPurpose = "selection" | "diagnostic";
export type PretestStatus = "pending" | "in_progress" | "passed" | "below_minimum" | "completed";
export type PretestResultMode = "score" | "report" | "hidden";
export type PretestAnswerMap = Record<string, number>;

export type CandidateQuestion = {
  prompt: string;
  topic: string;
  options: string[];
};
export type PretestQuestion = CandidateQuestion & { points: number; correct: number };
export type PretestConfig = {
  title: string;
  instructions: string;
  purpose: PretestPurpose;
  passing_score: number | null;
  questions: PretestQuestion[];
};
export type PretestVersion = PretestConfig & { id: string; published_at: string; retired_at: string | null };
export type PublicPretest = Pick<PretestConfig, "title" | "purpose" | "passing_score"> & { question_count: number };
export type PretestSummary = { purpose: PretestPurpose; status: PretestStatus; score: number | null };
export type PretestTopicResult = { label: string; earned: number; total: number };
export type PretestCandidateReport = { correct_count: number; topics: PretestTopicResult[] };
export type CandidatePretest = PublicPretest & PretestSummary & {
  choice_id: string;
  program_name: string;
  instructions: string;
  questions: CandidateQuestion[] | null;
  answers: PretestAnswerMap | null;
  can_work: boolean;
  attempt_no: number;
  updated_at: string;
  draft_index?: number | null;
  sync_token?: string | null;
  submitted?: boolean;
  result_mode?: PretestResultMode;
  report?: PretestCandidateReport | null;
};
export type PretestAttempt = Pick<PretestSummary, "status" | "score"> & {
  attempt_no: number;
  answers: PretestAnswerMap;
  submitted_at: string;
};
export type PretestReview = PretestSummary & Pick<PretestConfig, "title" | "passing_score" | "questions"> & {
  attempt_no: number;
  updated_at: string;
  history: PretestAttempt[];
  guest: boolean;
  can_update: boolean;
};

export const pretestStatusLabels: Record<PretestStatus, string> = {
  pending: "Belum mulai",
  in_progress: "Sedang dikerjakan",
  passed: "Memenuhi nilai minimum",
  below_minimum: "Di bawah nilai minimum",
  completed: "Pre-test selesai",
};
export const pretestStatusTones: Record<PretestStatus, string> = {
  pending: "slate",
  in_progress: "blue",
  passed: "emerald",
  below_minimum: "amber",
  completed: "emerald",
};
export const pretestStatusFilters = {
  pretest_pending: "Pre-test belum dikirim",
  pretest_submitted: "Pre-test sudah dikirim",
  pretest_below_minimum: "Pre-test di bawah nilai minimum",
} as const;
export const pretestPurposeLabels: Record<PretestPurpose, string> = { selection: "Seleksi", diagnostic: "Pemetaan awal" };
export const pretestQuestionsPerPage = 20;
const scoreFormatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });

export function pretestScore(score: number | null) {
  return score === null ? "Belum tersedia" : `${scoreFormatter.format(score)} / 100`;
}

export function pretestBlocksAdmission(pretest: PretestSummary | null | undefined) {
  return pretest?.purpose === "selection" && pretest.status !== "passed";
}

export function pretestWasSubmitted(attempt: Pick<CandidatePretest, "submitted" | "score">) {
  return attempt.submitted ?? (attempt.score !== null);
}

export function pretestQuestionRange(total: number, index: number) {
  const position = Math.max(0, Math.min(index, total - 1));
  const start = Math.floor(position / pretestQuestionsPerPage) * pretestQuestionsPerPage;
  return { start, end: Math.min(start + pretestQuestionsPerPage, total) };
}

export function pretestTopicResults(questions: PretestQuestion[], answers: PretestAnswerMap) {
  const topics = new Map<string, PretestTopicResult>();
  questions.forEach((question, index) => {
    const label = question.topic.trim() || "Umum";
    const key = label.toLocaleLowerCase("id-ID");
    const topic = topics.get(key) ?? { label, earned: 0, total: 0 };
    topic.total += question.points;
    if (answers[index] === question.correct) topic.earned += question.points;
    topics.set(key, topic);
  });
  return [...topics.values()];
}

export function pretestPath(programId: string, choiceId?: string | null, accessKey?: string | null) {
  return `/pendaftaran/${programId}/pre-test${choiceId ? `?pengajuan=${encodeURIComponent(choiceId)}` : ""}${accessKey ? `#akses=${encodeURIComponent(accessKey)}` : ""}`;
}

export const pretestKeyPattern = /^[a-f0-9]{64}$/;
const receiptKey = (programId: string, choiceId?: string | null) => `ypia:pretest-receipt:${programId}:${choiceId ?? "pending"}`;

export function getPretestReceipt(programId: string, choiceId?: string | null) {
  try {
    return (choiceId && sessionStorage.getItem(receiptKey(programId, choiceId))) || sessionStorage.getItem(receiptKey(programId));
  } catch {
    return null;
  }
}

export function savePretestReceipt(programId: string, choiceId: string | null, key: string) {
  try {
    sessionStorage.setItem(receiptKey(programId, choiceId), key);
    if (choiceId && sessionStorage.getItem(receiptKey(programId)) === key) sessionStorage.removeItem(receiptKey(programId));
    return true;
  } catch {
    return false;
  }
}

export async function pretestReceipt(key?: string | null) {
  const toHex = (bytes: Uint8Array) => Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  const accessKey = key && pretestKeyPattern.test(key) ? key : toHex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accessKey));
  return { key: accessKey, hash: toHex(new Uint8Array(digest)) };
}
