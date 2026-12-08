import { z } from "zod";
import { requirePermission, requireTenantContext, withTenantStore } from "@/lib/auth/tenantContext";
import { errorResponse } from "@/lib/errors";
import { dueDateAutoAssignSettingsService } from "@/services/settings/dueDateAutoAssignSettingsService";

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  horizonDays: z.number().int().min(0).max(90).optional(),
  defaultExecutorOrgId: z.string().min(1).nullable().optional(),
});

/** GET /api/settings/due-date-auto-assign — settings:view */
export async function GET(req: Request) {
  let correlationId: string | undefined;
  try {
    const ctx = await requireTenantContext(req);
    return await withTenantStore(ctx, async () => {
      correlationId = ctx.correlationId;
      requirePermission(ctx, "settings:view");
      const settings = await dueDateAutoAssignSettingsService.get(ctx);
      return Response.json({ settings }, { headers: { "x-correlation-id": ctx.correlationId } });
    });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}

/** PATCH /api/settings/due-date-auto-assign — settings:smtp */
export async function PATCH(req: Request) {
  let correlationId: string | undefined;
  try {
    const ctx = await requireTenantContext(req);
    return await withTenantStore(ctx, async () => {
      correlationId = ctx.correlationId;
      requirePermission(ctx, "settings:smtp");
      const body = patchSchema.parse(await req.json());
      const settings = await dueDateAutoAssignSettingsService.update(ctx, body);
      return Response.json({ settings }, { headers: { "x-correlation-id": ctx.correlationId } });
    });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
