import { buildRecoveryItems, verifyRecoveryItems, type RecoveryEssay, type RecoveryJob } from "./recovery.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const legacyEssay: RecoveryEssay = {
  id: "essay-legacy-0001",
  nombre: "Primeros 10 segundos",
  fecha: "2027-01-01T10:00:00.000Z",
  temas: [{ storage_bucket: "ensayos-privado", storage_path: "essay-legacy-0001/001-primeros-10-segundos.mp3" }],
};
const markedEssay: RecoveryEssay = {
  id: "essay-studio-0002",
  nombre: "Audio Studio sin job",
  fecha: "2027-01-01T09:00:00.000Z",
  temas: [{ storage_bucket: "ensayos-privado", storage_path: "essay-studio-0002/001-audio.mp3", studio_source: "sala-pro-studio" }],
};
const unrelatedEssay: RecoveryEssay = {
  id: "essay-other-0003",
  nombre: "Grabación ajena",
  fecha: "2027-01-01T11:00:00.000Z",
  temas: [{ storage_bucket: "ensayos-privado", storage_path: "essay-other-0003/001-other.mp3" }],
};
const job: RecoveryJob = {
  id: "00000000-0000-4000-8000-000000000001",
  ensayo_id: legacyEssay.id,
  source_path: "essay-legacy-0001/001-primeros-10-segundos.mp3",
  status: "completed",
  created_at: "2027-01-01T10:01:00.000Z",
};

Deno.test("recupera un ensayo legacy con job cuyo source_path coincide con el tema", () => {
  const items = buildRecoveryItems([legacyEssay], new Map([[legacyEssay.id, [job]]]));
  assert(items.length === 1, "legacy job should be recoverable without studio_source marker");
  assert(items[0].jobs[0].id === job.id, "matching job should be retained");
});

Deno.test("excluye jobs cuyo source_path no pertenece a los temas del ensayo", () => {
  const wrongJob = { ...job, source_path: "different-essay/001-wrong.mp3" };
  const items = buildRecoveryItems([unrelatedEssay], new Map([[unrelatedEssay.id, [wrongJob]]]));
  assert(items.length === 0, "unmatched job must not make an essay recoverable");
});

Deno.test("recupera un tema Studio confirmado aunque todavía no tenga job", () => {
  const items = buildRecoveryItems([markedEssay], new Map());
  assert(items.length === 1 && items[0].jobs.length === 0, "marked Studio topic should be resumable");
});

Deno.test("ordena por fecha del job más reciente y después por fecha del ensayo", () => {
  const laterEssay = { ...markedEssay, id: "essay-studio-0004", fecha: "2027-01-01T12:00:00.000Z" };
  const items = buildRecoveryItems([legacyEssay, markedEssay, laterEssay], new Map([[legacyEssay.id, [job]]]));
  assert(items[0].ensayo.id === laterEssay.id, "latest Studio essay should be first");
});


Deno.test("no ofrece un tema Studio sin job cuando el objeto privado no existe", async () => {
  const candidates = buildRecoveryItems([markedEssay], new Map());
  const items = await verifyRecoveryItems(candidates, async () => false);
  assert(items.length === 0, "missing Storage object must not be recoverable");
});

Deno.test("mantiene un tema Studio sin job cuando el objeto privado existe", async () => {
  const candidates = buildRecoveryItems([markedEssay], new Map());
  const items = await verifyRecoveryItems(candidates, async path => path === "essay-studio-0002/001-audio.mp3");
  assert(items.length === 1, "existing private Storage object should be recoverable");
});

Deno.test("conserva un job coincidente aunque el tema no lleve marca Studio", async () => {
  const candidates = buildRecoveryItems([legacyEssay], new Map([[legacyEssay.id, [job]]]));
  const items = await verifyRecoveryItems(candidates, async () => false);
  assert(items.length === 1 && items[0].jobs[0].id === job.id,
    "legacy jobs must remain available for status/results recovery");
});

import { canRebindRecoveryCredential } from "./recovery_auth.ts";

Deno.test("permite renovar la credencial del dispositivo ya vinculado a un código PRO activo", () => {
  assert(canRebindRecoveryCredential({
    activo: true, vencimiento: "2027-01-08", dispositivos: ["cel-12345678901234567890"],
  }, "cel-12345678901234567890", new Date("2027-01-01T12:00:00.000Z")),
    "registered device should be allowed to refresh its credential");
});

Deno.test("rechaza renovar credencial para un dispositivo que no figura en el código PRO", () => {
  assert(!canRebindRecoveryCredential({
    activo: true, vencimiento: "2027-01-08", dispositivos: ["cel-aaaaaaaaaaaaaaaaaaaa"],
  }, "cel-bbbbbbbbbbbbbbbbbbbb", new Date("2027-01-01T12:00:00.000Z")),
    "unlisted device must not be rebound");
});

Deno.test("rechaza códigos PRO inactivos o vencidos", () => {
  const device = "cel-12345678901234567890";
  assert(!canRebindRecoveryCredential({ activo: false, vencimiento: "2027-01-08", dispositivos: [device] }, device, new Date("2027-01-01T12:00:00.000Z")), "inactive code must be rejected");
  assert(!canRebindRecoveryCredential({ activo: true, vencimiento: "2026-12-31", dispositivos: [device] }, device, new Date("2027-01-01T12:00:00.000Z")), "expired code must be rejected");
});
