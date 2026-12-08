import type { ShopOrdersFilter } from "@/interfaces";
import { requireActingContext, requirePermission, withTenantStore } from "@/lib/auth/tenantContext";
import { errorResponse } from "@/lib/errors";
import { shopOrderService } from "@/services/shop/shopOrderService";

const FILTERS: ShopOrdersFilter[] = ["all", "ordered", "shipped", "failed"];

function parseFilter(raw: string | null): ShopOrdersFilter {
  if (raw && FILTERS.includes(raw as ShopOrdersFilter)) return raw as ShopOrdersFilter;
  return "all";
}

/** GET /api/shop-orders — admin/management shop order list + summary. */
export async function GET(req: Request) {
  let correlationId: string | undefined;
  try {
    const ctx = await requireActingContext(req);
    return await withTenantStore(ctx, async () => {
      correlationId = ctx.correlationId;
      requirePermission(ctx, "shop-orders:view");
      const url = new URL(req.url);
      const filter = parseFilter(url.searchParams.get("filter"));
      const result = await shopOrderService.listShopOrders(ctx.tenantId, { filter });
      return Response.json(result, { headers: { "x-correlation-id": ctx.correlationId } });
    });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
