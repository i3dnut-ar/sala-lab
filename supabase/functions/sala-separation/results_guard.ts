export const RESULT_FILENAMES = {
  "Voz": "voz.audio",
  "Batería": "bateria.audio",
  "Bajo": "bajo.audio",
  "Resto": "resto.audio",
} as const;

export function ownsJob(
  job: { owner_device_id?: unknown; ensayo_id?: unknown } | null | undefined,
  deviceId: string,
  ensayoId: string,
): boolean {
  return !!job && job.owner_device_id === deviceId && job.ensayo_id === ensayoId;
}

export function expectedResultPath(jobId: string, channel: keyof typeof RESULT_FILENAMES): string {
  return `separaciones/${jobId}/${RESULT_FILENAMES[channel]}`;
}

export function validateResultPaths(
  jobId: string,
  paths: Record<string, unknown> | null | undefined,
): boolean {
  if (!paths || typeof paths !== "object") return false;
  return (Object.keys(RESULT_FILENAMES) as Array<keyof typeof RESULT_FILENAMES>)
    .every(channel => paths[channel] === expectedResultPath(jobId, channel));
}
