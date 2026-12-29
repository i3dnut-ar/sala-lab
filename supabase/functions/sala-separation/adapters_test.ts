import { SimulatedSeparationAdapter } from "./adapters.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("simula los cuatro canales fijos sin producir audio", async () => {
  const adapter = new SimulatedSeparationAdapter();
  const result = await adapter.start({ jobId: "job-123", sourceDurationSeconds: 90 });

  assert(result.provider === "simulation", "debe identificar el proveedor simulado");
  assert(result.status === "completed", "debe completar la simulación");
  assert(result.channels.map(channel => channel.channel).join(",") === "Voz,Batería,Bajo,Resto", "debe mapear los cuatro canales fijos");
  assert(result.channels.every(channel => channel.simulated && !channel.audioGenerated), "no debe generar audio");
  assert(result.providerCalled === false, "no debe llamar a un proveedor");
  assert(result.minutesCharged === 0, "no debe consumir minutos");
  assert(result.notice === "SIMULATION_ONLY_NO_AUDIO", "debe marcar explícitamente que no hay audio real");
});

Deno.test("el residual se representa una sola vez en Resto", async () => {
  const adapter = new SimulatedSeparationAdapter();
  const result = await adapter.start({
    jobId: "job-back",
    sourceDurationSeconds: 45,
    stems: ["vocals", "drum", "bass", "back"],
  });

  const resto = result.channels.filter(channel => channel.channel === "Resto");
  assert(resto.length === 1, "Resto no debe duplicarse");
  assert(resto[0].sourceStem === "back", "back debe mapear a Resto");
});

Deno.test("rechaza duración inválida", async () => {
  const adapter = new SimulatedSeparationAdapter();
  let rejected = false;
  try {
    await adapter.start({ jobId: "job-invalid", sourceDurationSeconds: 0 });
  } catch (error) {
    rejected = error instanceof Error && error.message === "invalid_source_duration";
  }
  assert(rejected, "debe rechazar duración cero");
});

Deno.test("rechaza stems desconocidos", async () => {
  const adapter = new SimulatedSeparationAdapter();
  let rejected = false;
  try {
    await adapter.start({
      jobId: "job-invalid-stem",
      sourceDurationSeconds: 30,
      stems: ["vocals", "drum", "bass", "back", "unknown" as never],
    });
  } catch (error) {
    rejected = error instanceof Error && error.message === "invalid_requested_stems";
  }
  assert(rejected, "debe rechazar stems desconocidos");
});
