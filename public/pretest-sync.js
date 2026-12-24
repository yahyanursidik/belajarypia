// Only handle background writes. Do not intercept navigation or cache LMS pages.
const queue = "ypia-pretest-sync-v1";

self.addEventListener("sync", (event) => {
  if (event.tag === queue) event.waitUntil(flushPretestDrafts());
});

async function flushPretestDrafts() {
  const cache = await caches.open(queue);
  const results = await Promise.allSettled((await cache.keys()).map(async (key) => {
    const job = await (await cache.match(key))?.json();
    if (!job) return;
    if (Date.now() - job.created < 86400000 && job.body?.p_action === "sync") {
      const url = new URL("/rest/v1/rpc/admission_pretest_candidate", job.endpoint);
      const headers = { apikey: job.apiKey, "Content-Type": "application/json" };
      if (job.apiKey.startsWith("eyJ")) headers.Authorization = "Bearer " + job.apiKey;
      const response = await fetch(url, {
        method: "POST", body: JSON.stringify(job.body), headers, credentials: "omit", redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      // A stale or expired job needs the next authenticated view to merge.
      if (response.status >= 500 || [408, 429].includes(response.status)) throw new Error("Retry");
    }
    const current = await (await cache.match(key))?.json();
    if (current?.id === job.id) await cache.delete(key);
  }));
  if (results.some((result) => result.status === "rejected")) throw new Error("Retry");
}
