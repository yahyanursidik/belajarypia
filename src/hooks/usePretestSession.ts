import { useEffect, useState } from "react";
import type { CandidatePretest } from "../lib/admissionPretest";
import { admissionMutationError } from "../lib/admissionWorkspace";
import { prepareBackgroundSave, queueBackgroundSave, saveOnExit, supportsBackgroundSave } from "../lib/pretestBackground";
import { clearBackup, pretestDraftKey } from "../lib/pretestDraft";
import { PretestRequestError, PretestSession, type PretestRequest } from "../lib/pretestSession";
import { supabase } from "../lib/supabase";

function candidateRequest(programId: string, choiceId: string | null, accessKey: string | null): PretestRequest {
  return async (action, signal, attempt, work) => {
    // Older servers still support saving answers. Feature detection keeps the
    // local cursor available throughout a rolling frontend/database deployment.
    const compact = action === "save" && attempt?.draft_index !== undefined;
    const background = supportsBackgroundSave();
    const answers = action === "view" ? (background ? { background_sync: true } : null)
      : compact ? { answers: work?.answers, index: work?.index, background_sync: background } : work?.answers;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 18000);
    const abort = () => timeout.abort();
    signal.addEventListener("abort", abort, { once: true });
    try {
      const { data, error, status } = await supabase.rpc("admission_pretest_candidate", {
        p_program_id: programId, p_choice_id: attempt?.choice_id ?? choiceId, p_access_key: accessKey,
        p_action: compact ? "autosave" : action, p_answers: answers, p_expected_at: attempt?.updated_at ?? null,
      }).abortSignal(timeout.signal);
      if (error) {
        if (status === 0 || status >= 500 || status === 429 || status === 408) {
          throw new PretestRequestError("retry", "Koneksi ke server terganggu.");
        }
        if (action !== "view" && /sudah berubah|sudah ditutup/.test(error.message)) {
          throw new PretestRequestError("refresh", error.message);
        }
        if (status === 401 || status === 403) {
          throw new PretestRequestError("blocked", "Akses tidak tersedia. Masuk kembali atau gunakan tautan pribadi terbaru.");
        }
        throw new PretestRequestError("blocked", admissionMutationError(error));
      }
      if (!data) return null;
      if (!data.updated_at || !data.choice_id || !data.attempt_no) throw new Error();
      return compact
        ? { ...attempt, ...data, status: "in_progress", answers: work?.answers } as CandidatePretest
        : data as CandidatePretest;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  };
}

type LoadState = { session?: PretestSession; error?: string; ready: boolean };
export function usePretestSession(programId: string, choiceId: string | null, accessKey: string | null,
  userId: string | undefined, loading: boolean) {
  const [state, setState] = useState<LoadState>({ ready: false });
  const [reload, setReload] = useState(0);
  const retry = () => setReload((n) => n + 1);

  useEffect(() => {
    if (loading) return;
    if (!userId && !accessKey) {
      setState({ ready: true });
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const request = candidateRequest(programId, choiceId, accessKey);
    setState({ ready: false });
    async function open() {
      try {
        const attempt = await request("view", signal);
        if (signal.aborted) return;
        if (!attempt) {
          setState({ ready: true });
          return;
        }
        const show = () => {
          if (signal.aborted) return;
          if (attempt.can_work) prepareBackgroundSave();
          else {
            clearBackup(attempt);
            queueBackgroundSave(programId, attempt, null);
          }
          const session = new PretestSession(attempt, navigator.onLine, request,
            (server, work) => queueBackgroundSave(programId, server, work));
          setState({ ready: true, session });
        };
        // Do not let a second offline tab replace the first tab's pending backup.
        if (!attempt.can_work) return show();
        try {
          if (!navigator.locks) return show();
          await navigator.locks.request(pretestDraftKey(attempt), { ifAvailable: true }, async (lock) => {
            if (signal.aborted) return;
            if (!lock) {
              setState({ ready: true, error: "Pre-test sedang terbuka di tab lain. Lanjutkan di sana atau tutup tab itu lalu coba lagi." });
              return;
            }
            show();
            await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
          });
        } catch (error) {
          if (!(error instanceof DOMException && error.name === "SecurityError")) throw error;
          show();
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof PretestRequestError && error.reason === "blocked") {
          setState({ ready: true, error: error.message });
          return;
        }
        setState({ ready: true, error: "Koneksi terganggu. Halaman akan mencoba lagi setelah internet tersambung." });
        window.addEventListener("online", retry, { once: true, signal });
        if (navigator.onLine) timer = setTimeout(retry, 8000);
      }
    }
    void open();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [accessKey, choiceId, loading, programId, reload, userId]);
  return { ...state, retry };
}

export function usePretestConnectivity(programId: string, session: PretestSession) {
  useEffect(() => {
    const stop = session.start();
    let leaving = false;
    const connectivity = () => {
      leaving = false;
      session.connection(navigator.onLine);
    };
    const exit = () => {
      leaving = true;
      saveOnExit(programId, session);
    };
    const visibility = () => {
      if (!document.hidden) connectivity();
      else if (!leaving) session.hide();
    };
    window.addEventListener("online", connectivity);
    window.addEventListener("offline", connectivity);
    window.addEventListener("pagehide", exit);
    window.addEventListener("pageshow", connectivity);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("online", connectivity);
      window.removeEventListener("offline", connectivity);
      window.removeEventListener("pagehide", exit);
      window.removeEventListener("pageshow", connectivity);
      document.removeEventListener("visibilitychange", visibility);
      stop();
    };
  }, [programId, session]);
}
