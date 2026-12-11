import { requireActingContext, withTenantStore } from "@/lib/auth/tenantContext";
import { errorResponse } from "@/lib/errors";
import { updateAuthorityInspectionSchema } from "@/schemas/k10";
import { authorityService } from "@/services/authority/authorityService";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/authority/inspections/:id — add protocol, fee, legal basis after the visit. */
export async function PATCH(req: Request, { params }: Ctx) {
  let correlationId: string | undefined;
  try {
    const { id } = await params;
    const ctx = await requireActingContext(req);
    return await withTenantStore(ctx, async () => {
      correlationId = ctx.correlationId;
      const input = updateAuthorityInspectionSchema.parse(await req.json().catch(() => ({})));
      const inspection = await authorityService.updateInspection(ctx, id, input);
      return Response.json({ inspection }, { headers: { "x-correlation-id": ctx.correlationId } });
    });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
