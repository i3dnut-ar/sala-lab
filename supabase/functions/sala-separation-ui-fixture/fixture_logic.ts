export function createToneFixtureWav(frequency: number): Uint8Array {
  const rate = 16000, count = rate * 2;
  const bytes = new Uint8Array(44 + count * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i); };
  ascii(0, "RIFF"); view.setUint32(4, 36 + count * 2, true); ascii(8, "WAVE");
  ascii(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, "data"); view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const fade = Math.min(1, i / 400, (count - i) / 400);
    view.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * frequency * i / rate) * 9000 * fade), true);
  }
  return bytes;
}
export function validateFixtureCleanupPaths(jobId: string, paths: unknown[]): boolean {
  if (!/^[0-9a-f-]{36}$/i.test(jobId) || paths.length !== 4) return false;
  const expected = new Set(["voz.audio", "bateria.audio", "bajo.audio", "resto.audio"]);
  return paths.every(path => typeof path === "string" && path.startsWith(`separaciones/${jobId}/`) &&
    expected.delete(path.slice(`separaciones/${jobId}/`.length))) && expected.size === 0;
}

export function isValidFixtureIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
