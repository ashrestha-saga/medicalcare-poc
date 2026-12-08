import { assertCron } from "@/lib/auth/cronAuth";
import { errorResponse } from "@/lib/errors";
import { runDueDateAutoAssignJob } from "@/services/jobs/dueDateAutoAssignJob";

/**
 * POST /api/jobs/due-date-assign — chunked auto-assign due/overdue duties (`CRON_SECRET`).
 * Soft hand-off in-app; outbound via dispatch-outbox. Re-call while `hasMore` is true.
 */
export async function POST(req: Request) {
  try {
    assertCron(req);
    let pageSize: number | undefined;
    let timeBudgetMs: number | undefined;
    try {
      const body = (await req.json()) as { pageSize?: unknown; timeBudgetMs?: unknown };
      if (typeof body.pageSize === "number") pageSize = body.pageSize;
      if (typeof body.timeBudgetMs === "number") timeBudgetMs = body.timeBudgetMs;
    } catch {
      /* empty body OK */
    }
    const result = await runDueDateAutoAssignJob({ pageSize, timeBudgetMs });
    return Response.json({ ok: true, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}
