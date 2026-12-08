import { prisma } from "@/lib/prisma";

async function upsertPendingOutbox(input: {
  tenantId: string;
  serviceRequestId: string;
  targetId: string;
  correlationId: string;
  error?: string | null;
  delayMs?: number;
}): Promise<void> {
  const nextAttemptAt = new Date(Date.now() + (input.delayMs ?? 2000));
  await prisma.dispatchOutbox.upsert({
    where: {
      serviceRequestId_targetId: {
        serviceRequestId: input.serviceRequestId,
        targetId: input.targetId,
      },
    },
    create: {
      tenantId: input.tenantId,
      serviceRequestId: input.serviceRequestId,
      targetId: input.targetId,
      state: "pending",
      attemptCount: 0,
      nextAttemptAt,
      lastError: input.error?.slice(0, 500) ?? null,
      correlationId: input.correlationId,
    },
    update: {
      state: "pending",
      nextAttemptAt,
      lastError: input.error?.slice(0, 500) ?? null,
      correlationId: input.correlationId,
    },
  });
}

/** Enqueue a failed target for later retry (idempotent per request+target). */
export async function enqueueDispatchFailure(input: {
  tenantId: string;
  serviceRequestId: string;
  targetId: string;
  correlationId: string;
  error?: string | null;
}): Promise<void> {
  await upsertPendingOutbox({ ...input, delayMs: 2000 });
}

/**
 * Queue enabled executor channels for first delivery via dispatch-outbox
 * (used by due-date auto-assign so create/allocate stays fast).
 * @returns number of targets enqueued
 */
export async function enqueueDispatchTargets(input: {
  tenantId: string;
  serviceRequestId: string;
  executorOrgId: string;
  correlationId: string;
}): Promise<number> {
  const targets = await prisma.dispatchTarget.findMany({
    where: {
      tenantId: input.tenantId,
      executorOrgId: input.executorOrgId,
      enabled: true,
    },
    select: { id: true },
  });
  for (const target of targets) {
    await upsertPendingOutbox({
      tenantId: input.tenantId,
      serviceRequestId: input.serviceRequestId,
      targetId: target.id,
      correlationId: input.correlationId,
      delayMs: 0,
    });
  }
  return targets.length;
}
