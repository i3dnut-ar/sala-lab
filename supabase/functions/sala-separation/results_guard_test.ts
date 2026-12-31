import { expectedResultPath, ownsJob, validateResultPaths } from "./results_guard.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const jobId = "123e4567-e89b-42d3-a456-426614174000";
const deviceId = "cel-abcdefghijklmnopqrst";
const ensayoId = "abcdefghijklmnop";

Deno.test("status y results exigen coincidencia de dispositivo y ensayo", () => {
  const owned = { owner_device_id: deviceId, ensayo_id: ensayoId };
  assert(ownsJob(owned, deviceId, ensayoId), "debe aceptar al propietario del ensayo");
  assert(!ownsJob(owned, deviceId, "ponmlkjihgfedcba"), "debe rechazar otro ensayo");
  assert(!ownsJob(owned, "cel-xxxxxxxxxxxxxxxxxxxx", ensayoId), "debe rechazar otro dispositivo");
  assert(!ownsJob(null, deviceId, ensayoId), "debe rechazar un job inexistente");
});

Deno.test("acepta únicamente los cuatro paths esperados", () => {
  const paths = {
    Voz: expectedResultPath(jobId, "Voz"),
    "Batería": expectedResultPath(jobId, "Batería"),
    Bajo: expectedResultPath(jobId, "Bajo"),
    Resto: expectedResultPath(jobId, "Resto"),
  };
  assert(validateResultPaths(jobId, paths), "debe aceptar los cuatro paths exactos");
  assert(!validateResultPaths(jobId, { ...paths, Bajo: "separaciones/otro/bajo.audio" }), "debe rechazar path ajeno");
  assert(!validateResultPaths(jobId, { ...paths, Resto: null }), "debe rechazar canal ausente");
  assert(!validateResultPaths(jobId, null), "debe rechazar paths nulos");
});
