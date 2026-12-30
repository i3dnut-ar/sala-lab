import { assertEquals } from "jsr:@std/assert@1";
function configuredAdmins(raw: string | undefined): Set<string> {
  const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  return new Set((raw ?? "").split(",").map(value => value.trim().toLowerCase()).filter(uuid));
}
Deno.test("admin allowlist accepts only explicit UUIDs", () => {
  const ids = configuredAdmins(" 11111111-1111-4111-8111-111111111111,not-a-uuid,22222222-2222-4222-8222-222222222222 ");
  assertEquals(ids.size, 2);
  assertEquals(ids.has("11111111-1111-4111-8111-111111111111"), true);
  assertEquals(ids.has("not-a-uuid"), false);
});
Deno.test("empty admin allowlist denies every user", () => {
  assertEquals(configuredAdmins(undefined).size, 0);
  assertEquals(configuredAdmins("").size, 0);
});
