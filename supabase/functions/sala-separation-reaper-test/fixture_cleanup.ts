import type { RecoveryTestFixture } from "./recovery_test_harness.ts";

export type RecoveryFixtureCleanupPort = {
  removeStorage(paths: string[]): Promise<void>;
  deleteJob(jobId: string): Promise<void>;
  deleteEnsayo(ensayoId: string): Promise<void>;
};

// Keep the DB identifiers if object removal fails so a later cleanup attempt
// can still find and remove every temporary object.
export async function cleanupRecoveryFixture(
  fixture: RecoveryTestFixture,
  port: RecoveryFixtureCleanupPort,
): Promise<void> {
  await port.removeStorage([fixture.sourcePath, ...fixture.outputPaths]);
  await port.deleteJob(fixture.jobId);
  await port.deleteEnsayo(fixture.ensayoId);
}
