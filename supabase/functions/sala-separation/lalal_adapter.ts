// SALA LAB — LALAL.AI API v1.1 adapter.
// Real HTTP implementation, but intentionally not imported by the active handler.
// No request is made until an explicitly authorized integration run invokes it.

import type { ProviderPort, ProviderTaskState, StemName } from "./pipeline.ts";

const API_BASE = "https://www.lalal.ai/api/v1";
const DOWNLOAD_HOST_SUFFIX = ".lalal.ai";
const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 30_000;

type FetchLike = typeof fetch;

type UploadResponse = { id?: unknown };
type StartResponse = { task_id?: unknown };
type TrackResponse = {
  type?: unknown;
  label?: unknown;
  url?: unknown;
  size?: unknown;
};
type CheckItem = {
  status?: unknown;
  progress?: unknown;
  error?: unknown;
  result?: { duration?: unknown; tracks?: unknown };
};
type CheckResponse = { result?: Record<string, CheckItem> };

function requiredString(value: unknown, code: string): string {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error(code);
  return value;
}

function safeFilename(value: string): string {
  const base = value.split(/[\\/]/).pop()?.replace(/[\r\n"]/g, "_").trim();
  if (!base || base === "." || base === "..") throw new Error("invalid_filename");
  return base.slice(0, 180);
}

function parseTrack(value: unknown): { type: "stem" | "back"; label: string; url: string; size?: number | null } {
  if (!value || typeof value !== "object") throw new Error("lalal_invalid_track");
  const track = value as TrackResponse;
  if (track.type !== "stem" && track.type !== "back") throw new Error("lalal_invalid_track_type");
  const label = requiredString(track.label, "lalal_missing_track_label");
  const url = requiredString(track.url, "lalal_missing_track_url");
  if (track.size !== undefined && track.size !== null && (!Number.isFinite(track.size) || Number(track.size) < 0)) {
    throw new Error("lalal_invalid_track_size");
  }
  return { type: track.type, label, url, ...(track.size === undefined ? {} : { size: track.size as number | null }) };
}

export class LalalApiAdapter implements ProviderPort {
  readonly #licenseKey: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;

  constructor(options: { licenseKey: string; enabled: boolean; fetchImpl?: FetchLike; timeoutMs?: number }) {
    if (options.enabled !== true) throw new Error("lalal_live_disabled");
    this.#licenseKey = requiredString(options.licenseKey, "lalal_license_key_missing");
    this.#fetch = options.fetchImpl ?? fetch;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async #api(path: string, init: RequestInit): Promise<Response> {
    const response = await this.#fetch(`${API_BASE}${path}`, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(this.#timeoutMs),
      headers: {
        "X-License-Key": this.#licenseKey,
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      // Never include provider response bodies or request headers in thrown errors/logs.
      throw new Error(`lalal_http_${response.status}`);
    }
    return response;
  }

  async upload(source: Uint8Array, filename: string): Promise<{ sourceId: string }> {
    if (!(source instanceof Uint8Array) || source.byteLength === 0) throw new Error("lalal_empty_source");
    const response = await this.#api("/upload/", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeFilename(filename)}"`,
      },
      body: (() => { const body = new ArrayBuffer(source.byteLength); new Uint8Array(body).set(source); return body; })(),
    });
    const body = await response.json() as UploadResponse;
    return { sourceId: requiredString(body.id, "lalal_upload_missing_id") };
  }

  async start(sourceId: string, stems: StemName[], idempotencyKey: string): Promise<{ taskId: string }> {
    requiredString(sourceId, "lalal_source_id_missing");
    requiredString(idempotencyKey, "lalal_idempotency_key_missing");
    const allowed = new Set<StemName>(["vocals", "drum", "bass"]);
    if (stems.length !== 3 || new Set(stems).size !== 3 || stems.some(stem => !allowed.has(stem))) {
      throw new Error("lalal_invalid_stem_list");
    }
    const response = await this.#api("/split/multistem/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source_id: sourceId,
        presets: { stem_list: stems, splitter: "auto" },
        idempotency_key: idempotencyKey,
      }),
    });
    const body = await response.json() as StartResponse;
    return { taskId: requiredString(body.task_id, "lalal_start_missing_task_id") };
  }

  async check(taskId: string): Promise<ProviderTaskState> {
    requiredString(taskId, "lalal_task_id_missing");
    const response = await this.#api("/check/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task_ids: [taskId] }),
    });
    const body = await response.json() as CheckResponse;
    const item = body.result?.[taskId];
    if (!item || typeof item.status !== "string") throw new Error("lalal_check_missing_task");
    switch (item.status) {
      case "progress":
        return {
          status: "progress",
          progress: Number.isFinite(item.progress) ? Math.max(0, Math.min(100, Number(item.progress))) : 0,
        };
      case "success": {
        const result = item.result;
        if (!result || !Array.isArray(result.tracks)) throw new Error("lalal_success_missing_tracks");
        const durationSeconds = Number(result.duration);
        if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error("lalal_invalid_duration");
        return { status: "success", tracks: result.tracks.map(parseTrack), durationSeconds };
      }
      case "error": {
        const err = item.error && typeof item.error === "object" ? item.error as Record<string, unknown> : {};
        return { status: "error", code: typeof err.code === "string" ? err.code : undefined, detail: "provider_task_failed" };
      }
      case "cancelled":
        return { status: "cancelled" };
      case "server_error":
        return { status: "server_error", detail: "provider_server_error" };
      default:
        throw new Error("lalal_unknown_task_status");
    }
  }

  async download(url: string): Promise<Uint8Array> {
    let current = new URL(url);
    for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
      if (current.protocol !== "https:" ||
          !(current.hostname === "lalal.ai" || current.hostname.endsWith(DOWNLOAD_HOST_SUFFIX)) ||
          current.username || current.password || current.port) {
        throw new Error("lalal_download_host_rejected");
      }
      const response = await this.#fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        headers: { "X-License-Key": this.#licenseKey },
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location || redirect === MAX_REDIRECTS) throw new Error("lalal_download_redirect_rejected");
        current = new URL(location, current);
        continue;
      }
      if (!response.ok) throw new Error(`lalal_download_http_${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length) throw new Error("lalal_empty_download");
      return bytes;
    }
    throw new Error("lalal_download_redirect_limit");
  }

  async delete(sourceId: string): Promise<void> {
    requiredString(sourceId, "lalal_source_id_missing");
    await this.#api("/delete/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source_id: sourceId }),
    });
  }
}
