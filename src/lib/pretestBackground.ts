import type { CandidatePretest } from "./admissionPretest";
import { needsSave, type PretestWork } from "./pretestDraft";
import type { PretestSession } from "./pretestSession";

const queue = "ypia-pretest-sync-v1";
const endpoint = import.meta.env.VITE_SUPABASE_URL;
const apiKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

function hasSyncManager() {
  return !!endpoint && !!apiKey && "serviceWorker" in navigator && "SyncManager" in window && "caches" in window;
}

export function supportsBackgroundSave() {
  return !!endpoint && !!apiKey && ("keepalive" in Request.prototype || hasSyncManager());
}

// Only an expiring, write-only ticket can travel with a detached request.
function syncBody(programId: string, server: CandidatePretest, work: PretestWork) {
  return {
    p_action: "sync", p_access_key: server.sync_token, p_program_id: programId, p_choice_id: server.choice_id,
    p_answers: { index: work.index, answers: work.answers }, p_expected_at: server.updated_at,
  };
}

// pagehide may be the last synchronous event. Start the request before the
// document is discarded, including on browsers without Background Sync.
export function saveOnExit(programId: string, session: PretestSession) {
  const { server, work, phase, online, submitting } = session.snapshot();
  if (!online || submitting || phase === "blocked" || work.conflicts.length || !server.sync_token
    || !needsSave(server, work) || !endpoint || !apiKey || !("keepalive" in Request.prototype)) return;
  const headers = new Headers({ apikey: apiKey, "Content-Type": "application/json" });
  if (apiKey.startsWith("eyJ")) headers.set("Authorization", "Bearer " + apiKey);
  void fetch(new URL("/rest/v1/rpc/admission_pretest_candidate", endpoint), {
    method: "POST", body: JSON.stringify(syncBody(programId, server, work)), headers,
    credentials: "omit", redirect: "error", keepalive: true,
  }).catch(() => { /* Recover the local backup on the next authorized view. */ });
}

type SyncRegistration = ServiceWorkerRegistration & { sync: { register: (tag: string) => Promise<void> } };
let registration: Promise<ServiceWorkerRegistration> | undefined;
export function prepareBackgroundSave() {
  if (!hasSyncManager() || registration) return;
  registration = navigator.serviceWorker.register("/pretest-sync.js", { scope: "/pendaftaran/" })
    .then(() => navigator.serviceWorker.ready);
  void registration.catch(() => { registration = undefined; });
}

// Ordering matters when several answers change before the browser finishes a
// Cache write. There is just one latest snapshot per choice and attempt.
let writes = Promise.resolve();
export function queueBackgroundSave(programId: string, server: CandidatePretest, work: PretestWork | null) {
  if (!hasSyncManager()) return;
  const path = `/pendaftaran/pretest-sync/${server.choice_id}/${server.attempt_no}`;
  const job = work && server.sync_token && server.can_work && !work.conflicts.length ? {
    id: crypto.randomUUID(), endpoint, apiKey, created: Date.now(),
    body: syncBody(programId, server, work),
  } : null;
  writes = writes.then(async () => {
    const cache = await caches.open(queue);
    if (!job) {
      await cache.delete(path);
      return;
    }
    await cache.put(path, Response.json(job));
    prepareBackgroundSave();
    // A delayed worker installation must not stall updates to the cache.
    void registration?.then((ready) => (ready as SyncRegistration).sync.register(queue)).catch(() => {});
  }).catch(() => { /* The durable page backup and foreground retry remain available. */ });
}
