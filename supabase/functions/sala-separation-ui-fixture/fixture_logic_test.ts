import { createToneFixtureWav, isValidFixtureIdempotencyKey, validateFixtureCleanupPaths } from "./fixture_logic.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

Deno.test("genera WAV PCM mono válido de dos segundos", () => {
  const wav = createToneFixtureWav(440);
  const view = new DataView(wav.buffer);
  assert(String.fromCharCode(...wav.slice(0, 4)) === "RIFF", "RIFF header");
  assert(String.fromCharCode(...wav.slice(8, 12)) === "WAVE", "WAVE header");
  assert(view.getUint32(24, true) === 16000, "sample rate");
  assert(view.getUint16(34, true) === 16, "16-bit PCM");
  assert(wav.length === 44 + 16000 * 2 * 2, "two seconds of PCM");
  assert(wav.some((byte, index) => index > 44 && byte !== 0), "audio samples are not silent");
});

Deno.test("solo permite limpiar objetos bajo el prefijo exacto del job", () => {
  const job = "123e4567-e89b-42d3-a456-426614174000";
  assert(validateFixtureCleanupPaths(job, [
    `separaciones/${job}/voz.audio`, `separaciones/${job}/bateria.audio`,
    `separaciones/${job}/bajo.audio`, `separaciones/${job}/resto.audio`,
  ]), "expected paths should pass");
  assert(!validateFixtureCleanupPaths(job, [
    `separaciones/${job}/voz.audio`, `separaciones/${job}/bateria.audio`,
    `separaciones/${job}/bajo.audio`, "ensayos/other.wav",
  ]), "foreign path must fail");
});

Deno.test("acepta claves UUID de idempotencia y rechaza valores inválidos", () => {
  assert(isValidFixtureIdempotencyKey("123e4567-e89b-42d3-a456-426614174000"), "valid UUID should pass");
  assert(!isValidFixtureIdempotencyKey("not-a-uuid"), "non UUID should fail");
  assert(!isValidFixtureIdempotencyKey(""), "empty key should fail");
});
