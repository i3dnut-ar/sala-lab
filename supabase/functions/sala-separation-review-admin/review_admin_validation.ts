export type ReviewResolution = "source_id_found" | "confirmed_not_uploaded";
export function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
export function configuredAdmins(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map(value => value.trim().toLowerCase()).filter(isUuid));
}
export function isConfiguredAdmin(userId: unknown, raw: string | undefined): userId is string {
  return isUuid(userId) && configuredAdmins(raw).has(userId.toLowerCase());
}
export function isBoundedText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}
export function validateResolutionInput(body: Record<string, unknown>): string | null {
  if (!isUuid(body.job_id) || !isBoundedText(body.note, 800) || !isBoundedText(body.evidence_reference, 160)) return "invalid_resolution_input";
  if (body.resolution === "source_id_found") return isBoundedText(body.provider_source_id, 240) ? null : "provider_source_id_required";
  if (body.resolution === "confirmed_not_uploaded") return body.confirmation === "CONFIRMAR QUE LALAL.AI NO RECIBIÓ EL ARCHIVO" ? null : "explicit_provider_confirmation_required";
  return "invalid_resolution";
}
