export async function register(): Promise<void> {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { warnIfProductionSecretUnset } = await import("@/lib/auth/session");
    const { ensureSqlitePragmas } = await import("@/lib/db");
    const { getQueue } = await import("@/lib/queue/worker");

    warnIfProductionSecretUnset();
    try {
      await ensureSqlitePragmas();
      void getQueue().recoverInterruptedJobs();
    } catch (err) {
      console.warn(
        "[instrumentation] Startup DB init skipped:",
        err instanceof Error ? err.message : String(err)
      );
    }
  }
}
