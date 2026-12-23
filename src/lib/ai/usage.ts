import { prisma } from "@/lib/db";

export type AiUsageKind =
  | "IMAGE_STANDARD"
  | "IMAGE_BATCH"
  | "TAG"
  | "OUTFIT_STYLE"
  | "PUTER_REMAKE";

export function getUnitCostsUsd(): Record<AiUsageKind, number> {
  const parse = (val: string | undefined, fallback: number): number => {
    const num = Number(val);
    return Number.isFinite(num) && num >= 0 ? num : fallback;
  };
  return {
    IMAGE_STANDARD: parse(process.env.AI_COST_IMAGE_STANDARD_USD, 0.045),
    IMAGE_BATCH: parse(process.env.AI_COST_IMAGE_BATCH_USD, 0.0225),
    TAG: parse(process.env.AI_COST_TAG_USD, 0.001),
    OUTFIT_STYLE: parse(process.env.AI_COST_OUTFIT_STYLE_USD, 0.002),
    PUTER_REMAKE: 0,
  };
}

export async function recordAiUsage(params: {
  userId: string;
  kind: AiUsageKind;
  model: string;
  units?: number;
  isMock?: boolean;
  garmentId?: string | null;
  batchJobId?: string | null;
}): Promise<void> {
  const units = Math.max(1, Math.round(params.units ?? 1));
  const isMock = Boolean(params.isMock);
  const unitCost = isMock ? 0 : getUnitCostsUsd()[params.kind];
  const estimatedUsd = Number((unitCost * units).toFixed(6));

  try {
    await prisma.aiUsageLog.create({
      data: {
        userId: params.userId,
        kind: params.kind,
        model: params.model,
        units,
        estimatedUsd,
        isMock,
        garmentId: params.garmentId ?? null,
        batchJobId: params.batchJobId ?? null,
      },
    });
  } catch (err) {
    console.warn(
      "[AiUsageLog] Failed to record usage:",
      err instanceof Error ? err.message : String(err)
    );
  }
}

export async function getUsageSummary(userId: string) {
  const [logs, batchJobs] = await Promise.all([
    prisma.aiUsageLog.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    prisma.batchJob.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);

  const counts = {
    IMAGE_STANDARD: 0,
    IMAGE_BATCH: 0,
    TAG: 0,
    OUTFIT_STYLE: 0,
    PUTER_REMAKE: 0,
  };
  let estimatedTotalUsd = 0;
  let mockUnits = 0;

  for (const log of logs) {
    if (log.isMock) {
      mockUnits += log.units;
      continue;
    }
    if (log.kind in counts) {
      counts[log.kind as AiUsageKind] += log.units;
    }
    estimatedTotalUsd += log.estimatedUsd;
  }

  return {
    counts,
    estimatedTotalUsd: Number(estimatedTotalUsd.toFixed(4)),
    mockUnits,
    unitCostsUsd: getUnitCostsUsd(),
    isMockMode: process.env.AI_MOCK_MODE === "true",
    activeBatchCount: batchJobs.filter((j) => j.status === "RUNNING").length,
    batchJobs: batchJobs.map((j) => ({
      id: j.id,
      providerJobName: j.providerJobName,
      model: j.model,
      status: j.status,
      itemCount: j.itemCount,
      error: j.error,
      createdAt: j.createdAt.toISOString(),
      completedAt: j.completedAt?.toISOString() ?? null,
    })),
    recent: logs.slice(0, 10).map((l) => ({
      id: l.id,
      kind: l.kind,
      model: l.model,
      units: l.units,
      estimatedUsd: l.estimatedUsd,
      isMock: l.isMock,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}
