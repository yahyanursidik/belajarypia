import { pretestWasSubmitted, type CandidatePretest, type PretestAnswerMap } from "./admissionPretest.ts";
import {
  backupFor, clearBackup, needsSave, readBackup, recoverWork, writeBackup,
  type DraftStorage, type PretestWork,
} from "./pretestDraft.ts";

export type PretestAction = "view" | "save" | "submit";
export type PretestRequest = (action: PretestAction, signal: AbortSignal, attempt?: CandidatePretest, work?: PretestWork) =>
  Promise<CandidatePretest | null>;

export class PretestRequestError extends Error {
  readonly reason: "retry" | "refresh" | "blocked";
  constructor(reason: PretestRequestError["reason"], message: string) {
    super(message);
    this.reason = reason;
  }
}

type Snapshot = {
  server: CandidatePretest;
  work: PretestWork;
  storage: DraftStorage;
  online: boolean;
  phase: "ready" | "checking" | "saving" | "retry" | "blocked";
  submitting: boolean;
  notice: string;
};

type BackgroundSave = (server: CandidatePretest, work: PretestWork | null) => void;

// One writer per open attempt. The server revision advances only on a confirmed
// response. Edits made during an RPC remain in work and are saved on the next pass.
export class PretestSession {
  private state: Snapshot;
  private listeners = new Set<() => void>();
  private request: PretestRequest;
  private background: BackgroundSave;
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private controller?: AbortController;
  private sent?: PretestAnswerMap;
  private checkServer = false;
  private active = false;
  private retryDelay = 2000;

  constructor(server: CandidatePretest, online: boolean, request: PretestRequest, background: BackgroundSave) {
    this.request = request;
    this.background = background;
    this.state = {
      server, online, work: recoverWork(server, readBackup(server)), storage: "device",
      phase: "ready", submitting: false, notice: "",
    };
  }

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(patch: Partial<Snapshot>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  start() {
    this.active = true;
    this.persist();
    this.schedule(0);
    return () => {
      this.active = false;
      this.cancelTimer();
      this.controller?.abort();
      this.enqueue();
    };
  }

  private persist() {
    const { server, work, storage } = this.state;
    if (!server.can_work || !work.started) return;
    const saved = writeBackup(server, backupFor(server, work, this.sent));
    if (saved !== storage) this.update({ storage: saved });
  }

  private enqueue() {
    const { server, work, phase, submitting } = this.state;
    const queueable = !submitting && needsSave(server, work) && !work.conflicts.length && phase !== "blocked";
    this.background(server, queueable ? work : null);
  }

  private edit(work: PretestWork) {
    if (!this.active || this.state.submitting || !this.state.server.can_work || this.state.phase === "blocked") return;
    this.update({ work });
    // Synchronous, in the input event itself, before the tab can disappear.
    this.persist();
    if (!this.state.online || this.state.phase === "retry" || work.conflicts.length) this.enqueue();
    this.schedule(900);
  }

  go(index: number) {
    const { server, work } = this.state;
    if (index >= 0 && index < server.question_count) this.edit({ ...work, started: true, index });
  }

  answer(index: number, answer: number) {
    const { work } = this.state;
    this.edit({ ...work, started: true, index, answers: { ...work.answers, [index]: answer },
      conflicts: work.conflicts.filter((i) => i !== index) });
  }

  connection(online: boolean) {
    this.update({ online });
    if (online) void this.flush();
    else {
      this.cancelTimer();
      this.enqueue();
      this.controller?.abort();
    }
  }

  hide() {
    if (!this.active || !needsSave(this.state.server, this.state.work)) return;
    if (this.state.online) void this.flush();
    else this.enqueue();
  }

  private cancelTimer() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private canWrite() {
    const { server, work, online, phase } = this.state;
    return this.active && online && server.can_work && !work.conflicts.length && phase !== "blocked";
  }

  private schedule(delay: number) {
    const { server, work, submitting } = this.state;
    if (this.timer !== undefined || this.running || submitting || !this.canWrite()) return;
    if (!this.checkServer && !needsSave(server, work)) return;
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  flush() {
    this.cancelTimer();
    if (this.running || this.state.submitting || !this.canWrite()) return this.running;
    if (!this.checkServer && !needsSave(this.state.server, this.state.work)) return;
    this.running = this.run(this.checkServer ? "view" : "save").finally(() => {
      this.running = undefined;
      this.schedule(this.state.phase === "retry" ? this.retryDelay : 0);
    });
    return this.running;
  }

  async submit() {
    if (!this.canWrite() || this.state.submitting || this.checkServer) return;
    this.cancelTimer();
    this.update({ submitting: true, notice: "" });
    this.background(this.state.server, null);
    try {
      await this.running;
      if (!this.canWrite() || this.checkServer || this.state.phase !== "ready") return;
      await this.run("submit");
    } finally {
      this.update({ submitting: false });
      if (this.active && this.checkServer) this.enqueue();
      this.schedule(this.state.phase === "retry" ? this.retryDelay : 0);
    }
  }

  private async run(action: PretestAction) {
    const { server, work } = this.state;
    const controller = new AbortController();
    this.controller = controller;
    if (action === "save") {
      this.sent = work.answers;
      this.persist();
    }
    this.update({ phase: action === "view" ? "checking" : "saving" });
    try {
      const next = await this.request(action, controller.signal, server, work);
      if (!this.active) return;
      if (!next) throw new PretestRequestError("blocked", "Akses sudah berubah. Buka tautan pribadi terbaru atau masuk kembali.");
      if (next.choice_id !== server.choice_id || next.attempt_no !== server.attempt_no) {
        throw new PretestRequestError("blocked", "Percobaan sudah berubah. Buka kembali pre-test untuk melanjutkan.");
      }
      if (action === "submit" && !pretestWasSubmitted(next)) throw new Error("Pengiriman belum terkonfirmasi.");
      const latest = this.state.work;
      const merged = action === "view" || !next.can_work
        ? recoverWork(next, backupFor(server, latest, this.sent)) : latest;
      this.sent = undefined;
      this.retryDelay = 2000;
      this.checkServer = false;
      this.update({ server: next, work: merged, phase: "ready" });
      if (next.can_work) this.persist();
      else clearBackup(next);
      if (this.state.online) this.background(next, null);
      else this.enqueue();
    } catch (error) {
      if (!this.active) return;
      const reason = error instanceof PretestRequestError ? error.reason : "retry";
      // A lost response may have committed. Re-read before retrying a draft.
      // Submission is NEVER replayed by a timer or a connectivity event.
      this.checkServer = true;
      if (reason === "blocked") {
        this.update({ phase: "blocked", notice: (error as PretestRequestError).message });
      } else {
        this.retryDelay = reason === "refresh" ? 0 : Math.min(30000, Math.max(1000, this.retryDelay * 2));
        this.update({ phase: "retry", ...(action === "submit" ? {
          notice: "Pengiriman belum terkonfirmasi. Setelah tersambung, periksa jawaban lalu kirim lagi jika hasil belum muncul.",
        } : {}) });
      }
      this.enqueue();
    } finally {
      this.controller = undefined;
    }
  }
}
