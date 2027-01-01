export type RecoveryProCode = {
  activo?: unknown;
  vencimiento?: unknown;
  dispositivos?: unknown;
};

/** A current PRO code may re-bind the push token for one of its already
 * registered devices. It cannot add a new device or recover another band's data. */
export function canRebindRecoveryCredential(
  proCode: RecoveryProCode,
  deviceId: string,
  now = new Date(),
): boolean {
  if (proCode.activo !== true || !Array.isArray(proCode.dispositivos) ||
      !proCode.dispositivos.includes(deviceId)) return false;
  const expiry = typeof proCode.vencimiento === "string" ? proCode.vencimiento : "";
  return !expiry || expiry >= now.toISOString().slice(0, 10);
}
