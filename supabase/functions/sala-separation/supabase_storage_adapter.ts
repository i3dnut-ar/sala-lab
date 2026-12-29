// SALA LAB — Supabase Storage adapter.
// Uses a server-side Supabase client supplied by the Edge Function.
// The bucket is private and is never exposed through a public URL.

import type { PrivateStoragePort } from "./pipeline.ts";

type StorageClient = {
  storage: {
    from(bucket: string): {
      download(path: string): Promise<{ data: Blob | null; error: { message?: string } | null }>;
      upload(path: string, body: Uint8Array, options: {
        contentType: string; upsert: boolean; cacheControl?: string;
      }): Promise<{ data: { path?: string } | null; error: { message?: string } | null }>;
      list(prefix: string, options: {
        limit: number; offset: number; search: string;
      }): Promise<{ data: Array<{ name: string; metadata?: { size?: number } | null }> | null; error: { message?: string } | null }>;
    };
  };
};

function validateObjectPath(path: string): string {
  if (!path || path.length > 512 || path.startsWith("/") || path.includes("\\") ||
      path.split("/").some(part => !part || part === "." || part === "..")) {
    throw new Error("invalid_storage_path");
  }
  return path;
}

export class SupabasePrivateStorageAdapter implements PrivateStoragePort {
  readonly #client: StorageClient;
  readonly #bucket: string;

  constructor(client: StorageClient, bucket = "ensayos-privado") {
    this.#client = client;
    this.#bucket = bucket;
  }

  async downloadSource(path: string): Promise<Uint8Array> {
    const safePath = validateObjectPath(path);
    const { data, error } = await this.#client.storage.from(this.#bucket).download(safePath);
    if (error || !data) throw new Error("private_source_download_failed");
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (!bytes.length) throw new Error("private_source_empty");
    return bytes;
  }

  async put(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const safePath = validateObjectPath(path);
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new Error("private_storage_empty_object");
    const { data, error } = await this.#client.storage.from(this.#bucket).upload(safePath, bytes, {
      contentType: contentType || "application/octet-stream",
      cacheControl: "3600",
      upsert: false,
    });
    if (error || !data?.path) throw new Error("private_storage_upload_failed");
  }

  async exists(path: string): Promise<boolean> {
    const safePath = validateObjectPath(path);
    const parts = safePath.split("/");
    const filename = parts.pop()!;
    const folder = parts.join("/");
    const { data, error } = await this.#client.storage.from(this.#bucket).list(folder, {
      limit: 100,
      offset: 0,
      search: filename,
    });
    if (error || !data) return false;
    const object = data.find(item => item.name === filename);
    return Boolean(object && Number(object.metadata?.size ?? 0) > 0);
  }
}
