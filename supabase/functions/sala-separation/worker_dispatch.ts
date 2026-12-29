export type WorkerDispatchResult =
  | { state: "disabled" }
  | { state: "misconfigured"; reason: "supabase_url_missing" | "secret_default_missing" }
  | { state: "dispatched"; http_status: number }
  | { state: "rejected"; http_status: number }
  | { state: "failed" };

type DispatchOptions = {
  getEnv: (name: string) => string | undefined;
  fetcher?: typeof fetch;
};

function readDefaultSecret(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const keys = JSON.parse(raw);
    const key = keys && typeof keys === "object" ? keys.default : null;
    return typeof key === "string" && key.length > 0 ? key : null;
  } catch {
    return null;
  }
}

/**
 * Calls the private worker only after two explicit server-side opt-ins.
 * The secret is read at runtime and is never returned, logged, or persisted.
 */
export async function dispatchSeparationWorker(
  jobId: string,
  options: DispatchOptions,
): Promise<WorkerDispatchResult> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
    return { state: "rejected", http_status: 400 };
  }

  if (
    options.getEnv("SALA_WORKER_DISPATCH_ENABLED") !== "true" ||
    options.getEnv("SALA_LALAL_LIVE_ENABLED") !== "true"
  ) {
    return { state: "disabled" };
  }

  const baseUrl = options.getEnv("SUPABASE_URL");
  if (!baseUrl) return { state: "misconfigured", reason: "supabase_url_missing" };

  const secret = readDefaultSecret(options.getEnv("SUPABASE_SECRET_KEYS"));
  if (!secret) return { state: "misconfigured", reason: "secret_default_missing" };

  let endpoint: URL;
  try {
    endpoint = new URL("/functions/v1/sala-separation-worker", baseUrl);
  } catch {
    return { state: "misconfigured", reason: "supabase_url_missing" };
  }
  if (endpoint.protocol !== "https:") {
    return { state: "misconfigured", reason: "supabase_url_missing" };
  }

  try {
    const response = await (options.fetcher ?? fetch)(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        apikey: secret,
        "content-type": "application/json",
      },
      body: JSON.stringify({ job_id: jobId }),
    });
    return response.ok
      ? { state: "dispatched", http_status: response.status }
      : { state: "rejected", http_status: response.status };
  } catch {
    return { state: "failed" };
  }
}
