import {
  withTenantBypass,
  requirePartnerContext,
  requirePartnerPermission,
} from "@/lib/auth/tenantContext";
import { errorResponse } from "@/lib/errors";
import { partnerAutoAssignSettingsSchema } from "@/schemas/console";
import { partnerAutoAssignSettingsService } from "@/services/console/partnerAutoAssignSettingsService";

type Ctx = { params: Promise<{ contractId: string }> };

/** GET /api/partner/clinics/[contractId]/auto-assign */
export async function GET(req: Request, ctx: Ctx) {
  let correlationId: string | undefined;
  try {
    const partner = await requirePartnerContext(req);
    return await withTenantBypass(async () => {
      requirePartnerPermission(partner, "console:customers:view");
      correlationId = partner.correlationId;
      const { contractId } = await ctx.params;
      const autoAssign = await partnerAutoAssignSettingsService.get(partner, contractId);
      return Response.json(
        { autoAssign },
        { headers: { "x-correlation-id": partner.correlationId } },
      );
    });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}

/** PATCH /api/partner/clinics/[contractId]/auto-assign — enable/disable + horizon. */
export async function PATCH(req: Request, ctx: Ctx) {
  let correlationId: string | undefined;
  try {
    const partner = await requirePartnerContext(req);
    return await withTenantBypass(async () => {
      requirePartnerPermission(partner, "console:contracts:update");
      correlationId = partner.correlationId;
      const { contractId } = await ctx.params;
      const input = partnerAutoAssignSettingsSchema.parse(await req.json().catch(() => ({})));
      const autoAssign = await partnerAutoAssignSettingsService.update(
        partner,
        contractId,
        input,
      );
      return Response.json(
        { autoAssign },
        { headers: { "x-correlation-id": partner.correlationId } },
      );
    });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
