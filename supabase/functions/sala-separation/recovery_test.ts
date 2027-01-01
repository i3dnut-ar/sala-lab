import { buildRecoveryItems, type RecoveryEssay, type RecoveryJob } from "./recovery.ts";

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
