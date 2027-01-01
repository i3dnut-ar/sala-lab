import { readFile } from "node:fs/promises";

const config = await readFile("config.js", "utf8");
const url = config.match(/SUPABASE_URL:\s*'([^']+)'/)?.[1];
const key = config.match(/SUPABASE_PUBLISHABLE_KEY:\s*'([^']+)'/)?.[1];
if (!url || !key || !url.includes("vajuymdinxiykycvmvmy.supabase.co")) {
  throw new Error("LAB endpoint config is missing or points outside the approved project");
}
const origin = "https://i3dnut-ar.github.io";
async function post(name, body, withOrigin = true) {
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (withOrigin) headers.Origin = origin;
  const response = await fetch(url + "/functions/v1/" + name, {
    method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000)
  });
  const text = await response.text();
  let json = {};
  try { json = JSON.parse(text); } catch {}
  return { status: response.status, json };
}
const storage = await post("sala-storage", { action: "__smoke_invalid_action__" });
if (storage.status !== 400 || storage.json.error !== "unsupported_action") {
  throw new Error("sala-storage smoke failed: expected safe 400 unsupported_action; got " + storage.status + " " + JSON.stringify(storage.json));
}
const separation = await post("sala-separation", {});
if (separation.status !== 400 || separation.json.error !== "invalid_device_credentials") {
  throw new Error("sala-separation smoke failed: expected safe 400 invalid_device_credentials; got " + separation.status + " " + JSON.stringify(separation.json));
}
const worker = await post("sala-separation-worker", { job_id: "00000000-0000-4000-8000-000000000000" }, false);
if (![401, 403].includes(worker.status)) {
  throw new Error("worker gate smoke failed: public key must be rejected before job processing; got " + worker.status + " " + JSON.stringify(worker.json));
}
console.log("PASS sala-storage: deployed endpoint answered its safe invalid-action guard");
console.log("PASS sala-separation: deployed endpoint answered its safe credential guard");
console.log("PASS worker v2: public publishable key rejected before both server-side gates");
console.log("No ensayo, job, Storage object, provider request, or LALAL.AI minutes were created or consumed.");
