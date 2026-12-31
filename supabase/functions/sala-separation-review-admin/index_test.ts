import { assertEquals } from "jsr:@std/assert@1";
import { configuredAdmins, isConfiguredAdmin, validateResolutionInput } from "./review_admin_validation.ts";
Deno.test("admin allowlist accepts only explicit UUIDs", () => {
  const ids = configuredAdmins(" 11111111-1111-4111-8111-111111111111,not-a-uuid,22222222-2222-4222-8222-222222222222 ");
  assertEquals(ids.size, 2);
  assertEquals(isConfiguredAdmin("11111111-1111-4111-8111-111111111111", "11111111-1111-4111-8111-111111111111"), true);
  assertEquals(isConfiguredAdmin("not-a-uuid", "not-a-uuid"), false);
});
Deno.test("empty allowlist denies every user", () => {
  assertEquals(configuredAdmins(undefined).size, 0);
  assertEquals(isConfiguredAdmin("11111111-1111-4111-8111-111111111111", undefined), false);
});
Deno.test("resolution requires evidence, bounded note and valid job id", () => {
  const base = {job_id:"11111111-1111-4111-8111-111111111111",note:"Revisado con el proveedor",evidence_reference:"ticket-123",resolution:"source_id_found",provider_source_id:"source-abc"};
  assertEquals(validateResolutionInput(base), null);
  assertEquals(validateResolutionInput({...base,job_id:"bad"}), "invalid_resolution_input");
  assertEquals(validateResolutionInput({...base,evidence_reference:""}), "invalid_resolution_input");
  assertEquals(validateResolutionInput({...base,provider_source_id:""}), "provider_source_id_required");
  assertEquals(validateResolutionInput({...base,note:"   "}), "invalid_resolution_input");
  assertEquals(validateResolutionInput({...base,evidence_reference:"   "}), "invalid_resolution_input");
  assertEquals(validateResolutionInput({...base,evidence_reference:"x".repeat(161)}), "invalid_resolution_input");
});
Deno.test("retry resolution requires explicit provider confirmation", () => {
  const base = {job_id:"11111111-1111-4111-8111-111111111111",note:"Verificado",evidence_reference:"ticket-123",resolution:"confirmed_not_uploaded"};
  assertEquals(validateResolutionInput(base), "explicit_provider_confirmation_required");
  assertEquals(validateResolutionInput({...base,confirmation:"CONFIRMAR QUE LALAL.AI NO RECIBIÓ EL ARCHIVO"}), null);
  assertEquals(validateResolutionInput({...base,confirmation:"confirmar que lalal.ai no recibió el archivo"}), "explicit_provider_confirmation_required");
  assertEquals(validateResolutionInput({...base,confirmation:"CONFIRMAR QUE LALAL.AI NO RECIBIÓ EL ARCHIVO",evidence_reference:"  "}), "invalid_resolution_input");
});
