import { SupabasePrivateStorageAdapter } from "./supabase_storage_adapter.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("Supabase Storage adapter: descarga, carga y verifica objetos privados", async () => {
  const objects = new Map<string, Uint8Array>();
  const calls: string[] = [];
  const client = {
    storage: {
      from(bucket: string) {
        assert(bucket === "ensayos-privado", "must use the private rehearsal bucket");
        return {
          async download(path: string) {
            calls.push("download:" + path);
            const bytes = objects.get(path);
            return { data: bytes ? new Blob([Uint8Array.from(bytes).buffer]) : null, error: bytes ? null : { message: "missing" } };
          },
          async upload(path: string, body: Uint8Array, options: { upsert: boolean }) {
            calls.push("upload:" + path);
            assert(options.upsert === false, "must not overwrite existing objects");
            objects.set(path, body);
            return { data: { path }, error: null };
          },
          async list(folder: string, options: { search: string }) {
            calls.push("list:" + folder + ":" + options.search);
            const key = folder ? folder + "/" + options.search : options.search;
            const bytes = objects.get(key);
            return { data: bytes ? [{ name: options.search, metadata: { size: bytes.length } }] : [], error: null };
          },
        };
      },
    },
  };
  const adapter = new SupabasePrivateStorageAdapter(client);
  const source = new Uint8Array([9, 8, 7]);
  objects.set("ensayos/tema.m4a", source);
  const downloaded = await adapter.downloadSource("ensayos/tema.m4a");
  assert(downloaded.length === 3, "source should be downloaded from private bucket");
  await adapter.put("separaciones/job-1/voz.audio", new Uint8Array([1, 2]), "audio/mp4");
  assert(await adapter.exists("separaciones/job-1/voz.audio"), "uploaded object should be verified");
  assert(calls.includes("upload:separaciones/job-1/voz.audio"), "upload should target expected path");
});

Deno.test("Supabase Storage adapter: rechaza rutas inseguras", async () => {
  const client = { storage: { from() { throw new Error("must not reach storage"); } } };
  const adapter = new SupabasePrivateStorageAdapter(client);
  let rejected = false;
  try { await adapter.downloadSource("../private/file.m4a"); } catch { rejected = true; }
  assert(rejected, "path traversal must be rejected");
});

Deno.test("Supabase Storage adapter: no considera existente un objeto vacío", async () => {
  const client = {
    storage: {
      from() {
        return {
          async download() { return { data: null, error: null }; },
          async upload() { return { data: { path: "empty.audio" }, error: null }; },
          async list() { return { data: [{ name: "empty.audio", metadata: { size: 0 } }], error: null }; },
        };
      },
    },
  };
  const adapter = new SupabasePrivateStorageAdapter(client);
  assert(!(await adapter.exists("empty.audio")), "zero-byte object must fail verification");
});
